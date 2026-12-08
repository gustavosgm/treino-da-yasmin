// Lê data/plan.enc e imprime o JSON do plano.
//   TREINO_KEY=... node tools/decrypt.mjs [data/plan.enc] > plan.json
import { readFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const file = process.argv[2] || 'data/plan.enc';
const key = process.env.TREINO_KEY;
if (!key) throw new Error('defina TREINO_KEY');
const bytes = Buffer.from(readFileSync(file, 'utf8').trim(), 'base64url');
const k = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['decrypt']);
const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, k, bytes.subarray(12));
process.stdout.write(JSON.stringify(JSON.parse(new TextDecoder().decode(pt)), null, 1) + '\n');
