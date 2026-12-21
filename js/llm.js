// Cadence — on-device language model (WebGPU, via the vendored WebLLM runtime).
// Inference happens in this browser. The only network requests this module causes are the
// one-time downloads of the public model files (weights from huggingface.co, runtime from
// raw.githubusercontent.com). No profile, conversation or prompt text is ever sent anywhere.
import { MODELS, modelByKey } from './models.js';
import { device } from './store.js';
import * as cloud from './cloud.js';

let webllmP = null;
const webllm = () => (webllmP ||= import('../vendor/web-llm/index.js'));

export const state = {
  selectedKey: null,     // model the user chose
  phase: 'idle',         // idle | downloading | loading | ready | generating | error
  progress: 0,           // 0..1 during download/load
  detail: '',
  error: null,
  loadedId: null,
};
const listeners = new Set();
export const onState = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };
const set = (patch) => { Object.assign(state, patch); listeners.forEach((cb) => { try { cb(state); } catch (e) { console.error(e); } }); };

let engine = null;
let worker = null;
let testEngine = null;
let deviceInfo = null;

export class CancelledError extends Error { constructor() { super('Cancelled'); this.name = 'CancelledError'; } }
export class NoModelError extends Error { constructor(msg) { super(msg || 'No language model is installed.'); this.name = 'NoModelError'; } }

/** For automated tests only: replaces the model with a function (messages, opts) => string. */
export function setTestEngine(fn) { testEngine = fn; set({ phase: fn ? 'ready' : 'idle', selectedKey: fn ? 'test' : null }); }

// ---------- device assessment ----------
export async function assessDevice(force) {
  if (deviceInfo && !force) return deviceInfo;
  const ua = navigator.userAgent || '';
  const info = {
    webgpu: false, f16: false, maxBufferMB: 0, gpu: '',
    memoryGB: navigator.deviceMemory || null,
    mobile: /Android|iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform || '')),
    ios: /iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform || '')),
    freeGB: null, quotaGB: null, persisted: null,
  };
  try {
    if (navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (adapter) {
        info.webgpu = true;
        info.f16 = adapter.features.has('shader-f16');
        info.maxBufferMB = Math.round((adapter.limits.maxBufferSize || 0) / 1048576);
        const ai = adapter.info || {};
        info.gpu = [ai.vendor, ai.architecture, ai.description].filter(Boolean).join(' ');
        info.softwareGPU = /swiftshader|llvmpipe|software/i.test(info.gpu) || ai.isFallbackAdapter === true;
      }
    }
  } catch (e) { info.gpuError = String(e && e.message || e); }
  try {
    const est = await navigator.storage.estimate();
    info.quotaGB = est.quota / 1e9; info.freeGB = (est.quota - est.usage) / 1e9;
    info.persisted = navigator.storage.persisted ? await navigator.storage.persisted() : null;
  } catch { /* unavailable */ }
  deviceInfo = info;
  return info;
}

export const variantFor = (model, info) => (info && info.f16 ? model.variants.f16 : model.variants.f32);

