// Ponto de entrada: chave, carregamento do plano, navegação e telas.

import { decryptText } from './crypto.js';
import { Store, cloudEnabled } from './store.js';
import { Plan, STAGES, runMinutes, formatDate } from './plan.js';
import { esc, ring, bar, toast, cheer, hearts, openVideo, closeModal, confirmSheet, chooseSheet, celebrate, dayLabel, shortDate, longDate, monthLabel } from './ui.js';
import { icon } from './icons.js';
import { guided, rest, prefs, seconds, clock, human, runPhases, hiitPhases, unlockAudio } from './timer.js';
import { openDraft, clearDraft, draftDirty, editorHtml, editorInput, editorClick, editorEnter, draftToWorkout } from './editor.js';

const LS_KEY = 'treino.key';
const $view = document.getElementById('view');
const $title = document.getElementById('top-title');
const $back = document.getElementById('back-btn');
const $sync = document.getElementById('sync');
const $tabs = document.getElementById('tabs');
// (Se o HTML em cache ainda for o antigo, cria o que falta em vez de quebrar.)
const $float = document.getElementById('float') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'float', className: 'float', hidden: true }));

let store, plan;
// Nomes ficam dentro do conteúdo criptografado (plan.info), nunca nos arquivos públicos.
let appTitle = 'Meu Treino';
let owner = '';
let author = '';
let route = { name: 'home' };
let animateNext = false;
let renderedDay = '';

// ---------------------------------------------------------------- boot

async function boot() {
  $back.innerHTML = icon.back(26);
  document.querySelectorAll('.tab').forEach((t) => {
    const ic = t.querySelector('.tab-ic');
    if (ic && icon[t.dataset.icon]) ic.innerHTML = icon[t.dataset.icon](24);
  });

  const key = readKey();
  if (!key) return renderLocked();
  let payload;
  try {
    const res = await fetch('data/plan.enc', { cache: 'no-cache' });
    if (!res.ok) throw new Error('plan ' + res.status);
    payload = await res.text();
  } catch (e) {
    // Sem internet e sem cópia salva: não é problema do link, então a chave fica guardada.
    console.error(e);
    return renderOffline();
  }
  try {
    const base = JSON.parse(await decryptText(key, payload));
    store = new Store(key);
    plan = new Plan(base, store);
    owner = base.info?.owner || '';
    author = base.info?.author || '';
    if (owner) appTitle = `Treino da ${owner}`;
    document.title = `${appTitle} 💖`;
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', appTitle);
  } catch (e) {
    console.error(e);
    return renderLocked('Esse link não abriu o app. Confere se copiou ele inteirinho 💭');
  }

  store.onChange((kind) => {
    if (kind === 'status') return renderSync();
    if (kind === 'remote') {
      // Abriu num aparelho novo e a nuvem já tinha o progresso: pula as boas-vindas.
      if (route.name === 'welcome' && store.state.startDate) route = { name: 'home' };
      // Não redesenha no meio de uma edição ou do timer (perderia o que está na tela).
      if (route.name === 'edit' || route.name === 'timer') return;
      render();
    }
  });

  // Recarregou a página: continua na tela em que estava.
  const saved = history.state?.route;
  if (saved?.name && saved.name !== 'welcome') route = saved;
  history.replaceState({ route }, '');
  window.addEventListener('popstate', async (e) => {
    closeModal();
    // Botão voltar do celular no meio de uma edição: não joga fora sem perguntar.
    if (route.name === 'edit' && draftDirty()) {
      history.pushState({ route }, ''); // continua na edição enquanto pergunta
      if (await confirmSheet('Sair sem salvar? O que você mudou nesse treino se perde.', 'Sair sem salvar')) {
        clearDraft();
        history.back();
      }
      return;
    }
    route = e.state?.route || { name: 'home' };
    animateNext = true;
    render();
  });

  document.addEventListener('click', onClick);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    store.pull();
    guided.wake();
    rest.wake();
    // Ficou aberto de um dia pro outro: atualiza saudação, sugestão e semana atual.
    if (renderedDay !== formatDate(new Date()) && route.name !== 'edit' && route.name !== 'timer' && document.getElementById('modal').hidden) render();
  });
  window.addEventListener('online', () => store.pull());
  // Lembra se ela abriu a lista de pendências (pra não fechar a cada toque).
  document.addEventListener('toggle', (e) => e.target.classList?.contains('carried') && (route.carriedOpen = e.target.open), true);

  guided.on(onGuided);
  rest.on(onRest);
  guided.restore();

  if (!store.state.startDate) route = { name: 'welcome' };
  render();
  renderSync();
  store.pull();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

function readKey() {
  const m = location.hash.match(/k=([\w-]{20,})/);
  if (m) {
    localStorage.setItem(LS_KEY, m[1]);
    return m[1];
  }
  return localStorage.getItem(LS_KEY);
}

// ---------------------------------------------------------------- navegação

function go(r) {
  route = r;
  history.pushState({ route }, '');
  animateNext = true;
  render();
  window.scrollTo(0, 0);
}

function setTab(name) {
  route = { name };
  history.replaceState({ route }, '');
  animateNext = true;
  render();
  window.scrollTo(0, 0);
}

const TABS = { home: 'home', week: 'home', workout: 'home', edit: 'home', timer: 'home', history: 'history', tips: 'tips', settings: 'settings' };

function render() {
  const views = { welcome, home, week, workout, edit, timer: timerView, history: historyView, tips, settings };
  const fn = views[route.name] || home;
  if (route.name !== 'edit') clearDraft();
  renderedDay = formatDate(new Date());
  const { title, body, back } = fn(route);
  $title.textContent = title;
  $back.hidden = !back;
  $view.innerHTML = body + footer();
  $view.dataset.route = route.name;
  if (animateNext) {
    $view.classList.remove('enter');
    void $view.offsetWidth;
    $view.classList.add('enter');
    animateNext = false;
  }
  document.querySelectorAll('.tab').forEach((t) => {
    const on = t.dataset.tab === TABS[route.name];
    t.classList.toggle('active', on);
    t.setAttribute('aria-current', on ? 'page' : 'false');
  });
  const bare = route.name === 'welcome' || route.name === 'timer';
  $tabs.hidden = bare;
  document.body.classList.toggle('no-tabs', bare);
  renderFloat();
  if (route.name === 'timer') paintTimer();
}

function renderSync() {
  const map = {
    local: ['cloudOff', 'Salvo no celular'],
    idle: ['cloud', 'Nuvem'],
    syncing: ['cloud', 'Sincronizando…'],
    ok: ['cloudOk', 'Salvo na nuvem'],
    offline: ['cloudOff', 'Sem internet, salvo no celular'],
    error: ['cloudOff', 'Não consegui salvar na nuvem, tento de novo já já'],
  };
  const [ic, label] = map[store.status] || map.idle;
  $sync.innerHTML = icon[ic](22);
  $sync.title = label;
  $sync.setAttribute('aria-label', label);
  $sync.dataset.status = store.status;
}

