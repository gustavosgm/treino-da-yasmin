// Editor visual de treino: blocos e exercícios (musculação/outros) ou etapas (corrida).
// O rascunho fica em memória e é atualizado a cada tecla; a tela só é redesenhada
// quando a estrutura muda (adicionar, apagar, mover), então o teclado não fecha à toa.

import { esc, safeUrl } from './ui.js';
import { icon } from './icons.js';
import { newId } from './plan.js';
import { seconds } from './timer.js';

export const REST_OPTIONS = ['30 seg', '45 seg', '1 min', '90 seg', '2 min', '3 min'];
const ZONES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'];
const DAYS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
const UNITS = ['min', 'seg', 'km'];
const TYPES = [
  ['academia', 'Musculação', '🏋️‍♀️'],
  ['corrida', 'Corrida', '🏃‍♀️'],
  ['outro', 'Outro', '✨'],
];

let draft = null;

// ---------------------------------------------------------------- rascunho

function splitDur(str) {
  const m = String(str || '').toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(km|min|seg|s)?/);
  if (!m) return { n: '', unit: 'min' };
  return { n: m[1].replace('.', ','), unit: m[2] === 's' ? 'seg' : m[2] || 'min' };
}

const blankItem = () => ({ name: '', detail: '', video: '', showVideo: false, k: null });
const blankBlock = (n) => ({ name: `Bloco ${n}`, rest: '', video: '', showVideo: false, note: '', hiit: null, items: [blankItem()] });
const blankStep = (label = 'Corrida', n = '20', zone = 'Z3') => ({ reps: 1, n, unit: 'min', zone, label, pair: null });
const defaultSteps = () => [blankStep('Aquecimento', '5', 'Z1'), blankStep('Corrida', '20', 'Z3'), blankStep('Desaquecimento', '5', 'Z1')];

function toDraft(key, w) {
  const isNew = !w;
  w = w || { id: newId(), type: 'academia', title: '', subtitle: '' };
  const d = {
    key,
    isNew,
    id: w.id,
    type: w.type || 'academia',
    title: w.title || '',
    subtitle: w.subtitle || '',
    day: w.day || '',
    video: w.video || '',
    mode: w.steps ? 'steps' : 'blocks',
    steps: (w.steps || []).map((s) => ({
      reps: Math.max(1, Number(s.reps) || 1),
      ...splitDur(s.dur),
      zone: s.zone || 'Z3',
      label: s.label || '',
      pair: s.pair ? { ...splitDur(s.pair.dur), zone: s.pair.zone || 'Z1', label: s.pair.label || '' } : null,
    })),
    blocks: (w.blocks || []).map((b, bi) => ({
      name: b.name || '',
      rest: b.rest || '',
      video: b.video || '',
      showVideo: Boolean(b.video),
      note: b.note || '',
      hiit: b.hiit || null,
      items: (b.items || []).map((it, ii) => ({ name: it.name || '', detail: it.detail || '', video: it.video || '', showVideo: Boolean(it.video), k: `${bi}-${ii}` })),
    })),
  };
  if (isNew) d.blocks = [blankBlock(1)];
  return d;
}

/** Abre (ou reaproveita) o rascunho da tela de edição. */
export function openDraft(key, workout) {
  if (!draft || draft.key !== key) draft = toDraft(key, workout);
  return draft;
}

export function clearDraft() {
  draft = null;
}

/** Tem mudança no rascunho que ainda não foi salva? */
export function draftDirty() {
  return Boolean(draft?.dirty);
}

/**
 * Enter num campo do editor: em vez de salvar o treino sem querer, pula pro próximo campo
 * (ou fecha o teclado, se era o último).
 */
export function editorEnter(target) {
  const form = target.closest('#edit-form');
  if (!form || target.tagName !== 'INPUT') return false;
  const fields = [...form.querySelectorAll('input')];
  const next = fields[fields.indexOf(target) + 1];
  if (next) next.focus();
  else target.blur();
  return true;
}

function setPath(path, value) {
  const parts = path.split('.');
  let o = draft;
  for (const p of parts.slice(0, -1)) o = o?.[p];
  if (o) o[parts.at(-1)] = value;
}

// ---------------------------------------------------------------- tela

const miniBtn = (ed, attrs, ic, label, extra = '') =>
  `<button type="button" class="mini-btn ${extra}" data-ed="${ed}" ${attrs} aria-label="${label}">${ic}</button>`;

const moveBtns = (kind, attrs, i, len) => `
  ${miniBtn(`up-${kind}`, attrs, icon.up(18), 'Mover pra cima', i === 0 ? 'is-off' : '')}
  ${miniBtn(`down-${kind}`, attrs, icon.down(18), 'Mover pra baixo', i === len - 1 ? 'is-off' : '')}
  ${miniBtn(`del-${kind}`, attrs, icon.trash(18), 'Apagar', 'danger')}`;

