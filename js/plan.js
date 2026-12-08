// Regras do plano: semanas efetivas (plano + edições), semana atual,
// progresso e treinos que ficaram pendentes da semana anterior.

export const STAGES = [
  { name: 'Base', emoji: '🌱', from: 1, to: 4 },
  { name: 'Consolidação', emoji: '🌸', from: 5, to: 8 },
  { name: 'Alvo', emoji: '🎯', from: 9, to: 12 },
];

export class Plan {
  constructor(base, store) {
    this.base = base; // { info, weeks: [...] }
    this.store = store;
  }

  get state() {
    return this.store.state;
  }

  /** Todas as semanas: as 12 do plano (com edições aplicadas) + as criadas depois. */
  weeks() {
    const map = new Map(this.base.weeks.map((w) => [w.n, w]));
    for (const [n, w] of Object.entries(this.state.weeks || {})) map.set(Number(n), w);
    return [...map.values()].sort((a, b) => a.n - b.n);
  }

  week(n) {
    return this.weeks().find((w) => w.n === Number(n));
  }

  isEdited(n) {
    return Boolean(this.state.weeks?.[n]) && this.base.weeks.some((w) => w.n === Number(n));
  }

  isCustom(n) {
    return !this.base.weeks.some((w) => w.n === Number(n));
  }

  maxWeek() {
    const ws = this.weeks();
    return ws.length ? ws[ws.length - 1].n : 1;
  }

  /** Acha um treino em qualquer semana. */
  findWorkout(id) {
    for (const w of this.weeks()) {
      const wo = w.workouts.find((x) => x.id === id);
      if (wo) return { week: w, workout: wo };
    }
    return null;
  }

  // ---------- datas ----------

  currentWeek() {
    const start = this.state.startDate;
    if (!start) return 1;
    const days = Math.floor((startOfDay(new Date()) - parseDate(start)) / 86400000);
    const n = Math.floor(days / 7) + 1;
    return Math.min(Math.max(n, 1), this.maxWeek());
  }

  /** Define a data de início de modo que hoje caia na semana `n`. */
  setCurrentWeek(n, { firstTime = false } = {}) {
    const monday = mondayOf(new Date());
    monday.setDate(monday.getDate() - (n - 1) * 7);
    this.store.update((s) => {
      s.startDate = formatDate(monday);
      if (firstTime || !s.trackFrom) s.trackFrom = n;
    });
  }

  weekDates(n) {
    if (!this.state.startDate) return null;
    const a = parseDate(this.state.startDate);
    a.setDate(a.getDate() + (n - 1) * 7);
    const b = new Date(a);
    b.setDate(b.getDate() + 6);
    return [a, b];
  }

  stageOf(n) {
    return STAGES.find((s) => n >= s.from && n <= s.to) || null;
  }

  // ---------- progresso ----------

  isDone(id) {
    return Boolean(this.state.done[id]);
  }

  progress(n) {
    const w = this.week(n);
    if (!w) return { done: 0, total: 0 };
    const total = w.workouts.length;
    const done = w.workouts.filter((x) => this.isDone(x.id)).length;
    return { done, total };
  }

  /** Treinos da semana anterior que não foram feitos (aparecem também na semana `n`). */
  carriedInto(n) {
    if (n > this.currentWeek()) return [];
    if (n - 1 < (this.state.trackFrom || 1)) return []; // antes de começar a usar o app
    const prev = this.week(n - 1);
    if (!prev) return [];
    return prev.workouts.filter((x) => !this.isDone(x.id)).map((x) => ({ week: prev, workout: x }));
  }

  itemCount(workout) {
    return (workout.blocks || []).reduce((acc, b) => acc + b.items.length, 0);
  }

  checkedCount(workout) {
    const c = this.state.checks[workout.id] || {};
    return Object.values(c).filter(Boolean).length;
  }

  isChecked(workoutId, key) {
    return Boolean(this.state.checks[workoutId]?.[key]);
  }