const footer = () =>
  `<footer class="love">Feito com amor${author ? ` por ${esc(author)}` : ''} <button class="beat" data-action="love" aria-label="Coração">❤</button></footer>`;

// ---------------------------------------------------------------- telas

function renderLocked(msg) {
  $tabs.hidden = true;
  $back.hidden = true;
  $title.textContent = 'Meu Treino';
  $view.innerHTML =
    `
    <section class="welcome">
      <div class="big-heart">🔒</div>
      <h1>Oi! 💕</h1>
      <p>${esc(msg || 'Pra abrir, cola aqui o link secreto que você recebeu.')}</p>
      <form id="key-form" class="key-form">
        <input name="link" placeholder="Cole o link aqui" aria-label="Link secreto" autocomplete="off" autocapitalize="off" spellcheck="false" required>
        <button class="btn btn-main">Abrir 💖</button>
      </form>
    </section>` + footer();
  document.getElementById('key-form').onsubmit = (e) => {
    e.preventDefault();
    const v = new FormData(e.target).get('link').trim();
    const m = v.match(/k=([\w-]{20,})/) || v.match(/^([\w-]{20,})$/);
    if (!m) return toast('Hmm, esse link não parece certo 🤔');
    location.hash = 'k=' + m[1];
    location.reload();
  };
}

function renderOffline() {
  $tabs.hidden = true;
  $back.hidden = true;
  $view.innerHTML =
    `
    <section class="welcome">
      <div class="big-heart">📴</div>
      <h1>Sem internet agora</h1>
      <p>Na primeira vez o app precisa de internet pra carregar os treinos. Depois funciona até offline.</p>
      <button class="btn btn-main" id="retry">Tentar de novo</button>
    </section>` + footer();
  document.getElementById('retry').onclick = () => location.reload();
}

function welcome() {
  const opts = plan
    .weeks()
    .filter((w) => w.n <= 12)
    .map((w) => `<option value="${w.n}">Semana ${w.n}</option>`)
    .join('');
  return {
    title: appTitle,
    body: `
    <section class="welcome">
      <div class="big-heart">💖</div>
      <h1>Oi${owner ? `, ${esc(owner)}` : ''}! Bem-vinda ao seu cantinho de treino</h1>
      <p>Aqui você marca o que já fez, vê o que falta e acompanha sua evolução até os 5 km. ✨</p>
      <label class="field">
        <span>Em qual semana você está agora?</span>
        <select id="start-week">${opts}</select>
      </label>
      <button class="btn btn-main" data-action="start">Bora começar 💪</button>
    </section>`,
  };
}

const PHRASES = [
  'Um passo de cada vez, e os 5 km chegam. 🏃‍♀️',
  'Constância vale mais que perfeição. 🌷',
  'Treino feito é treino perfeito. 🎀',
  'Devagar também é ir. 💜',
  'Hoje é um ótimo dia pra se orgulhar de você. 💖',
  'Você é mais forte do que imagina. 💪',
  'Cada treino é um presente pra você mesma. ✨',
  'O difícil de hoje é o fácil de amanhã. 🌸',
  'Respira, sorri e vai. 🦋',
  'Seu ritmo, seu tempo, sua conquista. 👑',
];

function greeting() {
  const now = new Date();
  const h = now.getHours();
  const hi = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const dayOfYear = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000);
  return `
    <header class="greet">
      <p class="greet-date">${esc(longDate(now))}</p>
      <h2>${hi}${owner ? `, ${esc(owner)}` : ''}! <span class="wave">💕</span></h2>
      <p class="phrase">${PHRASES[dayOfYear % PHRASES.length]}</p>
    </header>`;
}

const typeIcon = (x) => (x.type === 'corrida' ? '🏃‍♀️' : x.type === 'academia' ? '🏋️‍♀️' : '✨');

function workoutMeta(x) {
  if (x.steps) return runSummary(x);
  const total = plan.itemCount(x);
  const ck = plan.checkedCount(x);
  return total ? `${ck ? `${ck}/` : ''}${total} ${total === 1 ? 'exercício' : 'exercícios'}` : '';
}

function suggestionCard() {
  const s = plan.suggestion();
  if (!s) return '';
  const x = s.workout;
  return `
    <button class="suggest card" data-action="open-workout" data-id="${esc(x.id)}">
      <span class="wicon">${typeIcon(x)}</span>
      <span class="wtext">
        <span class="eyebrow">${s.today ? 'Sugestão pra hoje' : 'Que tal agora?'}</span>
        <strong>${esc(x.title)}${x.subtitle ? ` <span class="sub">· ${esc(x.subtitle)}</span>` : ''}</strong>
        <span class="muted">${esc(workoutMeta(x))}</span>
      </span>
      <span class="chev">${icon.chev(20)}</span>
    </button>`;
}

function journey(cur) {
  const weeks = plan.weeks().filter((w) => w.n <= 12);
  if (weeks.length < 12) return '';
  const dots = weeks
    .map((w) => {
      const p = plan.progress(w.n);
      const full = p.total > 0 && p.done === p.total;
      const cls = full ? 'is-done' : w.n === cur ? 'is-current' : w.n < cur ? (p.done ? 'is-part' : 'is-missed') : 'is-future';
      return `<button class="jdot ${cls} ${w.n === cur ? 'is-now' : ''}" data-action="open-week" data-n="${w.n}" aria-label="Semana ${w.n}: ${p.done} de ${p.total} treinos">${full ? '♥' : w.n}</button>`;
    })
    .join('');
  const pct = Math.round(((Math.min(cur, 12) - 1) / 11) * 100);
  return `
    <section class="journey card" aria-label="Caminho até os 5 km">
      <div class="journey-head"><strong>Rumo aos 5 km</strong><span class="muted">semana ${Math.min(cur, 12)} de 12</span></div>
      <div class="journey-track"><span class="journey-line"><span style="width:${pct}%"></span></span>${dots}<span class="jflag" aria-hidden="true">🏁</span></div>
      <div class="journey-stages">${STAGES.map((s) => `<span>${s.emoji} ${esc(s.name)}</span>`).join('')}<span></span></div>
    </section>`;
}

function home() {
  const cur = plan.currentWeek();
  const p = plan.progress(cur);
  const carried = plan.carriedInto(cur).length;
  const pending = p.total - p.done;
  const pendingText =
    pending === 0 && carried === 0
      ? 'Tudo feito! Semana perfeita 🏆'
      : `${pending === 0 ? 'Semana feita! ' : `${pending} ${pending === 1 ? 'treino pendente' : 'treinos pendentes'}`}${carried ? ` · +${carried} da semana passada` : ''}`;
  const w = plan.week(cur);

  const groups = [...STAGES.map((s) => ({ ...s, weeks: plan.weeks().filter((x) => x.n >= s.from && x.n <= s.to) }))];
  const extra = plan.weeks().filter((x) => x.n > 12);
  if (extra.length) groups.push({ name: 'Meus treinos', emoji: '💜', weeks: extra });

  const hero = `
    <button class="hero card" data-action="open-week" data-n="${cur}">
      <div class="hero-text">
        <span class="eyebrow">Semana atual</span>
        <h2>Semana ${cur}</h2>
        <span class="chip">${esc(w?.stage || '')}</span>
        <p class="muted">${pendingText}</p>
      </div>
      ${ring(p.done, p.total, 88)}
    </button>`;

  const list = groups
    .map(
      (g) => `
      <h3 class="section-title">${g.emoji} ${esc(g.name)}${g.from ? ` <small>semanas ${g.from}–${g.to}</small>` : ''}</h3>
      <div class="week-list">
        ${g.weeks.map((x) => weekRow(x, cur)).join('')}
      </div>`
    )
    .join('');

  return {
    title: appTitle,
    body: `${greeting()}${hero}${suggestionCard()}${journey(cur)}${list}
      <button class="btn btn-dashed" data-action="add-week">＋ Criar nova semana</button>`,
  };
}

