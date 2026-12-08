// Estado do app: o que foi feito, edições e configurações.
// Local-first: tudo salva no celular na hora e sobe pra nuvem logo depois.
// Conflitos: vence o estado com updatedAt mais recente (é uma pessoa só usando).

import { FIREBASE, COLLECTION } from './config.js';
import { encryptText, decryptText, cloudIdFromKey } from './crypto.js';

const LS_STATE = 'treino.state';
const LS_DIRTY = 'treino.dirty';

export function emptyState() {
  return {
    v: 1,
    updatedAt: 0,
    startDate: null, // 'YYYY-MM-DD' (segunda-feira da semana 1)
    trackFrom: null, // semana em que ela começou a usar o app (não cobra pendências antes disso)
    done: {}, // workoutId -> ISO de quando foi feito
    checks: {}, // workoutId -> { itemKey: true }
    weeks: {}, // número da semana -> semana editada/criada (sobrepõe o plano)
  };
}

export class Store {
  constructor(key) {
    this.key = key;
    this.state = this.#loadLocal();
    this.listeners = new Set();
    this.status = cloudEnabled() ? 'idle' : 'local'; // idle | syncing | ok | offline | error | local
    this.pushTimer = null;
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  #emit(kind) {
    this.listeners.forEach((fn) => fn(kind));
  }

  #loadLocal() {
    try {
      const raw = localStorage.getItem(LS_STATE);
      if (raw) return { ...emptyState(), ...JSON.parse(raw) };
    } catch (_) {}
    return emptyState();
  }

  #saveLocal() {
    localStorage.setItem(LS_STATE, JSON.stringify(this.state));
  }

  /** Aplica uma mudança no estado, salva e agenda o envio pra nuvem. */
  update(mutator) {
    mutator(this.state);
    this.state.updatedAt = Date.now();
    this.#saveLocal();
    localStorage.setItem(LS_DIRTY, '1');
    this.#emit('local');
    this.schedulePush();
  }

  replaceAll(newState) {
    this.state = { ...emptyState(), ...newState };
    this.#saveLocal();
    this.#emit('remote');
  }

  schedulePush(delay = 800) {
    if (!cloudEnabled()) return;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => this.push(), delay);
  }

  #setStatus(s) {
    this.status = s;
    this.#emit('status');
  }

  async #docUrl() {
    if (!this.docId) this.docId = await cloudIdFromKey(this.key);
    const base = `https://firestore.googleapis.com/v1/projects/${FIREBASE.projectId}/databases/(default)/documents/${COLLECTION}/${this.docId}`;
    return FIREBASE.apiKey ? `${base}?key=${FIREBASE.apiKey}` : base;
  }

  async push() {
    if (!cloudEnabled()) return;
    if (!navigator.onLine) return this.#setStatus('offline');
    this.#setStatus('syncing');
    try {
      const data = await encryptText(this.key, JSON.stringify(this.state));
      const res = await fetch(await this.#docUrl(), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            data: { stringValue: data },
            updatedAt: { integerValue: String(this.state.updatedAt) },
          },
        }),
      });
      if (!res.ok) throw new Error('push ' + res.status);
      localStorage.removeItem(LS_DIRTY);
      this.#setStatus('ok');
    } catch (e) {
      console.warn(e);
      this.#setStatus(navigator.onLine ? 'error' : 'offline');
    }
  }

  /** Busca a versão da nuvem; fica com a mais nova. */
  async pull() {
    if (!cloudEnabled()) return;
    if (!navigator.onLine) return this.#setStatus('offline');
    this.#setStatus('syncing');
    try {
      const res = await fetch(await this.#docUrl(), { cache: 'no-store' });
      if (res.status === 404) {
        // Primeira vez: sobe o que tem no celular.
        return this.push();
      }
      if (!res.ok) throw new Error('pull ' + res.status);
      const doc = await res.json();
      const remoteAt = Number(doc.fields?.updatedAt?.integerValue || 0);
      const dirty = localStorage.getItem(LS_DIRTY) === '1';
      if (remoteAt > this.state.updatedAt) {
        const remote = JSON.parse(await decryptText(this.key, doc.fields.data.stringValue));
        this.replaceAll(remote);
        localStorage.removeItem(LS_DIRTY);
        this.#setStatus('ok');
      } else if (dirty || remoteAt < this.state.updatedAt) {
        await this.push();
      } else {
        this.#setStatus('ok');
      }
    } catch (e) {
      console.warn(e);
      this.#setStatus(navigator.onLine ? 'error' : 'offline');
    }
  }

  resetAll() {
    const { startDate, trackFrom } = this.state;
    this.update((s) => {
      Object.assign(s, emptyState(), { startDate, trackFrom });
    });
  }
}

export function cloudEnabled() {
  return Boolean(FIREBASE.projectId);
}
