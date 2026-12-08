// Criptografia do conteúdo do plano e do progresso.
// O plano fica em data/plan.enc (AES-GCM). A chave nunca vai pro repositório:
// ela viaja só no link secreto (#k=...) e fica guardada no aparelho.

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64uEncode(bytes) {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64uDecode(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

const keyCache = new Map();
async function importKey(keyStr) {
  if (!keyCache.has(keyStr)) {
    keyCache.set(keyStr, crypto.subtle.importKey('raw', b64uDecode(keyStr), 'AES-GCM', false, ['encrypt', 'decrypt']));
  }
  return keyCache.get(keyStr);
}

/** Criptografa um texto. Saída: base64url(iv[12] + ciphertext). */
export async function encryptText(keyStr, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(keyStr), enc.encode(text)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64uEncode(out);
}

export async function decryptText(keyStr, payload) {
  const bytes = b64uDecode(payload.trim());
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await importKey(keyStr), bytes.slice(12));
  return dec.decode(pt);
}

/** Id do documento na nuvem, derivado da chave (não dá pra voltar do id pra chave). */
export async function cloudIdFromKey(keyStr) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('treino-progresso:' + keyStr)));
  return Array.from(hash.slice(0, 20), (b) => b.toString(16).padStart(2, '0')).join('');
}
