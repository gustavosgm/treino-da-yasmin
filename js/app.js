// Ponto de entrada: chave, carregamento do plano, navegação e telas.

import { decryptText } from './crypto.js';
import { Store, cloudEnabled } from './store.js';
import { Plan, STAGES, workoutToText, textToBlocks, newId, runMinutes } from './plan.js';
import { esc, ring, bar, toast, cheer, hearts, openVideo, closeModal, confirmSheet, chooseSheet, dayLabel, shortDate } from './ui.js';

const LS_KEY = 'treino.key';
const $view = document.getElementById('view');
const $title = document.getElementById('top-title');
const $back = document.getElementById('back-btn');
const $sync = document.getElementById('sync');

let store, plan;
// Nomes ficam dentro do conteúdo criptografado (plan.info), nunca nos arquivos públicos.
let appTitle = 'Meu Treino';
let owner = '';
let author = '';
let route = { name: 'home' };

// ---------------------------------------------------------------- boot

async function boot() {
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
      // Não redesenha no meio de uma edição (perderia o que está sendo digitado).
      if (route.name === 'edit') return;
      render();
    }
  });

  history.replaceState({ route }, '');
  window.addEventListener('popstate', (e) => {
    closeModal();
    route = e.state?.route || { name: 'home' };
    render();
  });

  document.addEventListener('click', onClick);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && store.pull());
  window.addEventListener('online', () => store.pull());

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
  render();
  window.scrollTo(0, 0);
}

function setTab(name) {
  route = { name };
  history.replaceState({ route }, '');
  render();
  window.scrollTo(0, 0);
}

const TABS = { home: 'home', week: 'home', workout: 'home', edit: 'home', history: 'history', tips: 'tips', settings: 'settings' };

function render() {
  const views = { welcome, home, week, workout, edit, history: historyView, tips, settings };
  const fn = views[route.name] || home;
  const { title, body, back } = fn(route);
  $title.textContent = title;
  $back.hidden = !back;
  $view.innerHTML = body + footer();
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === TABS[route.name]));
  document.getElementById('tabs').hidden = route.name === 'welcome';
}

function renderSync() {
  const map = {
    local: ['📱', 'Salvo no celular'],
    idle: ['☁️', 'Nuvem'],
    syncing: ['🔄', 'Sincronizando…'],
    ok: ['☁️', 'Salvo na nuvem'],
    offline: ['📴', 'Sem internet, salvo no celular'],
    error: ['⚠️', 'Não consegui salvar na nuvem, tento de novo já já'],
  };
  const [icon, label] = map[store.status] || map.idle;
  $sync.textContent = icon;
  $sync.title = label;
  $sync.setAttribute('aria-label', label);
  $sync.dataset.status = store.status;
}

const footer = () => `<footer class="love">Feito com amor${author ? ` por ${esc(author)}` : ''} <span class="beat">❤</span></footer>`;

// ---------------------------------------------------------------- telas

