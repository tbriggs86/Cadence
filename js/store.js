// Cadence — encrypted on-device storage (IndexedDB).
// accounts : plaintext account headers (name + wrapped keys; no personal content)
// records  : every piece of user content, AES-GCM encrypted per account
// device   : device-level settings (theme, chosen model, remembered session key)
import * as C from './crypto.js';

const DB_NAME = 'cadence';
const DB_VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('accounts')) db.createObjectStore('accounts', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('records')) {
        const s = db.createObjectStore('records', { keyPath: 'k' });
        s.createIndex('a', 'a');
      }
      if (!db.objectStoreNames.contains('device')) db.createObjectStore('device');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
const done = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function tx(store, mode, fn) {
  const db = await open();
  const t = db.transaction(store, mode);
  const out = await fn(t.objectStore(store));
  await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  return out;
}

// ---------- device-level settings (not secret) ----------
export const device = {
  async get(key, fallback) { const v = await tx('device', 'readonly', (s) => done(s.get(key))); return v === undefined ? fallback : v; },
  set(key, value) { return tx('device', 'readwrite', (s) => done(s.put(value, key))); },
  del(key) { return tx('device', 'readwrite', (s) => done(s.delete(key))); },
};

// ---------- session ----------
let session = null; // { account, dek, cache: Map<kind, Map<id, obj>> }
const listeners = new Set();
export const onChange = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };
const emit = (kind, id) => listeners.forEach((cb) => { try { cb(kind, id); } catch (e) { console.error(e); } });

export const settings = { iterations: C.PBKDF2_ITERATIONS };
export const isUnlocked = () => !!session;
export const currentAccount = () => session && { id: session.account.id, name: session.account.name, createdAt: session.account.createdAt };

export async function listAccounts() {
  const all = await tx('accounts', 'readonly', (s) => done(s.getAll()));
  return all.map((a) => ({ id: a.id, name: a.name, createdAt: a.createdAt })).sort((a, b) => a.createdAt - b.createdAt);
}
const getAccount = (id) => tx('accounts', 'readonly', (s) => done(s.get(id)));

const rk = (accountId, kind, id) => `${accountId}:${kind}:${id}`;

async function loadSession(account, dek) {
  const rows = await tx('records', 'readonly', (s) => done(s.index('a').getAll(account.id)));
  const cache = new Map();
  for (const row of rows) {
    if (row.blob) continue; // binary records (screenshots) are decrypted on demand
    const obj = await C.decryptJSON(dek, row, row.k); // throws if the key is wrong or data was tampered with
    if (!cache.has(row.kind)) cache.set(row.kind, new Map());
    cache.get(row.kind).set(obj.id, obj);
  }
  session = { account, dek, cache };
  await device.set('lastAccount', account.id);
  emit('session');
}

export async function createAccount(name, passphrase) {
  name = (name || '').trim();
  if (!name) throw new Error('Please enter a name for this account.');
  if ((passphrase || '').length < 8) throw new Error('Use a passphrase of at least 8 characters.');
  const keys = await C.createKeys(passphrase, settings.iterations);
  const account = { id: C.uid(), name, createdAt: Date.now(), byPass: keys.byPass, byRecovery: keys.byRecovery };
  await tx('accounts', 'readwrite', (s) => done(s.add(account)));
  await loadSession(account, keys.dek);
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* best effort */ }
  return { account: currentAccount(), recoveryKey: keys.recoveryKey };
}

export async function unlock(accountId, passphrase) {
  const account = await getAccount(accountId);
  if (!account) throw new Error('Account not found on this device.');
  let dek;
  try { dek = await C.unlockWithPassphrase(account.byPass, passphrase); } catch { throw new Error('That passphrase is not correct.'); }
  await loadSession(account, dek);
}

export async function unlockWithRecovery(accountId, recoveryKey, newPassphrase) {
  const account = await getAccount(accountId);
  if (!account) throw new Error('Account not found on this device.');
  if ((newPassphrase || '').length < 8) throw new Error('Use a new passphrase of at least 8 characters.');
  let out;
  try {
    out = await C.rewrap({ box: account.byRecovery, secret: recoveryKey, isRecovery: true, newPassphrase, rotateRecovery: true, iterations: settings.iterations });
  } catch { throw new Error('That recovery key is not correct.'); }
  account.byPass = out.byPass; account.byRecovery = out.byRecovery;
  await tx('accounts', 'readwrite', (s) => done(s.put(account)));
  await device.del('remember:' + accountId);
  await unlock(accountId, newPassphrase);
  return { recoveryKey: out.recoveryKey };
}

export async function changePassphrase(current, next) {
  if (!session) throw new Error('Locked.');
  if ((next || '').length < 8) throw new Error('Use a passphrase of at least 8 characters.');
  const account = await getAccount(session.account.id);
  let out;
  try { out = await C.rewrap({ box: account.byPass, secret: current, newPassphrase: next, iterations: settings.iterations }); } catch { throw new Error('Your current passphrase is not correct.'); }
  account.byPass = out.byPass;
  await tx('accounts', 'readwrite', (s) => done(s.put(account)));
  session.account = account;
}

