import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const MAGIC = 'BTP1';

export function looksLikePackKey(secret) {
  return typeof secret === 'string' && /^[A-Za-z0-9_-]{32}$/.test(secret);
}

function deriveKey(secret, salt) {
  return scryptSync(secret, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function sealBoardPack(payload, secret) {
  if (!looksLikePackKey(secret)) throw new Error('Ключ пакета досок: 32 символа A-Za-z0-9_-');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret, salt), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from(MAGIC), salt, iv, cipher.getAuthTag(), data]);
}

export function openBoardPack(blob, secret) {
  if (!looksLikePackKey(secret)) return null;
  if (!Buffer.isBuffer(blob) || blob.length < 4 + 16 + 12 + 16) return null;
  if (blob.subarray(0, 4).toString() !== MAGIC) return null;
  const salt = blob.subarray(4, 20);
  const iv = blob.subarray(20, 32);
  const tag = blob.subarray(32, 48);
  const data = blob.subarray(48);
  try {
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret, salt), iv);
    decipher.setAuthTag(tag);
    const text = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.boards) || !parsed.boards.length) return null;
    return parsed;
  } catch {
    return null;
  }
}