function renderLocked(msg) {
  document.getElementById('tabs').hidden = true;
  $back.hidden = true;
  $title.textContent = 'Meu Treino';
  $view.innerHTML = `
    <section class="welcome">
      <div class="big-heart">🔒</div>
      <h1>Oi! 💕</h1>
      <p>${esc(msg || 'Pra abrir, cola aqui o link secreto que você recebeu.')}</p>
      <form id="key-form" class="key-form">
        <input name="link" placeholder="Cole o link aqui" autocomplete="off" required>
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
  document.getElementById('tabs').hidden = true;
  $back.hidden = true;
  $view.innerHTML = `
    <section class="welcome">
      <div class="big-heart">📴</div>
      <h1>Sem internet agora</h1>
      <p>Na primeira vez o app precisa de internet pra carregar os treinos. Depois funciona até offline.</p>
      <button class="btn btn-main" onclick="location.reload()">Tentar de novo</button>
    </section>` + footer();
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
      ${ring(p.done, p.total, 84)}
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
    body: `${hero}${list}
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
      <span class="chev">›</span>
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

  const section = (title, items) =>
    items.length ? `<h3 class="section-title">${title}</h3><div class="stack">${items.map((x) => workoutCard(x, n, editing)).join('')}</div>` : '';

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
        ${ring(p.done, p.total, 72)}
      </div>
      ${bar(p.done, p.total)}
      ${p.total && p.done === p.total ? '<p class="celebrate">Semana completa! Você é incrível 🏆💕</p>' : ''}
      ${
        carried.length && !editing
          ? `<details class="carried" ${carried.length <= 2 ? 'open' : ''}>
               <summary>💭 ${carried.length} ${carried.length === 1 ? 'treino ficou' : 'treinos ficaram'} da semana ${n - 1}</summary>
               <div class="stack">${carried.map((c) => workoutCard(c.workout, c.week.n, false, true)).join('')}</div>
             </details>`
          : ''
      }
      ${section('🏃‍♀️ Corrida', runs)}
      ${section('🏋️‍♀️ Musculação', gym)}
      ${section('✨ Outros', other)}
      <div class="edit-bar">
        ${
          editing
            ? `<button class="btn btn-soft" data-action="new-workout" data-n="${n}">＋ Adicionar treino</button>
               ${plan.isEdited(n) ? `<button class="btn btn-soft" data-action="restore-week" data-n="${n}">↺ Voltar ao original</button>` : ''}
               ${plan.isCustom(n) ? `<button class="btn btn-danger" data-action="delete-week" data-n="${n}">Apagar semana</button>` : ''}
               <button class="btn btn-main" data-action="toggle-edit" data-n="${n}">Pronto ✓</button>`
            : `<button class="link-btn" data-action="toggle-edit" data-n="${n}">✏️ Editar esta semana</button>`
        }
      </div>`,
  };
}

function workoutCard(x, weekN, editing, carried = false) {
  const done = plan.isDone(x.id);
  let meta = '';
  if (x.type === 'corrida' && x.steps) {
    meta = [x.day ? 'sugestão: ' + esc(x.day.toLowerCase()) : '', runSummary(x)].filter(Boolean).join(' · ');
  } else {
    const total = plan.itemCount(x);
    const ck = plan.checkedCount(x);
    meta = total ? `${ck ? `${ck}/` : ''}${total} exercícios` : '';
  }
  const icon = x.type === 'corrida' ? '🏃‍♀️' : x.type === 'academia' ? '🏋️‍♀️' : '✨';
  return `
    <div class="wcard card ${done ? 'is-done' : ''}">
      <button class="wcard-main" data-action="open-workout" data-id="${esc(x.id)}">
        <span class="wicon">${icon}</span>
        <span class="wtext">
          <strong>${esc(x.title)}${x.subtitle ? ` <span class="sub">· ${esc(x.subtitle)}</span>` : ''}</strong>
          <span class="muted">${carried ? `da semana ${weekN} · ` : ''}${meta}</span>
        </span>
      </button>
      ${
        editing
          ? `<button class="icon-btn" data-action="edit-workout" data-id="${esc(x.id)}" data-n="${weekN}" aria-label="Editar">✏️</button>`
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

  let content = '';
  if (w.steps) content = runContent(w);
  else content = blocksContent(w);

  return {
    title: w.title,
    back: true,
    body: `
      <div class="wo-head card ${w.type === 'corrida' ? 'run' : 'gym'}">
        <span class="chip">Semana ${wk.n}${w.day ? ` · sugestão: ${esc(w.day.toLowerCase())}` : ''}</span>
        <h2>${esc(w.title)}</h2>
        ${w.subtitle ? `<p class="sub-title">${esc(w.subtitle)}</p>` : ''}
        ${w.intensity ? `<p class="muted">Intensidade: ${esc(w.intensity.toLowerCase())}</p>` : ''}
      </div>
      ${content}
      <div class="sticky-cta">
        <button class="btn ${done ? 'btn-done' : 'btn-main'} btn-block" data-action="toggle-done" data-id="${esc(w.id)}">
          ${done ? `Feito ${dayLabel(doneAt)} 💖 <small>(toque pra desmarcar)</small>` : 'Marcar treino como feito 💖'}
        </button>
      </div>`,
  };
}

function runContent(w) {
  const zone = (z) => `<span class="zone zone-${esc(z).toLowerCase()}">${esc(z)}</span>`;
  const rows = w.steps
    .map((s) => {
      if (s.pair) {
        return `
        <div class="step step-main">
          <div class="step-reps">${s.reps}x</div>
          <div class="step-body">
            <div>${zone(s.zone)} <strong>${esc(s.dur)}</strong> ${esc(s.label.toLowerCase())}</div>
            <div>${zone(s.pair.zone)} <strong>${esc(s.pair.dur)}</strong> ${esc(s.pair.label.toLowerCase())}</div>
          </div>
        </div>`;
      }
      return `
        <div class="step ${s.label.startsWith('Corrida') || s.label === 'Prova' ? 'step-main' : ''}">
          <div class="step-reps">${s.reps}x</div>
          <div class="step-body"><div>${zone(s.zone)} <strong>${esc(s.dur)}</strong> ${esc(s.label.toLowerCase())}</div></div>
        </div>`;
    })
    .join('');
  const summary = runSummary(w);
  return `
    ${w.warmupVideo ? videoRow('Aquecimento dinâmico', 'Antes de começar', w.warmupVideo) : ''}
    <h3 class="section-title">Passo a passo ${summary ? `<small>${summary} no total</small>` : ''}</h3>
    <div class="steps card">${rows}</div>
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
      <span class="play">▶</span>
      <span class="wtext"><strong>${esc(title)}</strong><span class="muted">${esc(sub)}</span></span>
    </button>`;
}

function blocksContent(w) {
  if (!w.blocks?.length) return `<p class="empty card">Nenhum exercício ainda. Toque em ✏️ na semana pra adicionar.</p>`;
  const total = plan.itemCount(w);
  const ck = plan.checkedCount(w);
  return `
    <p class="muted center">${ck} de ${total} exercícios marcados</p>
    ${bar(ck, total)}
    ${w.blocks
      .map(
        (b, bi) => `
      <section class="block card">
        <div class="block-head">
          <h3>${esc(b.name)}</h3>
          ${b.video ? `<button class="mini-play" data-action="video" data-url="${esc(b.video)}" data-title="${esc(b.name)}" aria-label="Ver vídeo do bloco">▶ vídeo</button>` : ''}
        </div>
        ${b.note ? `<p class="note">${esc(b.note)}</p>` : ''}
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
              ${it.video ? `<button class="mini-play" data-action="video" data-url="${esc(it.video)}" data-title="${esc(it.name)}" aria-label="Ver vídeo">▶</button>` : ''}
            </li>`;
            })
            .join('')}
        </ul>
      </section>`
      )
      .join('')}`;
}

function edit({ id, n }) {
  const isNew = !id;
  const w = isNew ? { id: newId(), type: 'academia', title: '', subtitle: '', blocks: [] } : plan.findWorkout(id)?.workout;
  if (!w) return home();
  const text = workoutToText(w);
  return {
    title: isNew ? 'Novo treino' : 'Editar treino',
    back: true,
    body: `
      <form id="edit-form" class="edit-form card" data-id="${esc(w.id)}" data-n="${n}" data-new="${isNew ? 1 : ''}">
        <label class="field"><span>Tipo</span>
          <select name="type">
            ${[['academia', 'Musculação 🏋️‍♀️'], ['corrida', 'Corrida 🏃‍♀️'], ['outro', 'Outro ✨']]
              .map(([v, l]) => `<option value="${v}" ${w.type === v ? 'selected' : ''}>${l}</option>`)
              .join('')}
          </select>
        </label>
        <label class="field"><span>Nome</span><input name="title" value="${esc(w.title)}" placeholder="Ex.: Treino A" required></label>
        <label class="field"><span>Descrição</span><input name="subtitle" value="${esc(w.subtitle || '')}" placeholder="Ex.: Membros inferiores"></label>
        <label class="field"><span>Exercícios</span>
          <textarea name="body" rows="12" placeholder="# Bloco 1\nAgachamento | 3 x 12 | link do vídeo (opcional)">${esc(text)}</textarea>
        </label>
        <p class="hint">Uma linha por exercício: <code>nome | séries | link do vídeo</code>. Linha começando com <code>#</code> vira um bloco.</p>
        <div class="row-btns">
          ${isNew ? '' : `<button type="button" class="btn btn-danger" data-action="delete-workout" data-id="${esc(w.id)}" data-n="${n}">Apagar</button>`}
          <button class="btn btn-main">Salvar 💾</button>
        </div>
      </form>`,
  };
}

function historyView() {
  const items = plan.history();
  const cur = plan.currentWeek();
  const past = plan.weeks().filter((w) => w.n <= cur);
  const totalDone = items.length;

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
        <div class="stat card"><strong>${totalDone}</strong><span>treinos feitos</span></div>
        <div class="stat card"><strong>${past.filter((w) => { const p = plan.progress(w.n); return p.total && p.done === p.total; }).length}</strong><span>semanas completas</span></div>
        <div class="stat card"><strong>${streakWeeks()}</strong><span>semanas seguidas treinando</span></div>
      </div>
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
                  <span>${it.workout.type === 'corrida' ? '🏃‍♀️' : '🏋️‍♀️'}</span>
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
            (z) => `<div class="zone-card card"><span class="zone zone-${z.z.toLowerCase()}">${z.z}</span>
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
      </div>`,
  };
}

function settings() {
  const cur = plan.currentWeek();
  const opts = Array.from({ length: plan.maxWeek() }, (_, i) => i + 1)
    .map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>Semana ${n}</option>`)
    .join('');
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