function weekRow(w, cur) {
  const p = plan.progress(w.n);
  const dates = plan.weekDates(w.n);
  const cls = w.n === cur ? 'is-current' : w.n > cur ? 'is-future' : '';
  return `
    <button class="week-row card ${cls}" data-action="open-week" data-n="${w.n}">
      ${ring(p.done, p.total)}
      <div class="week-row-text">
        <strong>Semana ${w.n}</strong>
        <span class="muted">${dates ? `${shortDate(dates[0])} a ${shortDate(dates[1])}` : ''}${plan.isEdited(w.n) ? ' · editada' : ''}</span>
      </div>
      ${w.n === cur ? '<span class="chip chip-pink">agora</span>' : p.total && p.done === p.total ? '<span class="chip chip-lilac">completa</span>' : ''}
      <span class="chev">${icon.chev(20)}</span>
    </button>`;
}

function week({ n }) {
  const w = plan.week(n);
  if (!w) return home();
  const p = plan.progress(n);
  const carried = plan.carriedInto(n);
  const runs = w.workouts.filter((x) => x.type === 'corrida');
  const gym = w.workouts.filter((x) => x.type === 'academia');
  const other = w.workouts.filter((x) => x.type !== 'corrida' && x.type !== 'academia');
  const dates = plan.weekDates(n);
  const editing = route.editing;
  const carriedOpen = route.carriedOpen ?? carried.length <= 2;

  const section = (title, items) =>
    items.length
      ? `<h3 class="section-title">${title}</h3><div class="stack">${items.map((x, i) => workoutCard(x, n, editing, false, i, items.length)).join('')}</div>`
      : '';

  return {
    title: `Semana ${n}`,
    back: true,
    body: `
      <div class="week-head card">
        <div>
          <span class="chip">${esc(w.stage || '')}</span>
          ${dates ? `<p class="muted">${dayLabel(dates[0])} a ${dayLabel(dates[1])}</p>` : ''}
          <p class="big-count"><strong>${p.done}</strong> de ${p.total} treinos feitos</p>
        </div>
        ${ring(p.done, p.total, 76)}
      </div>
      ${bar(p.done, p.total)}
      ${p.total && p.done === p.total ? '<p class="celebrate">Semana completa! Você é incrível 🏆💕</p>' : ''}
      ${
        carried.length && !editing
          ? `<details class="carried" ${carriedOpen ? 'open' : ''}>
               <summary>💭 ${carried.length} ${carried.length === 1 ? 'treino ficou' : 'treinos ficaram'} da semana ${n - 1}</summary>
               <div class="stack">${carried.map((c) => workoutCard(c.workout, c.week.n, false, true)).join('')}</div>
             </details>`
          : ''
      }
      ${!w.workouts.length && !editing ? '<p class="empty card">Essa semana ainda está em branco. Toque em “Editar esta semana” pra montar seus treinos. 🌷</p>' : ''}
      ${section('🏃‍♀️ Corrida', runs)}
      ${section('🏋️‍♀️ Musculação', gym)}
      ${section('✨ Outros', other)}
      <div class="edit-bar">
        ${
          editing
            ? `<button class="btn btn-soft" data-action="new-workout" data-n="${n}">＋ Adicionar treino</button>
               ${plan.isEdited(n) ? `<button class="btn btn-soft" data-action="restore-week" data-n="${n}">↺ Voltar ao original</button>` : ''}
               ${plan.isCustom(n) && n === plan.maxWeek() ? `<button class="btn btn-danger" data-action="delete-week" data-n="${n}">Apagar semana</button>` : ''}
               <button class="btn btn-main" data-action="toggle-edit" data-n="${n}">Pronto ✓</button>`
            : `<button class="link-btn" data-action="toggle-edit" data-n="${n}">${icon.pencil(18)} Editar esta semana</button>`
        }
      </div>`,
  };
}

function workoutCard(x, weekN, editing, carried = false, i = 0, len = 1) {
  const done = plan.isDone(x.id);
  const meta = [x.steps && x.day ? 'sugestão: ' + esc(x.day.toLowerCase()) : '', esc(workoutMeta(x))].filter(Boolean).join(' · ');
  const at = `data-id="${esc(x.id)}" data-n="${weekN}"`;
  return `
    <div class="wcard card ${done ? 'is-done' : ''} ${editing ? 'is-editing' : ''}">
      <button class="wcard-main" data-action="${editing ? 'edit-workout' : 'open-workout'}" ${at}>
        <span class="wicon">${typeIcon(x)}</span>
        <span class="wtext">
          <strong>${esc(x.title)}${x.subtitle ? ` <span class="sub">· ${esc(x.subtitle)}</span>` : ''}</strong>
          <span class="muted">${carried ? `da semana ${weekN} · ` : ''}${meta}</span>
        </span>
      </button>
      ${
        editing
          ? `<span class="wcard-tools">
               <button class="mini-btn ${i === 0 ? 'is-off' : ''}" data-action="move-workout" data-d="-1" ${at} aria-label="Mover pra cima">${icon.up(18)}</button>
               <button class="mini-btn ${i === len - 1 ? 'is-off' : ''}" data-action="move-workout" data-d="1" ${at} aria-label="Mover pra baixo">${icon.down(18)}</button>
               <button class="mini-btn is-on" data-action="edit-workout" ${at} aria-label="Editar">${icon.pencil(18)}</button>
             </span>`
          : `<button class="heart-check ${done ? 'on' : ''}" data-action="toggle-done" data-id="${esc(x.id)}" aria-pressed="${done}" aria-label="${done ? 'Desmarcar' : 'Marcar como feito'}">
              <span>${done ? '💖' : '🤍'}</span>
            </button>`
      }
    </div>`;
}