  /** Lista do histórico, mais recente primeiro. */
  history() {
    const out = [];
    for (const [id, when] of Object.entries(this.state.done)) {
      const f = this.findWorkout(id);
      if (f) out.push({ ...f, when: new Date(when) });
    }
    return out.sort((a, b) => b.when - a.when);
  }

  // ---------- edição ----------

  /** Garante uma cópia editável da semana `n` no estado e devolve ela. */
  editableWeek(s, n) {
    if (!s.weeks[n]) s.weeks[n] = structuredClone(this.week(n));
    return s.weeks[n];
  }

  restoreWeek(n) {
    this.store.update((s) => delete s.weeks[n]);
  }

  addWeek(copyFrom) {
    const n = this.maxWeek() + 1;
    const src = copyFrom ? this.week(copyFrom) : null;
    const week = {
      n,
      stage: 'Meus treinos',
      workouts: src ? src.workouts.map((w) => ({ ...structuredClone(w), id: newId() })) : [],
    };
    this.store.update((s) => (s.weeks[n] = week));
    return n;
  }

  deleteWeek(n) {
    this.store.update((s) => delete s.weeks[n]);
  }

  saveWorkout(weekN, workout) {
    this.store.update((s) => {
      const w = this.editableWeek(s, weekN);
      const i = w.workouts.findIndex((x) => x.id === workout.id);
      if (i >= 0) w.workouts[i] = workout;
      else w.workouts.push(workout);
    });
  }

  deleteWorkout(weekN, id) {
    this.store.update((s) => {
      const w = this.editableWeek(s, weekN);
      w.workouts = w.workouts.filter((x) => x.id !== id);
      delete s.done[id];
      delete s.checks[id];
    });
  }
}

// ---------- texto <-> treino (editor) ----------

/**
 * Formato do editor, uma linha por exercício:
 *   # Nome do bloco
 *   Exercício | detalhe | link do vídeo
 */
export function workoutToText(w) {
  const lines = [];
  if (w.steps) {
    for (const s of w.steps) {
      const detail = s.pair
        ? `${s.reps}x (${s.dur} ${s.zone} + ${s.pair.dur} ${s.pair.zone})`
        : `${s.reps > 1 ? s.reps + 'x ' : ''}${s.dur} ${s.zone}`;
      lines.push(`${s.label} | ${detail}`);
    }
    return lines.join('\n');
  }
  for (const b of w.blocks || []) {
    lines.push(`# ${b.name}${b.video ? ' | ' + b.video : ''}`);
    for (const it of b.items) {
      lines.push([it.name, it.detail || '', it.video || ''].join(' | ').replace(/( \| )+$/, ''));
    }
  }
  return lines.join('\n');
}

export function textToBlocks(text) {
  const blocks = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const [name, video] = line.replace(/^#+\s*/, '').split('|').map((x) => x.trim());
      blocks.push({ name: name || 'Bloco', items: [], ...(isHttp(video) ? { video } : {}) });
      continue;
    }
    if (!blocks.length) blocks.push({ name: 'Exercícios', items: [] });
    const [name, detail = '', video = ''] = line.split('|').map((x) => x.trim());
    blocks[blocks.length - 1].items.push({ name, detail, ...(isHttp(video) ? { video } : {}) });
  }
  return blocks;
}

// ---------- utilidades ----------

function isHttp(s) {
  return /^https?:\/\//i.test(s || '');
}

export function newId() {
  return 'c-' + Math.random().toString(36).slice(2, 10);
}

export function runMinutes(w) {
  let total = 0;
  for (const s of w.steps || []) {
    const a = parseInt(s.dur) || 0;
    const isKm = /km/.test(s.dur);
    const b = s.pair ? parseInt(s.pair.dur) || 0 : 0;
    if (!isKm) total += s.reps * (a + b);
  }
  return total;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function mondayOf(d) {
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7; // segunda = 0
  x.setDate(x.getDate() - dow);
  return x;
}

export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function formatDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