/** Honest per-model verdict for this device: ok | risky | no, with the reason shown to the user. */
export function verdict(model, info, installed = false) {
  const v = variantFor(model, info);
  if (!info.webgpu) return { level: 'no', reason: 'This browser does not provide WebGPU, which on-device AI requires. Try the current version of Safari (iOS 26 or later), Chrome or Edge.' };
  if (info.softwareGPU) return { level: 'no', reason: 'This browser is using software graphics, which is far too slow to run a language model.' };
  // Storage only matters for a download. An installed model is already on the device, and an
  // interrupted download may account for the space that now looks "missing", so a shortfall
  // is a warning the user can override, not a block.
  if (!installed && info.freeGB !== null && info.freeGB < model.downloadGB * 1.15) {
    if (info.freeGB < 0.2) return { level: 'no', reason: `Not enough free browser storage: about ${model.downloadGB} GB is needed and ${info.freeGB.toFixed(1)} GB is available.` };
    return { level: 'risky', reason: `Browser storage is tight: about ${model.downloadGB} GB is needed and ${info.freeGB.toFixed(1)} GB is available. If part of this model was downloaded earlier, only the rest is fetched and it may fit. If space runs out the download stops, keeps what it has, and nothing else is affected.` };
  }
  if (info.mobile) {
    // Safari on iPhone caps one page at roughly 1.5 GB of memory (page plus model).
    if (v.vramMB > 2600) return { level: 'no', reason: `Needs about ${(v.vramMB / 1024).toFixed(1)} GB of graphics memory, more than phone and tablet browsers allow a page to use. Use a computer for this model.` };
    if (info.ios && v.vramMB > 1300) return { level: 'no', reason: `Needs about ${(v.vramMB / 1024).toFixed(1)} GB of memory. Safari on iPhone and iPad stops a page at about 1.5 GB, so this model fails to load there. Use a smaller model on this device, or a computer.` };
    if (v.vramMB <= 1200) return { level: 'ok', reason: `Needs about ${(v.vramMB / 1024).toFixed(1)} GB of memory, which fits within what phone browsers allow a page to use. Keep Cadence open on screen while it writes.` };
    if (info.memoryGB && info.memoryGB < 6) return { level: 'risky', reason: 'This device reports limited memory. The model may fail to load or the page may reload while it runs.' };
    return { level: 'risky', reason: `Needs about ${(v.vramMB / 1024).toFixed(1)} GB of graphics memory, close to what phone browsers allow. It may fail to load.` };
  }
  if (v.vramMB > 6000) return { level: 'risky', reason: `Needs about ${(v.vramMB / 1024).toFixed(1)} GB of graphics memory: a dedicated GPU, or Apple silicon with 16 GB of memory or more.` };
  if (info.memoryGB && info.memoryGB < 8 && v.vramMB > 3000) return { level: 'risky', reason: 'This computer reports under 8 GB of memory, which may not be enough.' };
  return { level: 'ok', reason: `Needs about ${(v.vramMB / 1024).toFixed(1)} GB of graphics memory, which this kind of device normally has.` };
}
export function recommended(info) {
  const order = info.mobile ? ['llama32-1b', 'olmo2-1b'] : ['phi4-mini', 'olmo2-1b', 'llama32-1b'];
  for (const k of order) { const m = modelByKey(k); if (verdict(m, info).level !== 'no') return m; }
  return null;
}

async function appConfigFor(variant) {
  const lib = await webllm();
  const base = lib.prebuiltAppConfig.model_list.find((r) => r.model_id === variant.id);
  if (!base) throw new Error('Model record missing from the runtime.');
  // Restrict the runtime to this single approved record and pin the runtime file's hash.
  const record = { ...base, model_lib: variant.lib, integrity: { model_lib: variant.sri, onFailure: 'error' } };
  return { ...lib.prebuiltAppConfig, model_list: [record] };
}

// ---------- install / load / remove ----------
export async function init() {
  const key = await device.get('modelKey', null);
  if (key && modelByKey(key)) set({ selectedKey: key });
  return state;
}

export async function isInstalled(key) {
  const model = modelByKey(key); if (!model) return false;
  if (model.cloud) return cloud.hasKey();
  try {
    const lib = await webllm();
    for (const v of Object.values(model.variants)) if (await lib.hasModelInCache(v.id, await appConfigFor(v))) return true;
  } catch { /* cache unavailable */ }
  return false;
}

function killWorker() { if (worker) { try { worker.terminate(); } catch { /* gone */ } } worker = null; engine = null; }

/** Download (if needed) and load a model. Progress is reported through onState. */
export async function install(key) {
  const model = modelByKey(key);
  if (!model) throw new Error('Unknown model.');
  if (model.cloud) {
    if (!cloud.hasKey()) throw new Error('Add your Groq API key first.');
    killWorker(); // free the on-device model's memory
    await device.set('modelKey', key);
    set({ selectedKey: key, phase: 'ready', progress: 1, detail: '', loadedId: key, error: null });
    return;
  }
  const info = await assessDevice();
  const vd = verdict(model, info, await isInstalled(key));
  if (vd.level === 'no') throw new Error(vd.reason);
  const variant = variantFor(model, info);
  killWorker();
  set({ phase: 'downloading', progress: 0, detail: 'Starting…', error: null, loadedId: null });
  try {
    const lib = await webllm();
    worker = new Worker(new URL('./llm-worker.js', import.meta.url), { type: 'module' });
    engine = await lib.CreateWebWorkerMLCEngine(worker, variant.id, {
      appConfig: await appConfigFor(variant),
      initProgressCallback: (p) => {
        const loading = /cache|shader|Loading model from|Finish/i.test(p.text || '') && !/Fetching/i.test(p.text || '');
        set({ phase: loading ? 'loading' : 'downloading', progress: p.progress || 0, detail: p.text || '' });
      },
    }, { context_window_size: contextFor(model, info) });
    await device.set('modelKey', key);
    set({ selectedKey: key, phase: 'ready', progress: 1, detail: '', loadedId: variant.id, error: null });
  } catch (e) {
    const cancelled = state.phase === 'idle';
    killWorker();
    if (cancelled) throw new CancelledError();
    const msg = friendlyError(e, state.phase === 'downloading' ? 'downloading' : 'loading the model');
    set({ phase: 'error', error: msg, detail: '' });
    throw new Error(msg);
  }
}