export async function rotateRecoveryKey(current) {
  if (!session) throw new Error('Locked.');
  const account = await getAccount(session.account.id);
  let out;
  try { out = await C.rewrap({ box: account.byPass, secret: current, rotateRecovery: true, iterations: settings.iterations }); } catch { throw new Error('Your passphrase is not correct.'); }
  account.byRecovery = out.byRecovery;
  await tx('accounts', 'readwrite', (s) => done(s.put(account)));
  session.account = account;
  return out.recoveryKey;
}

/** Keep this device unlocked: stores the non-extractable key object in IndexedDB. */
export async function setRemember(on) {
  if (!session) return;
  if (on) await device.set('remember:' + session.account.id, session.dek);
  else await device.del('remember:' + session.account.id);
}
export const isRemembered = async (accountId) => !!(await device.get('remember:' + (accountId || (session && session.account.id))));
export async function resume() {
  const last = await device.get('lastAccount');
  if (!last) return false;
  const dek = await device.get('remember:' + last);
  const account = await getAccount(last);
  if (!dek || !account) return false;
  try { await loadSession(account, dek); return true; } catch { await device.del('remember:' + last); return false; }
}
export function lock() { session = null; emit('session'); }

export async function renameAccount(name) {
  const account = await getAccount(session.account.id);
  account.name = name.trim() || account.name;
  await tx('accounts', 'readwrite', (s) => done(s.put(account)));
  session.account = account; emit('session');
}

export async function deleteAccount(accountId) {
  await tx('records', 'readwrite', async (s) => {
    const keys = await done(s.index('a').getAllKeys(accountId));
    for (const k of keys) s.delete(k);
  });
  await tx('accounts', 'readwrite', (s) => done(s.delete(accountId)));
  await device.del('remember:' + accountId);
  if ((await device.get('lastAccount')) === accountId) await device.del('lastAccount');
  if (session && session.account.id === accountId) lock();
}

// ---------- records ----------
function need() { if (!session) throw new Error('Cadence is locked.'); return session; }
const bucket = (kind) => { const s = need(); if (!s.cache.has(kind)) s.cache.set(kind, new Map()); return s.cache.get(kind); };

export const get = (kind, id) => { const v = bucket(kind).get(id); return v ? structuredClone(v) : null; };
export const all = (kind) => Array.from(bucket(kind).values(), (v) => structuredClone(v));

export async function put(kind, obj) {
  const s = need();
  const now = Date.now();
  const value = structuredClone(obj);
  if (!value.id) value.id = C.uid();
  if (!value.createdAt) value.createdAt = now;
  value.updatedAt = now;
  const k = rk(s.account.id, kind, value.id);
  const box = await C.encryptJSON(s.dek, value, k);
  await tx('records', 'readwrite', (st) => done(st.put({ k, a: s.account.id, kind, iv: box.iv, ct: box.ct })));
  if (session === s) { bucket(kind).set(value.id, value); emit(kind, value.id); }
  return structuredClone(value);
}

export async function del(kind, id) {
  const s = need();
  await tx('records', 'readwrite', (st) => done(st.delete(rk(s.account.id, kind, id))));
  bucket(kind).delete(id);
  emit(kind, id);
}

export async function delWhere(kind, pred) {
  for (const v of all(kind)) if (pred(v)) await del(kind, v.id);
}

// Binary records (screenshots): encrypted, loaded only when viewed.
export async function putBlob(kind, id, bytes) {
  const s = need();
  const k = rk(s.account.id, kind, id);
  const box = await C.encryptBytes(s.dek, bytes, k);
  await tx('records', 'readwrite', (st) => done(st.put({ k, a: s.account.id, kind, blob: true, iv: box.iv, ct: box.ct })));
}
export async function getBlob(kind, id) {
  const s = need();
  const k = rk(s.account.id, kind, id);
  const row = await tx('records', 'readonly', (st) => done(st.get(k)));
  return row ? C.decryptBytes(s.dek, row, k) : null;
}
export async function delBlob(kind, id) {
  const s = need();
  await tx('records', 'readwrite', (st) => done(st.delete(rk(s.account.id, kind, id))));
}

// ---------- export / import ----------
export function exportData() {
  const s = need();
  const data = {};
  for (const [kind, m] of s.cache) if (kind !== 'secret') data[kind] = Array.from(m.values()); // API keys never leave in exports
  return { format: 'cadence-export', version: 1, exportedAt: new Date().toISOString(), account: s.account.name, data: structuredClone(data) };
}
export async function importData(file) {
  if (!file || file.format !== 'cadence-export' || !file.data) throw new Error('This is not a Cadence export.');
  let n = 0;
  for (const [kind, rows] of Object.entries(file.data)) {
    for (const row of rows) { if (row && row.id) { await put(kind, row); n++; } }
  }
  return n;
}
export const exportEncrypted = (passphrase) => C.sealBackup(passphrase, exportData(), settings.iterations);
export const importEncrypted = async (passphrase, file) => {
  let data;
  try { data = await C.openBackup(passphrase, file); } catch (e) { throw new Error(e.message.startsWith('This is not') ? e.message : 'That backup passphrase is not correct.'); }
  return importData(data);
};

export async function storageEstimate() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}
export const uid = C.uid;