function workout({ id }) {
  const f = plan.findWorkout(id);
  if (!f) return home();
  const { workout: w, week: wk } = f;
  const done = plan.isDone(w.id);
  const doneAt = done ? new Date(plan.state.done[w.id]) : null;

  return {
    title: w.title,
    back: true,
    body: `
      <div class="wo-head card ${w.type === 'corrida' ? 'run' : 'gym'}">
        <span class="wo-emoji" aria-hidden="true">${typeIcon(w)}</span>
        <span class="chip">Semana ${wk.n}${w.day ? ` · sugestão: ${esc(w.day.toLowerCase())}` : ''}</span>
        <h2>${esc(w.title)}</h2>
        ${w.subtitle ? `<p class="sub-title">${esc(w.subtitle)}</p>` : ''}
        ${w.intensity ? `<p class="muted">Intensidade: ${esc(w.intensity.toLowerCase())}</p>` : ''}
      </div>
      ${w.steps ? runContent(w) : blocksContent(w)}
      <div class="sticky-cta">
        <button class="btn ${done ? 'btn-done' : 'btn-main'} btn-block" data-action="toggle-done" data-id="${esc(w.id)}">
          ${done ? `Feito ${dayLabel(doneAt)} 💖 <small>(toque pra desmarcar)</small>` : 'Marcar treino como feito 💖'}
        </button>
      </div>`,
  };
}

const zoneChip = (z) => (z ? `<span class="zone zone-${esc(z).toLowerCase()}">${esc(z)}</span>` : '');

/** Botão que abre o timer guiado (ou volta pra ele, se já está rodando esse treino). */
function timerButton(w, blockIndex = null, label = 'Iniciar treino guiado') {
  const s = guided.state;
  const mine = s && !s.done && s.id === w.id && (s.block ?? null) === blockIndex;
  const at = `data-id="${esc(w.id)}"${blockIndex != null ? ` data-b="${blockIndex}"` : ''}`;
  return mine
    ? `<button class="btn btn-timer btn-block" data-action="timer-open">${icon.clock(20)} Voltar pro timer</button>`
    : `<button class="btn btn-timer btn-block" data-action="timer-start" ${at}>${icon.play(18)} ${label}</button>`;
}

function runContent(w) {
  const rows = w.steps
    .map((s) => {
      const main = s.pair || /^corrida|^prova/i.test(s.label);
      return `
        <div class="step ${main ? 'step-main' : ''}">
          <div class="step-reps">${esc(s.reps)}x</div>
          <div class="step-body">
            <div>${zoneChip(s.zone)} <strong>${esc(s.dur)}</strong> ${esc(s.label.toLowerCase())}</div>
            ${s.pair ? `<div>${zoneChip(s.pair.zone)} <strong>${esc(s.pair.dur)}</strong> ${esc(s.pair.label.toLowerCase())}</div>` : ''}
          </div>
        </div>`;
    })
    .join('');
  const summary = runSummary(w);
  return `
    ${w.warmupVideo ? videoRow('Aquecimento dinâmico', 'Antes de começar', w.warmupVideo) : ''}
    <h3 class="section-title">Passo a passo ${summary ? `<small>${esc(summary)} no total</small>` : ''}</h3>
    <div class="steps card">${rows}</div>
    ${timerButton(w)}
    <p class="hint center">O timer avisa cada troca com som e voz. Deixa o app aberto enquanto treina. ✨</p>
    ${w.video ? videoRow('Vídeo explicativo', 'Como fazer esse treino', w.video) : ''}
    <button class="link-btn" data-action="tab" data-tab="tips">💡 O que é Z1, Z3, Z4?</button>`;
}

/** "~38 min" ou, quando tem distância (prova), "5 km + 10 min". */
function runSummary(w) {
  const km = (w.steps || []).filter((s) => /km/.test(s.dur)).map((s) => s.dur);
  const mins = runMinutes(w);
  if (km.length) return [km.join(' + '), mins ? `${mins} min` : ''].filter(Boolean).join(' + ');
  return mins ? `~${mins} min` : '';
}

function videoRow(title, sub, url) {
  return `
    <button class="video-row card" data-action="video" data-url="${esc(url)}" data-title="${esc(title)}">
      <span class="play">${icon.play(18)}</span>
      <span class="wtext"><strong>${esc(title)}</strong><span class="muted">${esc(sub)}</span></span>
    </button>`;
}

// Explicação curtinha do método do bloco, tirada do nome dele.
const METHODS = [
  [/bi-?set/i, 'Dois exercícios seguidos, sem descanso entre eles.'],
  [/drop-?set/i, 'Na última série, quando cansar, baixa a carga e continua.'],
  [/pir[aâ]mide/i, 'Aumenta a carga a cada série.'],
  [/meta de repeti/i, 'Completa as repetições com boa técnica.'],
];
const methodHint = (name) => METHODS.find(([re]) => re.test(name))?.[1] || '';

function restChip(b) {
  const sec = seconds(b.rest, 'seg');
  if (!b.rest) return '';
  return sec
    ? `<button class="rest-chip" data-action="rest" data-sec="${sec}" data-label="${esc(b.rest)}" aria-label="Iniciar descanso de ${esc(b.rest)}">${icon.clock(16)}<span>descanso <strong>${esc(b.rest)}</strong></span></button>`
    : `<span class="rest-chip is-static">${icon.clock(16)}<span>descanso <strong>${esc(b.rest)}</strong></span></span>`;
}

function blocksContent(w) {
  if (!w.blocks?.length) return `<p class="empty card">Nenhum exercício ainda. Na semana, toque em “Editar esta semana” pra adicionar. 🌷</p>`;
  const total = plan.itemCount(w);
  const ck = plan.checkedCount(w);
  return `
    <p class="muted center">${ck} de ${total} exercícios marcados</p>
    ${bar(ck, total)}
    ${w.blocks
      .map((b, bi) => {
        const hint = b.note || methodHint(b.name);
        return `
      <section class="block card">
        <div class="block-head">
          <h3>${esc(b.name)}</h3>
          ${b.video ? `<button class="mini-play" data-action="video" data-url="${esc(b.video)}" data-title="${esc(b.name)}" aria-label="Ver vídeo do bloco">${icon.play(12)} vídeo</button>` : ''}
        </div>
        ${hint ? `<p class="note">${esc(hint)}</p>` : ''}
        ${b.hiit ? timerButton(w, bi, 'Iniciar circuito com timer') : restChip(b)}
        <ul class="items">
          ${b.items
            .map((it, ii) => {
              const key = `${bi}-${ii}`;
              const on = plan.isChecked(w.id, key);
              return `
            <li class="item ${on ? 'on' : ''}">
              <button class="item-check" data-action="toggle-item" data-id="${esc(w.id)}" data-key="${key}" aria-pressed="${on}">
                <span class="box">${on ? '♥' : ''}</span>
                <span class="item-text"><span class="item-name">${esc(it.name)}</span>${it.detail ? `<span class="item-detail">${esc(it.detail)}</span>` : ''}</span>
              </button>
              ${it.video ? `<button class="mini-play" data-action="video" data-url="${esc(it.video)}" data-title="${esc(it.name)}" aria-label="Ver vídeo de ${esc(it.name)}">${icon.play(12)}</button>` : ''}
            </li>`;
            })
            .join('')}
        </ul>
      </section>`;
      })
      .join('')}`;
}

function edit({ id, n }) {
  const existing = id ? plan.findWorkout(id)?.workout : null;
  if (id && !existing) return home();
  openDraft(`${n}:${id || 'novo'}`, existing);
  return { title: id ? 'Editar treino' : 'Novo treino', back: true, body: editorHtml(n) };
}

