// Estado do app: o que foi feito, edições e configurações.
// Local-first: tudo salva no celular na hora e sobe pra nuvem logo depois.
// Antes de subir, sempre olha a nuvem. Se outro aparelho gravou no meio do caminho e este
// também tem mudança não enviada, os dois são juntados (nenhum treino marcado se perde).

import { FIREBASE, COLLECTION } from './config.js';
import { encryptText, decryptText, cloudIdFromKey } from './crypto.js';

const LS_STATE = 'treino.state';
const LS_DIRTY = 'treino.dirty'; // tem mudança local que ainda não subiu
const LS_SYNCED = 'treino.synced'; // updatedAt da versão da nuvem em que o estado local se baseia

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

  /** Este aparelho já conversou com a nuvem alguma vez? */
  get everSynced() {
    return !cloudEnabled() || localStorage.getItem(LS_SYNCED) != null;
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
    // Sempre cresce, mesmo se o relógio deste aparelho estiver atrasado.
    this.state.updatedAt = Math.max(Date.now(), (this.state.updatedAt || 0) + 1);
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

  #adopt(remote, remoteAt) {
    this.replaceAll(remote);
    localStorage.setItem(LS_SYNCED, String(remoteAt));
  }

  schedulePush(delay = 800) {
    if (!cloudEnabled()) return;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => this.pull(), delay);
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

  async #push() {
    const at = this.state.updatedAt;
    const data = await encryptText(this.key, JSON.stringify(this.state));
    const res = await fetch(await this.#docUrl(), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          data: { stringValue: data },
          updatedAt: { integerValue: String(at) },
        },
      }),
    });
    if (!res.ok) throw new Error('push ' + res.status);
    localStorage.setItem(LS_SYNCED, String(at));
    // Se ela mexeu de novo enquanto subia, continua marcado como pendente.
    if (this.state.updatedAt === at) localStorage.removeItem(LS_DIRTY);
  }

  /**
   * Sincroniza: busca a nuvem e decide. Uma chamada por vez; se pedirem outra no meio,
   * roda de novo logo depois.
   */
  pull() {
    if (!cloudEnabled()) return Promise.resolve();
    if (this.inFlight) {
      this.again = true;
      return this.inFlight;
    }
    this.inFlight = this.#sync().finally(() => {
      this.inFlight = null;
      if (this.again) {
        this.again = false;
        this.pull();
      }
    });
    return this.inFlight;
  }

  async #sync() {
    if (!navigator.onLine) return this.#setStatus('offline');
    this.#setStatus('syncing');
    try {
      const res = await fetch(await this.#docUrl(), { cache: 'no-store' });
      if (res.status === 404) {
        // Primeira vez: sobe o que tem no celular.
        await this.#push();
        return this.#setStatus('ok');
      }
      if (!res.ok) throw new Error('pull ' + res.status);
      const doc = await res.json();
      const remoteAt = Number(doc.fields?.updatedAt?.integerValue || 0);
      const syncedRaw = localStorage.getItem(LS_SYNCED);
      const synced = syncedRaw == null ? null : Number(syncedRaw);
      // A nuvem mudou desde a última vez que este aparelho sincronizou?
      const remoteChanged = synced == null ? remoteAt !== this.state.updatedAt : remoteAt !== synced;
      // Decifra antes de decidir: daqui pra baixo não tem espera até gravar o estado,
      // então um toque dela no meio do caminho nunca é atropelado.
      const remote = remoteChanged || this.state.updatedAt < remoteAt ? { ...emptyState(), ...JSON.parse(await decryptText(this.key, doc.fields.data.stringValue)) } : null;
      const localAt = this.state.updatedAt;
      const dirty = localStorage.getItem(LS_DIRTY) === '1';

      if (!remoteChanged) {
        if (dirty || localAt > remoteAt) await this.#push();
        else if (localAt < remoteAt && remote) this.#adopt(remote, remoteAt); // o celular perdeu a cópia dele
        else localStorage.setItem(LS_SYNCED, String(remoteAt));
      } else if (!remote) {
        throw new Error('sync: estado mudou no meio'); // tenta de novo na próxima
      } else if (!dirty && !(synced == null && localAt > remoteAt)) {
        this.#adopt(remote, remoteAt);
      } else {
        // Os dois lados mudaram: junta e sobe o resultado.
        const preferLocal = localAt > remoteAt;
        const merged = mergeStates(remote, this.state, preferLocal);
        merged.updatedAt = Math.max(Date.now(), remoteAt + 1, localAt + 1);
        this.replaceAll(merged);
        localStorage.setItem(LS_DIRTY, '1');
        await this.#push();
      }
      this.#setStatus('ok');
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

/**
 * Junta dois estados que mudaram em paralelo. Treino feito em qualquer um dos lados
 * continua feito (fica a data mais antiga); exercício marcado em qualquer lado continua
 * marcado. Semana atual e semanas editadas vêm do lado preferido.
 */
export function mergeStates(remote, local, preferLocal) {
  const [base, top] = preferLocal ? [remote, local] : [local, remote];
  const done = { ...(remote.done || {}) };
  for (const [id, at] of Object.entries(local.done || {})) if (!done[id] || at < done[id]) done[id] = at;
  const checks = {};
  for (const side of [remote.checks || {}, local.checks || {}]) {
    for (const [id, marks] of Object.entries(side)) {
      checks[id] = checks[id] || {};
      for (const [k, v] of Object.entries(marks || {})) if (v) checks[id][k] = true;
    }
  }
  return {
    ...base,
    ...top,
    startDate: top.startDate || base.startDate,
    trackFrom: top.startDate ? top.trackFrom : base.trackFrom,
    done,
    checks,
    weeks: { ...(base.weeks || {}), ...(top.weeks || {}) },
  };
}

export function cloudEnabled() {
  return Boolean(FIREBASE.projectId);
}
