// Pequenos ajudantes de interface: escape de HTML, datas em pt-BR,
// anel de progresso, toasts, chuva de corações, comemoração e modal de vídeo.

import { icon } from './icons.js';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const fmtDay = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtShort = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });
const fmtLong = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtMonth = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

export const dayLabel = (d) => fmtDay.format(d).replace(/\./g, '');
export const shortDate = (d) => fmtShort.format(d);
export const longDate = (d) => fmtLong.format(d);
export const monthLabel = (d) => fmtMonth.format(d);

export function ring(done, total, size = 46) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  const pct = total ? done / total : 0;
  const full = total > 0 && done >= total;
  return `
  <svg class="ring ${full ? 'ring-full' : ''}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-bg"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-fg"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}"
      transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="50%" dy=".35em" text-anchor="middle">${full ? '♥' : `${done}/${total}`}</text>
  </svg>`;
}

export function bar(done, total) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>`;
}

let toastTimer;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

const CHEERS = [
  'Arrasou! 💖',
  'Mais um pra conta! ✨',
  'Que orgulho! 🥰',
  'Mandou bem demais! 💪',
  'Tá voando! 🦋',
  'Diva do treino! 👑',
  'Brilhou hoje! 🌟',
];
export const cheer = () => CHEERS[Math.floor(Math.random() * CHEERS.length)];

/** Chuva de corações saindo de um ponto (ou do centro da tela). */
export function hearts(from, amount = 14) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rect = from?.getBoundingClientRect?.();
  const x0 = rect ? rect.left + rect.width / 2 : innerWidth / 2;
  const y0 = rect ? rect.top + rect.height / 2 : innerHeight / 2;
  const glyphs = ['💖', '💗', '💕', '💜', '✨', '🩷'];
  for (let i = 0; i < amount; i++) {
    const h = document.createElement('span');
    h.className = 'fly-heart';
    h.textContent = glyphs[i % glyphs.length];
    const angle = Math.random() * Math.PI - Math.PI; // pra cima
    const dist = 60 + Math.random() * 120;
    h.style.left = x0 + 'px';
    h.style.top = y0 + 'px';
    h.style.setProperty('--dx', Math.cos(angle) * dist + 'px');
    h.style.setProperty('--dy', Math.sin(angle) * dist - 40 + 'px');
    h.style.setProperty('--rot', (Math.random() * 60 - 30).toFixed(0) + 'deg');
    h.style.fontSize = 14 + Math.random() * 16 + 'px';
    document.body.appendChild(h);
    setTimeout(() => h.remove(), 1300);
  }
}

/** Só deixa passar links http(s) (o campo de vídeo é editável). */
export function safeUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Abre o vídeo do YouTube num modal, com link de fallback. */
export function openVideo(rawUrl, title = 'Vídeo explicativo') {
  const url = safeUrl(rawUrl);
  if (!url) return toast('Esse link de vídeo não parece válido 🤔');
  const id = youtubeId(url);
  const modal = settleSheet();
  modal.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-head">
        <strong>${esc(title)}</strong>
        <button class="icon-btn" data-action="close-modal" aria-label="Fechar">${icon.close(22)}</button>
      </div>
      ${
        id
          ? `<div class="video-wrap"><iframe src="https://www.youtube-nocookie.com/embed/${esc(id)}?rel=0&playsinline=1" title="${esc(title)}"
              referrerpolicy="strict-origin-when-cross-origin"
              allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`
          : ''
      }
      <a class="btn btn-soft" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Abrir no YouTube ↗</a>
    </div>`;
  modal.hidden = false;
}

let pendingSheet = null; // pergunta aberta esperando resposta

/** Antes de abrir outra folha: encerra a pergunta que estava aberta (como "cancelar"). */
function settleSheet() {
  const modal = document.getElementById('modal');
  modal.onclick = null;
  const pending = pendingSheet;
  pendingSheet = null;
  pending?.(null);
  return modal;
}

export function closeModal() {
  const modal = document.getElementById('modal');
  modal.hidden = true;
  modal.innerHTML = '';
  modal.onclick = null;
  // Fechou por fora (botão voltar do celular): a pergunta conta como "cancelar".
  const pending = pendingSheet;
  pendingSheet = null;
  pending?.(null);
}

export function confirmSheet(message, okLabel = 'Confirmar') {
  return new Promise((resolve) => {
    const modal = settleSheet();
    modal.innerHTML = `
      <div class="sheet" role="alertdialog" aria-modal="true">
        <p class="confirm-msg">${esc(message)}</p>
        <div class="row-btns">
          <button class="btn btn-soft" data-confirm="0">Cancelar</button>
          <button class="btn btn-main" data-confirm="1">${esc(okLabel)}</button>
        </div>
      </div>`;
    modal.hidden = false;
    pendingSheet = () => resolve(false);
    modal.onclick = (e) => {
      const b = e.target.closest('[data-confirm]');
      if (!b && e.target !== modal) return;
      pendingSheet = null;
      closeModal();
      resolve(b?.dataset.confirm === '1');
    };
  });
}

/** Comemoração: folha com emoji grande, título e um botão pra fechar. */
export function celebrate({ emoji = '🏆', title, text = '', button = 'Eba! 💖' }) {
  const modal = settleSheet();
  modal.innerHTML = `
    <div class="sheet sheet-party" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="party-emoji">${esc(emoji)}</div>
      <h2>${esc(title)}</h2>
      ${text ? `<p>${esc(text)}</p>` : ''}
      <button class="btn btn-main btn-block" data-action="close-modal">${esc(button)}</button>
    </div>`;
  modal.hidden = false;
  hearts(null, 40);
}

/** Folha com várias opções; devolve a chave escolhida ou null (cancelar/fora). */
export function chooseSheet(title, options) {
  return new Promise((resolve) => {
    const modal = settleSheet();
    modal.innerHTML = `
      <div class="sheet" role="dialog" aria-modal="true">
        <p class="confirm-msg">${esc(title)}</p>
        ${options.map(([k, label]) => `<button class="btn btn-soft btn-block" data-choose="${esc(k)}">${esc(label)}</button>`).join('')}
        <button class="btn btn-block" data-choose="">Cancelar</button>
      </div>`;
    modal.hidden = false;
    pendingSheet = () => resolve(null);
    modal.onclick = (e) => {
      const b = e.target.closest('[data-choose]');
      if (!b && e.target !== modal) return;
      pendingSheet = null;
      closeModal();
      resolve(b?.dataset.choose || null);
    };
  });
}

function youtubeId(url) {
  const m = String(url).match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{6,})/);
  return m ? m[1] : null;
}