// ---------------------------------------------------------------- timer guiado

const RING_R = 122;
const RING_C = 2 * Math.PI * RING_R;

function timerView() {
  const v = guided.view();
  const s = guided.state;
  if (!v) {
    // Sem timer rodando (encerrou ou recarregou): volta pro treino.
    route = route.id && plan.findWorkout(route.id) ? { name: 'workout', id: route.id } : { name: 'home' };
    history.replaceState({ route }, '');
    return route.name === 'workout' ? workout(route) : home();
  }

  if (v.done && s.unseen) {
    // O tempo acabou com o app parado: quem sabe se ela treinou é ela.
    return {
      title: s.title,
      back: true,
      body: `
        <section class="welcome timer-done">
          <div class="big-heart">⏱️</div>
          <h1>O timer chegou ao fim</h1>
          <p>Ele terminou enquanto o app estava fechado. Você fez o treino até o final?</p>
          <button class="btn btn-main" data-action="timer-confirm">Fiz sim, marcar 💖</button>
          <button class="btn btn-soft" data-action="timer-close">Ainda não</button>
        </section>`,
    };
  }

  if (v.done) {
    const total = Math.round((s.finishedAt - s.startedAt) / 1000);
    return {
      title: s.title,
      back: true,
      body: `
        <section class="welcome timer-done">
          <div class="big-heart">🎉</div>
          <h1>Treino concluído!</h1>
          <p>Você foi até o fim em <strong>${clock(total)}</strong>. ${s.block != null ? 'Já marquei os exercícios do circuito pra você.' : 'Já marquei como feito pra você.'} 💖</p>
          <button class="btn btn-main" data-action="timer-close">Fechar</button>
        </section>`,
    };
  }

  const p = v.phase;
  const nextDur = v.next ? (v.next.sec != null ? human(v.next.sec) : v.next.dist) : '';
  const opt = (k, ic, label) =>
    `<button class="opt ${prefs.get(k) ? 'on' : ''}" data-action="pref" data-k="${k}" aria-pressed="${Boolean(prefs.get(k))}">${ic}${label}</button>`;
  return {
    title: s.title,
    back: true,
    body: `
      <section class="timer ${v.running ? '' : 'is-paused'}" data-kind="${p.kind}" data-zone="${esc((p.zone || '').toLowerCase())}">
        <p class="timer-count">Etapa ${v.index + 1} de ${v.count}${p.rep ? ` · ${esc(p.rep)}` : ''}</p>
        <div class="timer-ring">
          <svg viewBox="0 0 280 280" aria-hidden="true">
            <circle class="tr-bg" cx="140" cy="140" r="${RING_R}"/>
            <circle id="t-ring" class="tr-fg ${v.timed ? '' : 'is-free'}" cx="140" cy="140" r="${RING_R}" stroke-dasharray="${RING_C}" stroke-dashoffset="0" transform="rotate(-90 140 140)"/>
          </svg>
          <div class="timer-center">
            <span class="timer-label">${esc(p.label)}</span>
            <strong id="t-time" class="timer-time" role="timer">0:00</strong>
            <span class="timer-tag">${v.running ? `${zoneChip(p.zone)}${p.dist ? esc(p.dist) : ''}` : 'pausado'}</span>
          </div>
        </div>
        <p class="timer-next">${v.next ? `Depois: <strong>${esc(v.next.label)}</strong>${nextDur ? ` · ${esc(nextDur)}` : ''}` : 'Última etapa! 💖'}</p>
        <div class="timer-controls">
          <button class="t-btn" data-action="timer-prev" aria-label="Voltar etapa">${icon.prev(26)}</button>
          <button class="t-btn t-main" data-action="timer-toggle" aria-label="${v.running ? 'Pausar' : 'Continuar'}">${v.running ? icon.pause(34) : icon.play(34)}</button>
          <button class="t-btn" data-action="timer-next" aria-label="Pular etapa">${icon.next(26)}</button>
        </div>
        ${v.timed ? '' : `<button class="btn btn-main btn-block" data-action="timer-next">Terminei! 🏁</button>`}
        <div class="timer-total">
          <div class="bar"><span id="t-total" style="width:0%"></span></div>
          <p class="muted" id="t-left"></p>
        </div>
        <div class="timer-opts">
          ${opt('sound', icon.sound(18), 'Som')}
          ${opt('voice', icon.voice(18), 'Voz')}
          <button class="opt opt-stop" data-action="timer-stop">${icon.close(18)}Encerrar</button>
        </div>
      </section>`,
  };
}

/** Atualiza só os números do timer (sem redesenhar a tela). */
function paintTimer() {
  const v = guided.view();
  if (!v || v.done) return;
  const time = document.getElementById('t-time');
  if (!time) return;
  time.textContent = clock(v.timed ? Math.ceil(v.remaining) : v.elapsed);
  const ringEl = document.getElementById('t-ring');
  if (v.timed) ringEl.style.strokeDashoffset = String(RING_C * v.fraction);
  document.getElementById('t-total').style.width = (v.totalFraction * 100).toFixed(1) + '%';
  const left = Math.ceil(v.totalLeft / 60);
  document.getElementById('t-left').textContent = v.totalSec ? (v.totalLeft > 0 ? `Faltam ${left} min de treino` : 'Quase lá!') : '';
}

function onGuided(type) {
  if (type === 'tick') {
    if (route.name === 'timer') paintTimer();
    else paintFloat();
    return;
  }
  if (type === 'done' && guided.state.unseen) {
    // Terminou com o app parado: não marca nada sozinho.
    if (route.name !== 'timer') {
      toast('O timer terminou com o app fechado. Se você treinou, é só marcar 💖');
      return guided.stop();
    }
  } else if (type === 'done') {
    finishGuided();
    if (route.name !== 'timer') {
      // Terminou com ela em outra tela: avisa e encerra.
      toast('Treino concluído! 🎉');
      return guided.stop();
    }
  }
  if (route.name === 'timer' || type === 'stop') render();
  else renderFloat();
}

/** Timer chegou ao fim: marca o treino (ou os exercícios do circuito) como feito. */
function finishGuided() {
  const s = guided.state;
  const f = plan.findWorkout(s.id);
  if (!f) return;
  const w = f.workout;
  store.update((st) => {
    if (s.block != null && w.blocks?.[s.block]) {
      const checks = { ...(st.checks[w.id] || {}) };
      w.blocks[s.block].items.forEach((_, ii) => (checks[`${s.block}-${ii}`] = true));
      st.checks[w.id] = checks;
      const all = w.blocks.every((b, bi) => b.items.every((_, ii) => checks[`${bi}-${ii}`]));
      if (all && !st.done[w.id]) st.done[w.id] = new Date().toISOString();
    } else if (!st.done[w.id]) {
      st.done[w.id] = new Date().toISOString();
    }
  });
  hearts(null, 36);
}

// ---------------------------------------------------------------- avisos flutuantes (descanso e timer rodando)

let floatSig = '';

