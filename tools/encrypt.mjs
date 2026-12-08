// Gera data/plan.enc a partir de um plan.json (que NÃO vai pro repositório).
//   node tools/encrypt.mjs caminho/plan.json            -> cria uma chave nova e imprime
//   TREINO_KEY=... node tools/encrypt.mjs plan.json     -> reaproveita a chave existente
// Para editar o conteúdo: decrypt (node tools/decrypt.mjs), mexe no JSON, encrypt de novo
// com a MESMA chave, senão o link atual para de funcionar.
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const [, , input, output = 'data/plan.enc'] = process.argv;
if (!input) throw new Error('uso: node tools/encrypt.mjs plan.json [saida]');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
let key = process.env.TREINO_KEY;
if (!key) {
  key = b64u(crypto.getRandomValues(new Uint8Array(32)));
  console.log('Nova chave (guarde!):', key);
}
const json = JSON.stringify(JSON.parse(readFileSync(input, 'utf8')));
const k = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['encrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(json)));
writeFileSync(output, b64u(Buffer.concat([iv, ct])));
console.log('OK ->', output);