async function onClick(e) {
  const modal = document.getElementById('modal');
  if (e.target === modal && !modal.onclick) return closeModal();

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, id, n, key, url, title, tab } = el.dataset;

  switch (action) {
    case 'start': {
      plan.setCurrentWeek(Number(document.getElementById('start-week').value), { firstTime: true });
      route = { name: 'home' };
      history.replaceState({ route }, '');
      render();
      hearts(el);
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
      store.update((s) => {
        if (wasDone) delete s.done[id];
        else s.done[id] = new Date().toISOString();
      });
      render();
      if (!wasDone) {
        const p = plan.progress(f.week.n);
        if (p.done === p.total) {
          hearts(null, 36);
          toast('Semana completa! 🏆💕');
        } else {
          hearts(document.querySelector(`[data-action="toggle-done"][data-id="${CSS.escape(id)}"]`));
          toast(cheer());
        }
      }
      break;
    }
    case 'toggle-item': {
      const f = plan.findWorkout(id);
      const was = plan.isChecked(id, key);
      store.update((s) => {
        s.checks[id] = { ...(s.checks[id] || {}), [key]: !was };
      });
      // Marcou todos os exercícios? Marca o treino inteiro.
      if (!was && !plan.isDone(id) && plan.checkedCount(f.workout) >= plan.itemCount(f.workout)) {
        store.update((s) => (s.done[id] = new Date().toISOString()));
        render();
        hearts(null, 28);
        toast('Treino completo! ' + cheer());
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
    case 'delete-workout':
      if (await confirmSheet('Apagar esse treino?', 'Apagar')) {
        plan.deleteWorkout(Number(n), id);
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
      if (await confirmSheet(`Apagar a semana ${n} inteira?`, 'Apagar')) {
        plan.deleteWeek(Number(n));
        setTab('home');
      }
      break;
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
});

document.addEventListener('submit', (e) => {
  if (e.target.id !== 'edit-form') return;
  e.preventDefault();
  const form = e.target;
  const data = new FormData(form);
  const n = Number(form.dataset.n);
  const existing = form.dataset.new ? null : plan.findWorkout(form.dataset.id)?.workout;
  const body = String(data.get('body'));
  const unchangedRun = existing?.steps && body.trim() === workoutToText(existing).trim();
  const w = {
    ...(existing || {}),
    id: form.dataset.id,
    type: data.get('type'),
    title: String(data.get('title')).trim(),
    subtitle: String(data.get('subtitle')).trim(),
  };
  if (!unchangedRun) {
    delete w.steps;
    w.blocks = textToBlocks(body);
  }
  plan.saveWorkout(n, w);
  toast('Salvo 💾');
  history.back();
});

boot();