function renderFloat() {
  const parts = [];
  const v = guided.view();
  if (v && !v.done && route.name !== 'timer') {
    parts.push(`
      <button class="pill pill-timer" data-action="timer-open">
        ${icon.clock(20)}
        <span class="pill-text"><strong id="pill-time"></strong><span>${esc(v.phase.label)}${v.running ? '' : ' · pausado'}</span></span>
        <span class="pill-go">abrir ${icon.chev(16)}</span>
      </button>`);
  }
  const r = rest.state;
  if (r) {
    parts.push(
      r.done
        ? `<div class="pill pill-rest is-done" role="status"><span class="pill-text"><strong>Bora pra próxima! 💪</strong></span>
             <button class="pill-x" data-action="rest-stop" aria-label="Fechar">${icon.close(18)}</button></div>`
        : `<div class="pill pill-rest" role="status">
             <svg class="pill-ring" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" class="ring-bg"/><circle id="rest-ring" cx="20" cy="20" r="16" class="ring-fg" stroke-dasharray="${2 * Math.PI * 16}" transform="rotate(-90 20 20)"/></svg>
             <span class="pill-text"><strong id="rest-time"></strong><span>descanso${r.label ? ` · ${esc(r.label)}` : ''}</span></span>
             <button class="pill-add" data-action="rest-add" aria-label="Mais 15 segundos">+15s</button>
             <button class="pill-x" data-action="rest-stop" aria-label="Parar descanso">${icon.close(18)}</button>
           </div>`
    );
  }
  $float.innerHTML = parts.join('');
  $float.hidden = !parts.length;
  $float.classList.toggle('above-cta', route.name === 'workout' || route.name === 'edit');
  floatSig = `${Boolean(r)}|${r?.done}`;
  paintFloat();
}

function paintFloat() {
  const pill = document.getElementById('pill-time');
  const v = guided.view();
  if (pill && v) pill.textContent = clock(v.timed ? Math.ceil(v.remaining) : v.elapsed);
  const r = rest.state;
  const time = document.getElementById('rest-time');
  if (r && time) {
    time.textContent = clock(Math.ceil(rest.remaining));
    document.getElementById('rest-ring').style.strokeDashoffset = String(2 * Math.PI * 16 * (1 - rest.remaining / r.total));
  }
}

function onRest(r) {
  if (`${Boolean(r)}|${r?.done}` !== floatSig) renderFloat();
  else paintFloat();
}

// ---------------------------------------------------------------- histórico, dicas, ajustes

function calendar(offset) {
  const today = new Date();
  const first = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // segunda = 0
  const byDay = plan.doneByDay();
  const todayKey = formatDate(today);
  let trained = 0;
  const cells = Array.from({ length: lead }, () => '<span></span>');
  for (let d = 1; d <= days; d++) {
    const k = formatDate(new Date(first.getFullYear(), first.getMonth(), d));
    const n = byDay.get(k) || 0;
    if (n) trained++;
    cells.push(`<span class="cal-day ${n ? 'has' : ''} ${k === todayKey ? 'today' : ''}" ${n ? `aria-label="Dia ${d}: ${n} ${n === 1 ? 'treino' : 'treinos'}"` : ''}>${d}${n > 1 ? `<i>${n}</i>` : ''}</span>`);
  }
  return `
    <div class="card cal">
      <div class="cal-head">
        <button class="mini-btn" data-action="cal" data-m="${offset - 1}" aria-label="Mês anterior">${icon.back(18)}</button>
        <strong>${esc(monthLabel(first).replace(/^./, (c) => c.toUpperCase()))}</strong>
        <button class="mini-btn ${offset >= 0 ? 'is-off' : ''}" data-action="cal" data-m="${offset + 1}" aria-label="Próximo mês">${icon.chev(18)}</button>
      </div>
      <div class="cal-grid cal-week">${['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="cal-grid">${cells.join('')}</div>
      <p class="muted center">${trained ? `${trained} ${trained === 1 ? 'dia de treino' : 'dias de treino'} nesse mês 💖` : 'Nenhum treino nesse mês ainda'}</p>
    </div>`;
}

function historyView({ m = 0 }) {
  const items = plan.history();
  const cur = plan.currentWeek();
  const past = plan.weeks().filter((w) => w.n <= cur);
  const totalDone = items.length;
  const fullWeeks = past.filter((w) => {
    const p = plan.progress(w.n);
    return p.total && p.done === p.total;
  }).length;

  const byDay = new Map();
  for (const it of items) {
    const k = it.when.toDateString();
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(it);
  }

  return {
    title: 'Histórico',
    body: `
      <div class="stats">
        <div class="stat card"><strong>${totalDone}</strong><span>${totalDone === 1 ? 'treino feito' : 'treinos feitos'}</span></div>
        <div class="stat card"><strong>${fullWeeks}</strong><span>${fullWeeks === 1 ? 'semana completa' : 'semanas completas'}</span></div>
        <div class="stat card"><strong>${streakWeeks()}</strong><span>semanas seguidas treinando</span></div>
      </div>
      <h3 class="section-title">🗓️ Seus dias de treino</h3>
      ${calendar(Math.min(0, Number(m) || 0))}
      <h3 class="section-title">📊 Semana a semana</h3>
      <div class="card hist-weeks">
        ${past
          .slice()
          .reverse()
          .map((w) => {
            const p = plan.progress(w.n);
            return `<button class="hist-week" data-action="open-week" data-n="${w.n}">
              <span>Semana ${w.n}</span>${bar(p.done, p.total)}<span class="muted">${p.done}/${p.total}</span></button>`;
          })
          .join('')}
      </div>
      <h3 class="section-title">💖 O que você já fez</h3>
      ${
        items.length
          ? [...byDay.entries()]
              .map(
                ([, list]) => `
          <div class="hist-day">
            <span class="hist-date">${dayLabel(list[0].when)}</span>
            ${list
              .map(
                (it) => `<button class="hist-item card" data-action="open-workout" data-id="${esc(it.workout.id)}">
                  <span class="wicon">${typeIcon(it.workout)}</span>
                  <span class="wtext"><strong>${esc(it.workout.title)}</strong><span class="muted">Semana ${it.week.n}${it.workout.subtitle ? ' · ' + esc(it.workout.subtitle) : ''}</span></span>
                </button>`
              )
              .join('')}
          </div>`
              )
              .join('')
          : '<p class="empty card">Ainda nada por aqui. O primeiro treino vai ser lindo! 🌷</p>'
      }`,
  };
}

function streakWeeks() {
  // Semanas seguidas (até a atual) com pelo menos um treino feito.
  let n = plan.currentWeek();
  if (plan.progress(n).done === 0) n--; // a semana atual ainda pode estar começando
  let streak = 0;
  while (n >= 1 && plan.progress(n).done > 0) {
    streak++;
    n--;
  }
  return streak;
}