const detail = (e, stage) => {
  const raw = String((e && (e.name && e.name !== 'Error' ? e.name + ': ' : '') + (e.message || e)) || e).replace(/\s+/g, ' ').trim();
  return ` [Details for support — ${stage}: ${raw.slice(0, 260)}]`;
};
function friendlyError(e, stage = 'loading') {
  const m = String((e && e.message) || e);
  let msg = m.slice(0, 300);
  if (GPU_LOST.test(m)) msg = 'The AI model stopped working while ' + stage + '.';
  else if (/integrity/i.test(m)) msg = 'A downloaded model file did not match its expected fingerprint, so Cadence refused to load it. Remove the model and try again.';
  else if (/quota|storage/i.test(m)) msg = 'The browser ran out of storage space while saving the model.';
  else if (/out of memory|OOM|allocation/i.test(m)) msg = 'This device ran out of graphics memory loading the model.';
  else if (/fetch|network|Failed to load/i.test(m)) msg = 'The model download was interrupted. Check your connection and try again; the download resumes where it stopped.';
  else if (/WebGPU|shader-f16|adapter|requestDevice|limit/i.test(m)) msg = 'This browser’s WebGPU support did not accept what the model needs.';
  else return msg + ` [${stage}]`; // unrecognised: the raw message is already the text
  return msg + detail(e, stage);
}

/** Stop a download or model load in progress. Partial downloads stay cached and resume later. */
export function cancelInstall() {
  if (state.phase === 'downloading' || state.phase === 'loading') { set({ phase: 'idle', progress: 0, detail: '' }); killWorker(); }
}

export async function unload() {
  try { if (engine) await engine.unload(); } catch { /* ignore */ }
  killWorker();
  if (!testEngine) set({ phase: 'idle', loadedId: null, progress: 0 });
}

export async function remove(key) {
  const model = modelByKey(key); if (!model) return;
  if (model.cloud) { await cloud.setKey(''); if (state.selectedKey === key) { await device.del('modelKey'); set({ selectedKey: null, phase: 'idle', loadedId: null }); } return; }
  await unload();
  const lib = await webllm();
  for (const v of Object.values(model.variants)) { try { await lib.deleteModelAllInfoInCache(v.id, await appConfigFor(v)); } catch { /* not cached */ } }
  if (state.selectedKey === key) { await device.del('modelKey'); set({ selectedKey: null }); }
}

/** Make sure the chosen model is in memory (loads from the local cache; no download if installed). */
export async function ensureReady() {
  if (testEngine) return;
  const m = modelByKey(state.selectedKey);
  if (m && m.cloud) {
    if (!cloud.hasKey()) throw new NoModelError('Add your Groq API key in Settings → AI model, or choose an on-device model.');
    if (state.phase !== 'ready' && state.phase !== 'generating') set({ phase: 'ready', loadedId: m.key, error: null });
    return;
  }
  if (engine && (state.phase === 'ready' || state.phase === 'generating')) return;
  if (!state.selectedKey) throw new NoModelError('No language model is installed yet. Install one in Settings → AI model.');
  await install(state.selectedKey);
}

// ---------- generation ----------
let chain = Promise.resolve();
let cancelFlag = false;
let cloudAbort = null;
let running = 0;
let wentHidden = false;

// Keep the screen on while the model writes. On a phone, an auto-locked screen suspends the
// page and the system then reclaims the GPU memory the model was using.
let wakeLock = null, wakeTimer = null;
async function holdScreen() {
  clearTimeout(wakeTimer);
  if (wakeLock || !navigator.wakeLock || document.hidden) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch { /* unsupported or refused */ }
}
function letScreenSleep() {
  clearTimeout(wakeTimer);
  wakeTimer = setTimeout(() => { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }, 4000);
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) wentHidden = true;
  if (!document.hidden && running) holdScreen();
});
export const screenWakeSupported = () => typeof navigator !== 'undefined' && !!navigator.wakeLock;

/**
 * Run one completion. `prompt` is the full instruction text. Calls are serialised.
 * opts: { temperature, max_tokens, onToken }
 */
// The phone can reclaim the GPU while the model is loaded (memory pressure, or the app being
// sent to the background). The runtime then disposes the model and any later call fails with
// "already been disposed" or a device-lost error. Cadence reloads it from the local cache once.
const GPU_LOST = /already been disposed|device (was )?lost|DeviceLostError|GPUDevice|instance reference no longer exists/i;
export const isGpuLost = (e) => GPU_LOST.test(String((e && (e.name + ' ' + e.message)) || e));

