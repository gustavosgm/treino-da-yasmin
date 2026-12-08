// Timers do app:
//  - guiado: segue os passos da corrida ou do circuito HIIT, avisando cada troca;
//  - descanso: contagem regressiva do intervalo entre as séries.
// Tudo é calculado pelo relógio (Date.now), então continua certo mesmo se a tela
// apagar por um tempo. Preferências e o timer em andamento ficam só no aparelho.

const LS_PREFS = 'treino.prefs';
const LS_TIMER = 'treino.timer';

// ---------------------------------------------------------------- preferências

const PREF_DEFAULTS = { sound: true, voice: true, vibrate: true };

export const prefs = {
  data: (() => {
    try {
      return { ...PREF_DEFAULTS, ...JSON.parse(localStorage.getItem(LS_PREFS) || '{}') };
    } catch {
      return { ...PREF_DEFAULTS };
    }
  })(),
  get(k) {
    return this.data[k];
  },
  set(k, v) {
    this.data[k] = v;
    localStorage.setItem(LS_PREFS, JSON.stringify(this.data));
  },
};

// ---------------------------------------------------------------- textos de tempo

/** "5 min" -> 300, "20 seg" -> 20, "1 a 3 min" -> 180, "1 min 30 seg" -> 90, "5 km" -> null. */
export function seconds(str, defaultUnit = null) {
  const s = String(str ?? '').toLowerCase().replace(',', '.');
  if (!/\d/.test(s) || /km|metro/.test(s)) return null;
  const min = s.match(/(\d+(?:\.\d+)?)\s*min/);
  const sec = s.match(/(\d+(?:\.\d+)?)\s*s(?:eg)?\b/);
  if (min && sec) return Math.round(Number(min[1]) * 60 + Number(sec[1]));
  const n = Math.max(...[...s.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])));
  const unit = /min/.test(s) ? 'min' : /seg|\d\s*s\b/.test(s) ? 'seg' : /\d\s*h\b|hora/.test(s) ? 'h' : defaultUnit;
  if (!unit || !(n > 0)) return null;
  return Math.round(n * { min: 60, seg: 1, h: 3600 }[unit]);
}