function tips() {
  const info = plan.base.info;
  return {
    title: 'Dicas',
    body: `
      <h3 class="section-title">❤️‍🔥 Zonas de esforço (corrida)</h3>
      <p class="muted">Sem frequencímetro? Vai pela respiração e por quanto dá pra conversar.</p>
      <div class="stack">
        ${info.zones
          .map(
            (z) => `<div class="zone-card card">${zoneChip(z.z)}
              <div><strong>${esc(z.name)}</strong> <span class="muted">${esc(z.fc)}</span><p>${esc(z.feel)}</p></div></div>`
          )
          .join('')}
      </div>
      <h3 class="section-title">🎬 Vídeos de explicação</h3>
      <div class="stack">${info.videos.map((v) => videoRow(v.title, 'Do seu plano', v.url)).join('')}</div>
      <h3 class="section-title">🏋️‍♀️ Termos da musculação</h3>
      <div class="card glossary">
        <p><strong>Bi-set:</strong> dois exercícios seguidos, sem descanso entre eles.</p>
        <p><strong>Drop-set:</strong> na última série, quando cansar, baixa a carga e continua.</p>
        <p><strong>Pirâmide:</strong> aumenta a carga a cada série.</p>
        <p><strong>Meta de repetição:</strong> completar as repetições com boa técnica.</p>
        <p><strong>3 x 12:</strong> 3 séries de 12 repetições.</p>
        <p><strong>Descanso:</strong> o intervalo entre uma série e outra. Cada bloco mostra o dele.</p>
      </div>
      <h3 class="section-title">⏱️ Timers</h3>
      <div class="card glossary">
        <p><strong>Corrida:</strong> em “Iniciar treino guiado” o app conta cada etapa e avisa a hora de correr e de caminhar, com som e voz.</p>
        <p><strong>HIIT:</strong> o circuito do Treino C tem timer próprio, com os 20 segundos de exercício e os 10 de intervalo.</p>
        <p><strong>Descanso:</strong> na musculação, toque em “descanso” no bloco pra contar o intervalo entre as séries.</p>
        <p class="muted">Deixa o app aberto e a tela ligada enquanto o timer roda. Se o celular estiver no silencioso, o som pode não tocar.</p>
      </div>`,
  };
}