/**
 * Run one completion. `prompt` is the full instruction text. Calls are serialised.
 * opts: { temperature, max_tokens, onToken }
 */
export function complete(prompt, opts = {}) {
  const attempt = async () => {
    await ensureReady();
    cancelFlag = false;
    if (testEngine) {
      const out = await testEngine([{ role: 'user', content: prompt }], opts);
      if (cancelFlag) throw new CancelledError();
      return String(out);
    }
    if (modelByKey(state.selectedKey) && modelByKey(state.selectedKey).cloud) {
      set({ phase: 'generating' });
      cloudAbort = new AbortController();
      try {
        const out = await cloud.chat(prompt, { ...opts, signal: cloudAbort.signal, onWait: (s) => set({ detail: `Waiting ${s}s for Groq’s free-tier limit…` }) });
        if (cancelFlag) throw new CancelledError();
        return out;
      } catch (e) {
        if (cancelFlag || (e && e.name === 'AbortError')) throw new CancelledError();
        throw e;
      } finally {
        cloudAbort = null;
        if (state.phase === 'generating') set({ phase: 'ready', detail: '' });
      }
    }
    set({ phase: 'generating' });
    try {
      // Instructions are sent as a single user turn: every approved model's chat template supports that.
      const stream = await engine.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        temperature: opts.temperature ?? 0.8,
        top_p: opts.top_p ?? 0.92,
        frequency_penalty: opts.frequency_penalty ?? 0.2,
        max_tokens: opts.max_tokens ?? 220,
        stream: true,
      });
      let out = '';
      for await (const chunk of stream) {
        out += (chunk.choices[0] && chunk.choices[0].delta && chunk.choices[0].delta.content) || '';
        if (opts.onToken) opts.onToken(out);
      }
      if (cancelFlag) throw new CancelledError();
      return out;
    } catch (e) {
      if (e instanceof CancelledError || isGpuLost(e)) throw e;
      if (/context window|exceed/i.test(String(e.message))) throw new Error('There was too much context for this model to process at once.' + detail(e, 'writing'));
      throw new Error(friendlyError(e, 'writing'));
    } finally {
      if (engine) { try { await engine.resetChat(); } catch { /* engine may be gone */ } }
      if (state.phase === 'generating') set({ phase: engine ? 'ready' : 'idle' });
    }
  };
  const run = async () => {
    running++; holdScreen();
    try {
      try { return await attempt(); } catch (e) {
        if (!isGpuLost(e)) throw e;
        killWorker(); set({ phase: 'idle', loadedId: null, detail: 'Reloading the AI model…' });
        try { return await attempt(); } catch (e2) {
          if (!isGpuLost(e2)) throw e2;
          killWorker(); set({ phase: 'idle', loadedId: null });
          throw new Error((wentHidden
            ? 'Cadence went into the background while it was writing, and the phone released the AI model. Keep Cadence open on screen until the suggestions appear, then try again.'
            : 'The AI model stopped working twice in a row while writing.') + detail(e2, 'writing (second try; first: ' + String(e && e.message || e).slice(0, 120) + ')'));
        }
      }
    } finally {
      running--;
      if (!running) { letScreenSleep(); wentHidden = false; }
    }
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

export function cancel() {
  cancelFlag = true;
  if (cloudAbort) cloudAbort.abort();
  try { if (engine) engine.interruptGenerate(); } catch { /* ignore */ }
}

export const isReady = () => !!testEngine || state.phase === 'ready' || state.phase === 'generating';
export const hasModel = () => !!testEngine || (!!state.selectedKey && (!isCloud() || cloud.hasKey()));
// Phones get a 2,048-token context window. Safari on iPhone caps the memory one page may use, and a
// smaller window reserves about 256 MB less for the 1B model. Prompts are shrunk to fit (context.fit).
export const contextFor = (model, info) => (model.cloud ? model.context : info && info.mobile && model.tier === 'phone' ? 2048 : model.context);
/** Largest prompt (in estimated tokens) that leaves room for `outputTokens` of reply. */
export const promptRoom = (outputTokens) => contextBudget() - outputTokens - 48;
export const contextBudget = () => { const m = modelByKey(state.selectedKey); return m ? contextFor(m, deviceInfo) : 4096; };
export const onPhone = () => !!(deviceInfo && deviceInfo.mobile);
export const currentModel = () => modelByKey(state.selectedKey);
export const isCloud = () => { const m = modelByKey(state.selectedKey); return !!(m && m.cloud); };
export { cloud };
export { MODELS };
