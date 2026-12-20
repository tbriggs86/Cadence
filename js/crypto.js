// Cadence — client-side encryption.
// Every account has a random 256-bit data key (DEK, AES-GCM). The DEK is stored only in
// wrapped form: once under a key derived from the passphrase and once under a key derived
// from the recovery key. Records are encrypted with the DEK; the record's storage key is
// bound in as additional authenticated data so a record cannot be moved between slots
// or accounts without failing to decrypt.

const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ITERATIONS = 600000;

export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export function b64(buf) {
  const a = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unb64(s) {
  const bin = atob(s);
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}

export function uid() {
  const a = randomBytes(12);
  return Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
}

async function deriveKek(secret, salt, iterations = PBKDF2_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

async function wrap(dek, secret, iterations) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = await deriveKek(secret, salt, iterations);
  const wrapped = await crypto.subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv });
  return { salt: b64(salt), iv: b64(iv), key: b64(wrapped), iterations: iterations || PBKDF2_ITERATIONS };
}

async function unwrap(box, secret, extractable) {
  const kek = await deriveKek(secret, unb64(box.salt), box.iterations);
  // Throws (OperationError) when the secret is wrong: AES-GCM authentication fails.
  return crypto.subtle.unwrapKey('raw', unb64(box.key), kek, { name: 'AES-GCM', iv: unb64(box.iv) },
    { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
}

// Recovery keys: 24 characters from an unambiguous alphabet (~119 bits), shown in groups of 4.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newRecoveryKey() {
  const out = [];
  while (out.length < 24) {
    for (const x of randomBytes(32)) {
      if (x < 256 - (256 % ALPHABET.length) && out.length < 24) out.push(ALPHABET[x % ALPHABET.length]);
    }
  }
  return out.join('').replace(/(.{4})(?=.)/g, '$1-');
}
export const normalizeRecoveryKey = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Create key material for a new account. Returns the usable DEK plus what must be stored. */
export async function createKeys(passphrase, iterations) {
  const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const recoveryKey = newRecoveryKey();
  const byPass = await wrap(dek, passphrase, iterations);
  const byRecovery = await wrap(dek, normalizeRecoveryKey(recoveryKey), iterations);
  const raw = await crypto.subtle.exportKey('raw', dek);
  const usable = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return { dek: usable, recoveryKey, byPass, byRecovery };
}

export const unlockWithPassphrase = (byPass, passphrase) => unwrap(byPass, passphrase, false);
export const unlockWithRecovery = (byRecovery, recoveryKey) => unwrap(byRecovery, normalizeRecoveryKey(recoveryKey), false);

/** Re-wrap the DEK under a new passphrase (and optionally a new recovery key). */
export async function rewrap({ box, secret, isRecovery, newPassphrase, rotateRecovery, iterations }) {
  const dek = await unwrap(box, isRecovery ? normalizeRecoveryKey(secret) : secret, true);
  const out = {};
  if (newPassphrase) out.byPass = await wrap(dek, newPassphrase, iterations);
  if (rotateRecovery) {
    out.recoveryKey = newRecoveryKey();
    out.byRecovery = await wrap(dek, normalizeRecoveryKey(out.recoveryKey), iterations);
  }
  return out;
}

export async function encryptJSON(dek, value, aad) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, dek, enc.encode(JSON.stringify(value)));
  return { iv, ct: new Uint8Array(ct) };
}
export async function decryptJSON(dek, box, aad) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv, additionalData: enc.encode(aad) }, dek, box.ct);
  return JSON.parse(dec.decode(pt));
}
export async function encryptBytes(dek, bytes, aad) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, dek, bytes);
  return { iv, ct: new Uint8Array(ct) };
}
export async function decryptBytes(dek, box, aad) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv, additionalData: enc.encode(aad) }, dek, box.ct);
}

/** Passphrase-encrypted backup file (independent of the account's keys). */
export async function sealBackup(passphrase, value, iterations) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const box = await wrap(key, passphrase, iterations);
  const { iv, ct } = await encryptJSON(key, value, 'cadence-backup');
  return { format: 'cadence-backup', version: 1, box, iv: b64(iv), data: b64(ct) };
}
export async function openBackup(passphrase, file) {
  if (!file || file.format !== 'cadence-backup') throw new Error('This is not a Cadence backup file.');
  const key = await unwrap(file.box, passphrase, false);
  return decryptJSON(key, { iv: unb64(file.iv), ct: unb64(file.data) }, 'cadence-backup');
}