function settings() {
  const cur = plan.currentWeek();
  const opts = plan
    .weeks()
    .map((w) => w.n)
    .map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>Semana ${n}</option>`)
    .join('');
  const sw = (k, label, sub) => `
    <button class="switch-row" role="switch" aria-checked="${Boolean(prefs.get(k))}" data-action="pref" data-k="${k}">
      <span class="wtext"><strong>${label}</strong><span class="muted">${sub}</span></span>
      <span class="switch ${prefs.get(k) ? 'on' : ''}"></span>
    </button>`;
  return {
    title: 'Ajustes',
    body: `
      <div class="card settings">
        <label class="field"><span>Em qual semana você está?</span>
          <select data-change="set-week">${opts}</select>
        </label>
        <p class="hint">O app avança de semana sozinho toda segunda-feira.</p>
      </div>
      <div class="card settings">
        <p><strong>Timers</strong></p>
        ${sw('sound', 'Som', 'Bipes na troca de etapa e no fim do descanso')}
        ${sw('voice', 'Voz', 'Fala o nome de cada etapa da corrida e do HIIT')}
        ${navigator.vibrate ? sw('vibrate', 'Vibração', 'Vibra junto com o som') : ''}
      </div>
      <div class="card settings">
        <p><strong>Salvamento</strong></p>
        <p class="muted">${cloudEnabled() ? 'Seu progresso fica salvo no celular e na nuvem. Se trocar de celular, é só abrir o mesmo link.' : 'Seu progresso fica salvo neste celular.'}</p>
        ${cloudEnabled() ? '<button class="btn btn-soft" data-action="sync-now">🔄 Sincronizar agora</button>' : ''}
        <button class="btn btn-soft" data-action="copy-link">🔗 Copiar meu link secreto</button>
        <p class="hint">Guarde esse link: é a chave do seu app. Não precisa de senha.</p>
      </div>
      <div class="card settings">
        <p><strong>Instalar no celular</strong></p>
        <p class="muted">iPhone: no Safari, toque em Compartilhar → "Adicionar à Tela de Início".<br>Android: no Chrome, menu ⋮ → "Adicionar à tela inicial".</p>
      </div>
      <div class="card settings">
        <button class="btn btn-danger" data-action="reset">Apagar todo o progresso</button>
      </div>`,
  };
}

// ---------------------------------------------------------------- ações

/** Depois de marcar um treino: comemora do tamanho da conquista. */
function celebrateDone(weekN, el) {
  const p = plan.progress(weekN);
  if (p.total && p.done === p.total) {
    const planDone = weekN <= 12 && plan.weeks().filter((w) => w.n <= 12).every((w) => {
      const x = plan.progress(w.n);
      return x.total && x.done === x.total;
    });
    const stage = plan.stageOf(weekN);
    const stageDone = stage && weekN === stage.to;
    celebrate(
      planDone
        ? { emoji: '👑', title: 'Você completou o plano inteiro!', text: 'Doze semanas, do primeiro treino aos 5 km. Que orgulho! 💖', button: 'Eu consegui! 💖' }
        : stageDone
          ? { emoji: stage.emoji, title: `Semana ${weekN} completa!`, text: `Você fechou a etapa ${stage.name}. Cada semana te deixa mais perto dos 5 km. 💕` }
          : { emoji: '🏆', title: `Semana ${weekN} completa!`, text: `${p.total} de ${p.total} treinos feitos. Você é incrível! 💕` }
    );
  } else {
    hearts(el);
    toast(cheer());
  }
}

async function onClick(e) {
  const modal = document.getElementById('modal');
  if (e.target === modal && !modal.onclick) return closeModal();

  const ed = e.target.closest('[data-ed]');
  if (ed) {
    const focus = editorClick(ed);
    if (focus === null) return;
    render();
    if (focus) document.querySelector(focus)?.focus();
    return;
  }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, id, n, key, url, title, tab } = el.dataset;
  // Com timer rodando, qualquer toque acorda o som (o iPhone suspende o áudio à toa).
  if (guided.state?.running || rest.state) unlockAudio();
  // Saindo da edição com mudança não salva: pergunta antes.
  if (route.name === 'edit' && draftDirty() && ['back', 'tab', 'timer-open'].includes(action)) {
    if (!(await confirmSheet('Sair sem salvar? O que você mudou nesse treino se perde.', 'Sair sem salvar'))) return;
    clearDraft();
  }

  switch (action) {
    case 'start': {
      const chosen = Number(document.getElementById('start-week').value);
      // Aparelho novo: antes de começar do zero, confere se a nuvem já tem progresso.
      if (!store.everSynced) {
        el.disabled = true;
        await store.pull();
        el.disabled = false;
        if (store.state.startDate) break; // já tinha: a tela inicial abriu sozinha
      }
      if (route.name !== 'welcome') break;
      plan.setCurrentWeek(chosen, { firstTime: true });
      route = { name: 'home' };
      history.replaceState({ route }, '');
      animateNext = true;
      render();
      hearts(null, 24);
      break;
    }
    case 'back':
      history.back();
      break;
    case 'tab':
      setTab(tab);
      break;
    case 'open-week':
      go({ name: 'week', n: Number(n) });
      break;
    case 'open-workout':
      go({ name: 'workout', id });
      break;
    case 'toggle-done': {
      const wasDone = plan.isDone(id);
      const f = plan.findWorkout(id);
      if (!f) break;
      store.update((s) => {
        if (wasDone) delete s.done[id];
        else s.done[id] = new Date().toISOString();
      });
      render();
      if (!wasDone) celebrateDone(f.week.n, document.querySelector(`[data-action="toggle-done"][data-id="${CSS.escape(id)}"]`));
      break;
    }
    case 'toggle-item': {
      const f = plan.findWorkout(id);
      if (!f) break;
      const was = plan.isChecked(id, key);
      store.update((s) => {
        s.checks[id] = { ...(s.checks[id] || {}), [key]: !was };
      });
      // Marcou todos os exercícios? Marca o treino inteiro.
      if (!was && !plan.isDone(id) && plan.checkedCount(f.workout) >= plan.itemCount(f.workout)) {
        store.update((s) => (s.done[id] = new Date().toISOString()));
        render();
        const p = plan.progress(f.week.n);
        if (p.total && p.done === p.total) celebrateDone(f.week.n);
        else {
          hearts(null, 28);
          toast('Treino completo! ' + cheer());
        }
      } else {
        render();
      }
      break;
    }
    case 'video':
      openVideo(url, title);
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'love':
      hearts(el, 16);
      break;

    // ----- timers
    case 'rest':
      rest.start(Number(el.dataset.sec), el.dataset.label);
      break;
    case 'rest-add':
      rest.add(15);
      break;
    case 'rest-stop':
      rest.stop();
      break;
    case 'timer-start': {
      const f = plan.findWorkout(id);
      if (!f) break;
      const bi = el.dataset.b != null ? Number(el.dataset.b) : null;
      const phases = bi != null ? hiitPhases(f.workout.blocks?.[bi] || {}) : runPhases(f.workout);
      if (!phases.length) {
        toast('Esse treino não tem tempos pra cronometrar 🤔');
        break;
      }
      unlockAudio(); // precisa acontecer dentro do toque
      if (guided.active && !guided.state.done && !(await confirmSheet('Já tem um timer rodando. Começar esse no lugar?', 'Começar'))) break;
      rest.stop();
      guided.start({ id, block: bi, title: f.workout.title, kind: bi != null ? 'hiit' : 'run', phases });
      go({ name: 'timer', id });
      break;
    }
    case 'timer-open':
      go({ name: 'timer', id: guided.state?.id });
      break;
    case 'timer-toggle':
      guided.toggle();
      break;
    case 'timer-next':
      guided.next();
      break;
    case 'timer-prev':
      guided.prev();
      break;
    case 'timer-stop':
      if (await confirmSheet('Encerrar o timer? O treino não é marcado como feito.', 'Encerrar')) {
        guided.stop();
        history.back();
      }
      break;
    case 'timer-confirm':
      if (guided.state?.done) finishGuided();
      guided.stop();
      history.back();
      toast('Marcado! ' + cheer());
      break;
    case 'timer-close':
      guided.stop();
      history.back();
      break;
    case 'pref': {
      const k = el.dataset.k;
      prefs.set(k, !prefs.get(k));
      if (prefs.get(k)) unlockAudio();
      if (k === 'voice' && !prefs.get(k)) window.speechSynthesis?.cancel();
      render();
      break;
    }
    case 'cal':
      route = { ...route, m: Number(el.dataset.m) };
      history.replaceState({ route }, '');
      render();
      break;

    // ----- edição
    case 'toggle-edit':
      route = { ...route, editing: !route.editing };
      history.replaceState({ route }, '');
      render();
      break;
    case 'edit-workout':
      go({ name: 'edit', id, n: Number(n) });
      break;
    case 'new-workout':
      go({ name: 'edit', n: Number(n) });
      break;
    case 'move-workout':
      plan.moveWorkout(Number(n), id, Number(el.dataset.d));
      render();
      break;
    case 'delete-workout':
      if (await confirmSheet('Apagar esse treino?', 'Apagar')) {
        plan.deleteWorkout(Number(n), id);
        clearDraft();
        history.back();
      }
      break;
    case 'restore-week':
      if (await confirmSheet('Voltar essa semana pro plano original? Suas edições nela somem.', 'Voltar')) {
        plan.restoreWeek(Number(n));
        render();
      }
      break;
    case 'add-week': {
      const last = plan.maxWeek();
      const choice = await chooseSheet(`Criar a semana ${last + 1}`, [
        ['copy', `Copiar treinos da semana ${last}`],
        ['blank', 'Começar em branco'],
      ]);
      if (!choice) break;
      const newN = plan.addWeek(choice === 'copy' ? last : null);
      go({ name: 'week', n: newN, editing: true });
      break;
    }
    case 'delete-week':
      if (Number(n) !== plan.maxWeek()) break; // só a última, pra não abrir buraco na numeração
      if (await confirmSheet(`Apagar a semana ${n} inteira?`, 'Apagar')) {
        plan.deleteWeek(Number(n));
        setTab('home');
      }
      break;

    // ----- ajustes
    case 'sync-now':
      await store.pull();
      toast(store.status === 'ok' ? 'Tudo sincronizado ☁️' : 'Não deu agora, tento de novo depois');
      break;
    case 'copy-link': {
      const link = `${location.origin}${location.pathname}#k=${localStorage.getItem(LS_KEY)}`;
      try {
        await navigator.clipboard.writeText(link);
        toast('Link copiado 🔗');
      } catch {
        prompt('Copie seu link:', link);
      }
      break;
    }
    case 'reset':
      if (await confirmSheet('Tem certeza? Isso apaga todos os treinos marcados e edições.', 'Apagar tudo')) {
        store.resetAll();
        render();
        toast('Progresso apagado');
      }
      break;
  }
}

document.addEventListener('change', (e) => {
  if (e.target.dataset.change === 'set-week') {
    plan.setCurrentWeek(Number(e.target.value));
    toast(`Pronto, você está na semana ${e.target.value} 💪`);
  }
  if (e.target.closest?.('#edit-form')) editorInput(e.target);
});

document.addEventListener('input', (e) => {
  if (e.target.closest?.('#edit-form')) editorInput(e.target);
});

// Enter no teclado não salva o treino: pula pro próximo campo.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && editorEnter(e.target)) e.preventDefault();
});

document.addEventListener('submit', (e) => {
  if (e.target.id !== 'edit-form') return;
  e.preventDefault();
  const n = Number(e.target.dataset.n);
  const existing = route.id ? plan.findWorkout(route.id)?.workout : null;
  const out = draftToWorkout(existing);
  if (out.error) {
    toast(out.error);
    document.querySelector(out.focus)?.focus();
    return;
  }
  plan.saveWorkout(n, out.workout, out.checks);
  clearDraft();
  toast('Treino salvo 💖');
  history.back();
});

boot();