const options = (list, cur) => list.map((v) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');

function itemRow(it, bi, ii, len) {
  const at = `data-b="${bi}" data-i="${ii}"`;
  return `
    <li class="ed-item">
      <input class="ed-item-name" data-f="blocks.${bi}.items.${ii}.name" value="${esc(it.name)}" placeholder="Exercício" aria-label="Nome do exercício" autocomplete="off" enterkeyhint="next">
      <div class="ed-item-row">
        <input class="ed-item-detail" data-f="blocks.${bi}.items.${ii}.detail" value="${esc(it.detail)}" placeholder="3 x 12" aria-label="Séries e repetições" autocomplete="off">
        ${miniBtn('video-item', at, icon.video(18), 'Link do vídeo', it.showVideo ? 'is-on' : '')}
        ${moveBtns('item', at, ii, len)}
      </div>
      ${it.showVideo ? `<input class="ed-url" type="url" inputmode="url" data-f="blocks.${bi}.items.${ii}.video" value="${esc(it.video)}" placeholder="Link do vídeo (YouTube)" aria-label="Link do vídeo" autocomplete="off">` : ''}
    </li>`;
}

function blockCard(b, bi, len) {
  const at = `data-b="${bi}"`;
  const rests = REST_OPTIONS.includes(b.rest) || !b.rest ? REST_OPTIONS : [b.rest, ...REST_OPTIONS];
  return `
    <section class="ed-block card">
      <input class="ed-name" data-f="blocks.${bi}.name" value="${esc(b.name)}" placeholder="Nome do bloco" aria-label="Nome do bloco" autocomplete="off">
      <div class="ed-meta">
        <label class="ed-rest">${icon.clock(18)}
          <select data-f="blocks.${bi}.rest" aria-label="Descanso entre as séries">
            <option value="">sem descanso</option>${options(rests, b.rest)}
          </select>
        </label>
        <span class="ed-tools">
          ${miniBtn('video-block', at, icon.video(18), 'Link do vídeo do bloco', b.showVideo ? 'is-on' : '')}
          ${moveBtns('block', at, bi, len)}
        </span>
      </div>
      ${b.showVideo ? `<input class="ed-url" type="url" inputmode="url" data-f="blocks.${bi}.video" value="${esc(b.video)}" placeholder="Link do vídeo do bloco (YouTube)" aria-label="Link do vídeo do bloco" autocomplete="off">` : ''}
      <ul class="ed-items">${b.items.map((it, ii) => itemRow(it, bi, ii, b.items.length)).join('')}</ul>
      <button type="button" class="ed-add" data-ed="add-item" ${at}>${icon.plus(18)} exercício</button>
    </section>`;
}

function durFields(path, s, label) {
  return `
    <input class="ed-num" inputmode="decimal" data-f="${path}.n" value="${esc(s.n)}" aria-label="${label}" autocomplete="off">
    <select class="ed-unit" data-f="${path}.unit" aria-label="Unidade">${options(UNITS, s.unit)}</select>
    <select class="ed-zone" data-f="${path}.zone" aria-label="Zona de esforço">${options(ZONES, s.zone)}</select>`;
}

function stepCard(s, si, len) {
  const at = `data-s="${si}"`;
  return `
    <section class="ed-block card">
      <div class="ed-head">
        <input class="ed-name" data-f="steps.${si}.label" value="${esc(s.label)}" placeholder="Ex.: Corrida" aria-label="Nome da etapa" autocomplete="off">
        ${moveBtns('step', at, si, len)}
      </div>
      <div class="ed-step-row">
        <div class="stepper" role="group" aria-label="Repetições">
          <button type="button" data-ed="reps-minus" ${at} aria-label="Menos uma repetição">−</button>
          <output>${s.reps}x</output>
          <button type="button" data-ed="reps-plus" ${at} aria-label="Mais uma repetição">+</button>
        </div>
        ${durFields(`steps.${si}`, s, 'Duração')}
      </div>
      ${
        s.pair
          ? `<div class="ed-pair">
              <div class="ed-head">
                <span class="ed-pair-tag">alternando com</span>
                <input class="ed-name" data-f="steps.${si}.pair.label" value="${esc(s.pair.label)}" placeholder="Caminhada" aria-label="Nome do intervalo" autocomplete="off">
                ${miniBtn('pair', at, icon.close(18), 'Tirar o intervalo', 'danger')}
              </div>
              <div class="ed-step-row">${durFields(`steps.${si}.pair`, s.pair, 'Duração do intervalo')}</div>
            </div>`
          : `<button type="button" class="ed-add" data-ed="pair" ${at}>${icon.plus(18)} alternar com caminhada</button>`
      }
    </section>`;
}

/** HTML da tela de edição a partir do rascunho aberto. */
export function editorHtml(weekN) {
  const d = draft;
  const steps = d.mode === 'steps';
  return `
    <form id="edit-form" class="editor" data-n="${weekN}" novalidate>
      <div class="card ed-top">
        <div class="seg" role="radiogroup" aria-label="Tipo de treino">
          ${TYPES.map(([v, l, e]) => `<button type="button" role="radio" aria-checked="${d.type === v}" class="${d.type === v ? 'on' : ''}" data-ed="type" data-v="${v}"><span>${e}</span>${l}</button>`).join('')}
        </div>
        <label class="field"><span>Nome</span><input data-f="title" name="title" value="${esc(d.title)}" placeholder="${steps ? 'Ex.: Corrida leve' : 'Ex.: Treino A'}" autocomplete="off" required></label>
        <label class="field"><span>Descrição <small>(opcional)</small></span><input data-f="subtitle" name="subtitle" value="${esc(d.subtitle)}" placeholder="${steps ? 'Ex.: Ritmo confortável' : 'Ex.: Membros inferiores'}" autocomplete="off"></label>
        ${
          steps
            ? `<label class="field"><span>Dia sugerido <small>(opcional)</small></span>
                <select data-f="day"><option value="">Qualquer dia</option>${options(DAYS, d.day)}</select></label>
               <label class="field"><span>Vídeo <small>(opcional)</small></span><input class="ed-url" type="url" inputmode="url" data-f="video" value="${esc(d.video)}" placeholder="Link do YouTube" autocomplete="off"></label>`
            : ''
        }
      </div>

      <h3 class="section-title">${steps ? 'Etapas' : 'Blocos e exercícios'}</h3>
      ${
        steps
          ? d.steps.map((s, si) => stepCard(s, si, d.steps.length)).join('') +
            `<button type="button" class="btn btn-dashed" data-ed="add-step">＋ Adicionar etapa</button>`
          : d.blocks.map((b, bi) => blockCard(b, bi, d.blocks.length)).join('') +
            `<button type="button" class="btn btn-dashed" data-ed="add-block">＋ Adicionar bloco</button>`
      }

      <div class="sticky-cta ed-actions">
        ${d.isNew ? '' : `<button type="button" class="btn btn-danger" data-action="delete-workout" data-id="${esc(d.id)}" data-n="${weekN}" aria-label="Apagar treino">${icon.trash(20)}</button>`}
        <button class="btn btn-main btn-grow">Salvar treino 💖</button>
      </div>
    </form>`;
}

// ---------------------------------------------------------------- eventos

/** Digitação: atualiza o rascunho, sem redesenhar. */
export function editorInput(target) {
  if (!draft || !target.dataset?.f) return;
  setPath(target.dataset.f, target.value);
  draft.dirty = true;
}

function move(list, i, delta) {
  const j = i + delta;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
}

/**
 * Toque num botão do editor. Devolve o seletor do campo que deve ganhar o foco
 * depois de redesenhar (ou '' se só precisa redesenhar), ou null se não era com ele.
 */
export function editorClick(el) {
  if (!draft) return null;
  const d = draft;
  const b = Number(el.dataset.b);
  const i = Number(el.dataset.i);
  const s = Number(el.dataset.s);
  const focus = applyClick(d, el, b, i, s);
  // Abrir/fechar o campo de vídeo não é mudança no treino.
  if (focus !== null && !/^video-/.test(el.dataset.ed)) d.dirty = true;
  return focus;
}

function applyClick(d, el, b, i, s) {
  switch (el.dataset.ed) {
    case 'type': {
      d.type = el.dataset.v;
      const empty = !d.blocks.some((x) => x.items.some((it) => it.name.trim()));
      if (d.type === 'corrida' && d.mode === 'blocks' && empty) {
        d.mode = 'steps';
        if (!d.steps.length) d.steps = defaultSteps();
      } else if (d.type !== 'corrida' && d.mode === 'steps') {
        d.mode = 'blocks';
        if (!d.blocks.length) d.blocks = [blankBlock(1)];
      }
      return '';
    }
    case 'add-block':
      d.blocks.push(blankBlock(d.blocks.length + 1));
      return `[data-f="blocks.${d.blocks.length - 1}.items.0.name"]`;
    case 'del-block':
      d.blocks.splice(b, 1);
      return '';
    case 'up-block':
      move(d.blocks, b, -1);
      return '';
    case 'down-block':
      move(d.blocks, b, 1);
      return '';
    case 'video-block':
      d.blocks[b].showVideo = !d.blocks[b].showVideo;
      return d.blocks[b].showVideo ? `[data-f="blocks.${b}.video"]` : '';
    case 'add-item':
      d.blocks[b].items.push(blankItem());
      return `[data-f="blocks.${b}.items.${d.blocks[b].items.length - 1}.name"]`;
    case 'del-item':
      d.blocks[b].items.splice(i, 1);
      return '';
    case 'up-item':
      move(d.blocks[b].items, i, -1);
      return '';
    case 'down-item':
      move(d.blocks[b].items, i, 1);
      return '';
    case 'video-item': {
      const it = d.blocks[b].items[i];
      it.showVideo = !it.showVideo;
      return it.showVideo ? `[data-f="blocks.${b}.items.${i}.video"]` : '';
    }
    case 'add-step':
      d.steps.push(blankStep());
      return `[data-f="steps.${d.steps.length - 1}.label"]`;
    case 'del-step':
      d.steps.splice(s, 1);
      return '';
    case 'up-step':
      move(d.steps, s, -1);
      return '';
    case 'down-step':
      move(d.steps, s, 1);
      return '';
    case 'pair':
      d.steps[s].pair = d.steps[s].pair ? null : { n: '1', unit: 'min', zone: 'Z1', label: 'Caminhada/trote' };
      return '';
    case 'reps-minus':
      d.steps[s].reps = Math.max(1, d.steps[s].reps - 1);
      return '';
    case 'reps-plus':
      d.steps[s].reps = Math.min(99, d.steps[s].reps + 1);
      return '';
    default:
      return null;
  }
}

// ---------------------------------------------------------------- salvar

const num = (v) => Number(String(v).replace(',', '.'));
const durText = (s) => `${String(s.n).trim().replace('.', ',')} ${s.unit}`;

/**
 * Rascunho -> treino pronto pra salvar.
 * Devolve { workout, checks } ou { error, focus } quando falta alguma coisa.
 * `checks(old)` reposiciona os exercícios já marcados (a marcação é por posição).
 */
export function draftToWorkout(existing) {
  const d = draft;
  const title = d.title.trim();
  if (!title) return { error: 'Dá um nome pro treino 💭', focus: '[data-f="title"]' };

  const w = { ...(existing || {}), id: d.id, type: d.type, title, subtitle: d.subtitle.trim() };

  if (d.mode === 'steps') {
    const steps = d.steps
      .filter((s) => num(s.n) > 0)
      .map((s) => ({
        reps: s.reps,
        zone: s.zone,
        dur: durText(s),
        label: s.label.trim() || 'Corrida',
        ...(s.pair && num(s.pair.n) > 0 ? { pair: { zone: s.pair.zone, dur: durText(s.pair), label: s.pair.label.trim() || 'Caminhada' } } : {}),
      }));
    if (!steps.length) return { error: 'Coloca pelo menos uma etapa com duração ⏱', focus: '[data-f="steps.0.n"]' };
    w.steps = steps;
    delete w.blocks;
    if (d.day) w.day = d.day;
    else delete w.day;
    const video = safeUrl(d.video.trim());
    if (video) w.video = video;
    else delete w.video;
    return { workout: w, checks: () => ({}) };
  }

  const map = []; // nova posição -> chave antiga
  const blocks = [];
  for (const b of d.blocks) {
    const items = b.items.filter((it) => it.name.trim());
    if (!items.length) continue;
    const bi = blocks.length;
    const video = safeUrl(b.video.trim());
    const hiit = b.hiit ? { ...b.hiit, rest: seconds(b.rest, 'seg') ?? b.hiit.rest } : null;
    blocks.push({
      name: b.name.trim() || `Bloco ${bi + 1}`,
      ...(b.note ? { note: b.note } : {}),
      rest: b.rest,
      ...(hiit ? { hiit } : {}),
      ...(video ? { video } : {}),
      items: items.map((it, ii) => {
        if (it.k) map.push([`${bi}-${ii}`, it.k]);
        const v = safeUrl(it.video.trim());
        return { name: it.name.trim(), detail: it.detail.trim(), ...(v ? { video: v } : {}) };
      }),
    });
  }
  w.blocks = blocks;
  delete w.steps;
  delete w.day;
  delete w.intensity;
  delete w.warmupVideo;
  if (existing?.steps) delete w.video;
  return {
    workout: w,
    checks: (old = {}) => Object.fromEntries(map.filter(([, k]) => old[k]).map(([nk]) => [nk, true])),
  };
}