/** 75 -> "1:15", 3725 -> "1:02:05". */
export function clock(totalSec) {
  const t = Math.max(0, Math.round(totalSec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** 90 -> "1 min 30 seg", 120 -> "2 min", 45 -> "45 seg". Pra falar e mostrar. */
export function human(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return [m ? `${m} min` : '', s ? `${s} seg` : ''].filter(Boolean).join(' ') || '0 seg';
}

// ---------------------------------------------------------------- fases

/** Passos da corrida -> lista de fases do timer. */
export function runPhases(workout) {
  const out = [];
  for (const s of workout.steps || []) {
    const reps = Math.max(1, Number(s.reps) || 1);
    for (let i = 1; i <= reps; i++) {
      const rep = reps > 1 ? `${i} de ${reps}` : '';
      out.push(runPhase(s, rep, /^desaquec/i.test(s.label) ? 'cool' : /^aquec/i.test(s.label) ? 'warm' : 'work'));
      if (s.pair) out.push(runPhase(s.pair, rep, 'ease'));
    }
  }
  return out;
}

function runPhase(s, rep, kind) {
  const sec = seconds(s.dur, 'min');
  return { label: s.label || 'Etapa', zone: s.zone || '', sec, dist: sec == null ? s.dur || '' : '', rep: rep ? `Repetição ${rep}` : '', kind };
}

/** Bloco de circuito (HIIT) -> fases: exercício, intervalo, exercício... por N voltas. */
export function hiitPhases(block) {
  const h = block.hiit;
  if (!h || !block.items?.length) return [];
  const out = [{ label: 'Prepara', sec: 5, kind: 'prep', rep: '', zone: '' }];
  const rounds = Math.max(1, h.rounds || 1);
  for (let r = 1; r <= rounds; r++) {
    for (let lap = 0; lap < Math.max(1, h.laps || 1); lap++) {
      for (const it of block.items) {
        out.push({ label: it.name, sec: h.work, kind: 'work', rep: `Volta ${r} de ${rounds}`, zone: '' });
        out.push({ label: 'Respira', sec: h.rest, kind: 'ease', rep: `Volta ${r} de ${rounds}`, zone: '' });
      }
    }
  }
  out.pop(); // depois do último exercício não tem intervalo
  // No intervalo, a voz já avisa qual é o próximo exercício.
  out.forEach((p, i) => {
    if (p.kind === 'ease' && out[i + 1]) p.say = `Respira. Próximo: ${out[i + 1].label}`;
    if (p.kind === 'prep' && out[i + 1]) p.say = `Prepara. Começa com ${out[i + 1].label}`;
  });
  return out;
}

// ---------------------------------------------------------------- som, voz, vibração, tela ligada

let ctx;
function audio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  // 'interrupted' acontece no iPhone depois de uma ligação ou de trocar de app.
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

/** Chamar dentro de um toque: libera o áudio e a voz no iPhone. */
let voiceUnlocked = false;
export function unlockAudio() {
  try {
    audio();
    if (prefs.get('voice') && 'speechSynthesis' in window && !voiceUnlocked) {
      // No iPhone a voz só funciona depois de uma fala disparada por um toque.
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
      voiceUnlocked = true;
    }
  } catch {}
}

function tone(freq, at, dur, vol = 0.22) {
  const ac = audio();
  if (!ac) return;
  const t0 = ac.currentTime + at;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

const CUES = {
  tick: { tones: [[880, 0, 0.12, 0.14]], vib: 40 },
  work: { tones: [[784, 0, 0.16], [1047, 0.18, 0.3]], vib: [180, 90, 180] },
  ease: { tones: [[784, 0, 0.16], [523, 0.18, 0.3]], vib: [300] },
  done: { tones: [[523, 0, 0.18], [659, 0.18, 0.18], [784, 0.36, 0.18], [1047, 0.54, 0.5]], vib: [200, 100, 200, 100, 400] },
};

export function cue(kind) {
  const c = CUES[kind] || CUES.work;
  try {
    if (prefs.get('sound')) c.tones.forEach(([f, at, dur, vol]) => tone(f, at, dur, vol));
    if (prefs.get('vibrate') && navigator.vibrate) navigator.vibrate(c.vib);
  } catch {}
}

let utterance = null; // guarda a referência: alguns navegadores cortam a fala se ela for descartada
export function speak(text) {
  if (!prefs.get('voice') || !('speechSynthesis' in window) || !text) return;
  try {
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    const u = (utterance = new SpeechSynthesisUtterance(text));
    u.lang = 'pt-BR';
    const voice = speechSynthesis.getVoices().find((v) => /^pt[-_]BR/i.test(v.lang));
    if (voice) u.voice = voice;
    u.rate = 1.02;
    speechSynthesis.speak(u);
  } catch {}
}

let lock = null;
async function keepAwake(on) {
  try {
    if (on && !lock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => (lock = null));
    } else if (!on && lock) {
      await lock.release();
      lock = null;
    }
  } catch {
    lock = null;
  }
}

// ---------------------------------------------------------------- timer guiado

/** Texto falado na troca de fase. */
function announce(p) {
  if (p.say) return p.say;
  const time = p.sec ? human(p.sec).replace(/min/g, 'minutos').replace(/^1 minutos/, '1 minuto').replace(/seg/g, 'segundos') : p.dist;
  const zone = p.zone ? `, zona ${p.zone.replace(/\D/g, '')}` : '';
  return `${p.label}${time ? ', ' + time : ''}${zone}`;
}

const AWAY_MS = 90 * 1000;

class Guided {
  state = null; // { id, block, title, kind, phases, i, running, t0, elapsed, done, startedAt, finishedAt }
  listeners = new Set();
  #interval = null;
  #lastSecond = null;
  #lastTick = null; // última vez que o relógio rodou (pra saber se o app ficou parado)

  on(fn) {
    this.listeners.add(fn);
  }
  #emit(type) {
    this.listeners.forEach((fn) => fn(type, this.state));
  }

  get active() {
    return Boolean(this.state);
  }
  get phase() {
    return this.state ? this.state.phases[this.state.i] : null;
  }

  /** Milissegundos já passados na fase atual. */
  elapsedMs(now = Date.now()) {
    const s = this.state;
    if (!s) return 0;
    return s.running ? now - s.t0 : s.elapsed;
  }

  /** Resumo pra interface: tempo da fase, do total e próxima fase. */
  view(now = Date.now()) {
    const s = this.state;
    if (!s) return null;
    const p = s.phases[s.i];
    const el = this.elapsedMs(now) / 1000;
    const timed = p.sec != null;
    const totalSec = s.phases.reduce((a, x) => a + (x.sec || 0), 0);
    const doneSec = s.phases.slice(0, s.i).reduce((a, x) => a + (x.sec || 0), 0) + (timed ? Math.min(el, p.sec) : 0);
    return {
      phase: p,
      next: s.phases[s.i + 1] || null,
      index: s.i,
      count: s.phases.length,
      timed,
      remaining: timed ? Math.max(0, p.sec - el) : null,
      elapsed: el,
      fraction: timed ? Math.min(1, el / p.sec) : null,
      totalSec,
      totalLeft: Math.max(0, totalSec - doneSec),
      totalFraction: totalSec ? Math.min(1, doneSec / totalSec) : s.i / s.phases.length,
      running: s.running,
      done: s.done,
    };
  }

  start({ id, block = null, title, kind, phases }) {
    if (!phases.length) return false;
    unlockAudio();
    const now = Date.now();
    this.state = { id, block, title, kind, phases, i: 0, running: true, t0: now, elapsed: 0, done: false, startedAt: now, finishedAt: null };
    this.#lastSecond = null;
    this.#lastTick = now;
    this.#loop(true);
    this.#save();
    cue('work');
    speak(announce(this.phase));
    this.#emit('phase');
    return true;
  }

  pause() {
    const s = this.state;
    if (!s || !s.running || s.done) return;
    s.elapsed = Date.now() - s.t0;
    s.running = false;
    this.#loop(false);
    this.#save();
    this.#emit('state');
  }

  resume() {
    const s = this.state;
    if (!s || s.running || s.done) return;
    unlockAudio();
    s.t0 = Date.now() - s.elapsed;
    s.running = true;
    this.#lastSecond = null;
    this.#lastTick = Date.now();
    this.#loop(true);
    this.#save();
    this.#emit('state');
  }

  toggle() {
    this.state?.running ? this.pause() : this.resume();
  }

  /** Pula pra próxima fase (ou termina, se era a última). */
  next() {
    const s = this.state;
    if (!s || s.done) return;
    this.#goto(s.i + 1, Date.now(), true);
  }

  /** Volta: recomeça a fase atual; se ela acabou de começar, volta uma. */
  prev() {
    const s = this.state;
    if (!s || s.done) return;
    const i = this.elapsedMs() < 3000 && s.i > 0 ? s.i - 1 : s.i;
    this.#goto(i, Date.now(), true);
  }

  stop() {
    this.#loop(false);
    this.state = null;
    localStorage.removeItem(LS_TIMER);
    try {
      speechSynthesis?.cancel();
    } catch {}
    this.#emit('stop');
  }

  #goto(i, at, announceIt) {
    const s = this.state;
    if (i >= s.phases.length) return this.#finish(at);
    s.i = i;
    s.t0 = at;
    s.elapsed = 0;
    this.#lastSecond = null;
    if (!s.running) s.elapsed = 0;
    this.#save();
    if (announceIt) {
      const p = s.phases[i];
      cue(p.kind === 'work' ? 'work' : 'ease');
      speak(announce(p));
    }
    this.#emit('phase');
  }

  /** `unseen`: o tempo acabou com o app parado (ninguém viu terminar). */
  #finish(at, unseen = false) {
    const s = this.state;
    s.done = true;
    s.running = false;
    s.finishedAt = at;
    s.unseen = unseen;
    s.i = s.phases.length - 1;
    this.#loop(false);
    localStorage.removeItem(LS_TIMER);
    if (!unseen) {
      cue('done');
      speak('Treino concluído! Parabéns!');
    }
    this.#emit('done');
  }

  /** Avança o que for preciso até o instante `now`. */
  tick(now = Date.now()) {
    const s = this.state;
    if (!s || !s.running || s.done) return;
    // O app ficou parado (tela apagada, outro app) por mais de um minuto e meio?
    const away = now - (this.#lastTick ?? s.seenAt ?? now) > AWAY_MS;
    this.#lastTick = now;
    let advanced = false;
    while (s.phases[s.i].sec != null && now - s.t0 >= s.phases[s.i].sec * 1000) {
      const end = s.t0 + s.phases[s.i].sec * 1000;
      if (s.i + 1 >= s.phases.length) return this.#finish(end, away);
      s.i++;
      s.t0 = end;
      advanced = true;
    }
    if (advanced) {
      this.#lastSecond = null;
      this.#save();
      const p = s.phases[s.i];
      cue(p.kind === 'work' ? 'work' : 'ease');
      speak(announce(p));
      this.#emit('phase');
    }
    // 3, 2, 1 antes de trocar
    const p = s.phases[s.i];
    if (p.sec != null) {
      const left = Math.ceil(p.sec - (now - s.t0) / 1000);
      if (left !== this.#lastSecond) {
        if (this.#lastSecond != null && left <= 3 && left >= 1 && p.sec > 4) cue('tick');
        this.#lastSecond = left;
      }
    }
    if (now - (s.seenAt || 0) > 5000) this.#save();
    this.#emit('tick');
  }

  #loop(on) {
    clearInterval(this.#interval);
    this.#interval = on ? setInterval(() => this.tick(), 200) : null;
    keepAwake(on);
  }

  #save() {
    const s = this.state;
    if (!s || s.done) return;
    s.seenAt = Date.now();
    try {
      localStorage.setItem(LS_TIMER, JSON.stringify(s));
    } catch {}
  }

  /** Ao abrir o app: retoma um timer que estava em andamento. */
  restore() {
    try {
      const s = JSON.parse(localStorage.getItem(LS_TIMER) || 'null');
      if (!s || !Array.isArray(s.phases) || !s.phases[s.i]) return;
      const now = Date.now();
      if (!(now - s.seenAt <= 6 * 3600 * 1000)) return localStorage.removeItem(LS_TIMER);
      // O app ficou fechado por um tempo: volta pausado de onde ela viu por último.
      if (s.running && now - s.seenAt > AWAY_MS) {
        s.elapsed = Math.max(0, s.seenAt - s.t0);
        s.running = false;
      }
      this.state = s;
      this.#lastTick = now;
      if (s.running) {
        this.#loop(true);
        this.tick(now);
      }
    } catch {
      localStorage.removeItem(LS_TIMER);
    }
  }

  /** Quando a tela volta: garante a tela ligada e acerta as fases. */
  wake() {
    if (this.state?.running) {
      keepAwake(true);
      this.tick();
    }
  }
}

export const guided = new Guided();

// ---------------------------------------------------------------- descanso entre séries

class Rest {
  state = null; // { label, total, endsAt, done }
  listeners = new Set();
  #interval = null;
  #hide = null;

  on(fn) {
    this.listeners.add(fn);
  }
  #emit() {
    this.listeners.forEach((fn) => fn(this.state));
  }

  get remaining() {
    return this.state ? Math.max(0, (this.state.endsAt - Date.now()) / 1000) : 0;
  }

  start(sec, label = '') {
    if (!(sec > 0)) return;
    unlockAudio();
    clearTimeout(this.#hide);
    this.state = { label, total: sec, endsAt: Date.now() + sec * 1000, done: false };
    clearInterval(this.#interval);
    this.#interval = setInterval(() => this.tick(), 200);
    keepAwake(true);
    this.#emit();
  }

  add(sec) {
    const s = this.state;
    if (!s || s.done) return;
    s.endsAt += sec * 1000;
    s.total += sec;
    this.#emit();
  }

  tick() {
    const s = this.state;
    if (!s || s.done) return;
    if (Date.now() >= s.endsAt) {
      s.done = true;
      clearInterval(this.#interval);
      cue('work');
      if (!guided.state?.running) keepAwake(false);
      this.#hide = setTimeout(() => this.stop(), 4000);
    }
    this.#emit();
  }

  /** Quando a tela volta: segura a tela ligada de novo. */
  wake() {
    if (this.state && !this.state.done) {
      keepAwake(true);
      this.tick();
    }
  }

  stop() {
    clearInterval(this.#interval);
    clearTimeout(this.#hide);
    this.state = null;
    if (!guided.state?.running) keepAwake(false);
    this.#emit();
  }
}

export const rest = new Rest();
