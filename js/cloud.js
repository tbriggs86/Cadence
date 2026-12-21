// Cadence — optional cloud model: OpenAI's open-weight gpt-oss-120b, run by Groq.
// Used only when the user chooses it in Settings and has added their own Groq API key.
// When it is used, the prompt (which contains profile details and conversation text) is sent
// to Groq over HTTPS. Nothing is sent anywhere when an on-device model is selected.
import * as store from './store.js';

export const ENDPOINT = 'https://api.groq.com/openai/v1';
export const MODEL_ID = 'openai/gpt-oss-120b';
const SECRET = { kind: 'secret', id: 'groq' };

export class CloudError extends Error {
  constructor(message, code) { super(message); this.name = 'CloudError'; this.code = code; }
}

export function getKey() {
  try { const s = store.get(SECRET.kind, SECRET.id); return (s && s.key) || ''; } catch { return ''; }
}
export const hasKey = () => !!getKey();
export async function setKey(key) {
  key = String(key || '').trim();
  if (!key) { try { await store.del(SECRET.kind, SECRET.id); } catch { /* none */ } return; }
  if (!/^gsk_[A-Za-z0-9]{20,}$/.test(key)) throw new CloudError('That doesn’t look like a Groq API key. Groq keys start with “gsk_”. Copy it again from console.groq.com → API Keys.', 'format');
  await store.put(SECRET.kind, { id: SECRET.id, key });
}

const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Aborted', 'AbortError')); }, { once: true });
});

async function readError(res) {
  let body = '';
  try { body = await res.text(); } catch { /* ignore */ }
  let msg = body;
  try { msg = JSON.parse(body).error.message || body; } catch { /* not JSON */ }
  return String(msg || res.statusText || '').slice(0, 400);
}

/** Seconds to wait from a 429 response, or null when the limit is a daily one. */
export function retryDelay(message, header) {
  if (/per day|daily|\(RPD\)|\(TPD\)/i.test(message)) return null;
  const h = Number(header);
  if (h > 0) return Math.min(h, 65);
  const m = message.match(/try again in (?:(\d+)m)?\s*([\d.]+)\s*s/i) || message.match(/try again in ([\d.]+)\s*ms/i);
  if (m && /ms/i.test(m[0]) && !m[2]) return 1;
  if (m) return Math.min((Number(m[1] || 0) * 60) + Number(m[2] || 0) + 0.5, 65);
  return 8;
}

/** Check a key without spending any of the generation allowance. */
export async function testKey(key = getKey()) {
  if (!key) throw new CloudError('Add your Groq API key first.', 'nokey');
  let res;
  try { res = await fetch(`${ENDPOINT}/models`, { headers: { Authorization: `Bearer ${key}` } }); }
  catch { throw new CloudError('Couldn’t reach Groq. Check your internet connection.', 'network'); }
  if (res.status === 401) throw new CloudError('Groq rejected this key. Check you copied all of it, or create a new one.', 'auth');
  if (!res.ok) throw new CloudError(`Groq answered with an error (${res.status}): ${await readError(res)}`, 'http');
  const data = await res.json().catch(() => ({}));
  const ids = (data.data || []).map((m) => m.id);
  if (ids.length && !ids.includes(MODEL_ID)) throw new CloudError(`Your key works, but Groq no longer lists ${MODEL_ID}.`, 'model');
  return true;
}

/**
 * One completion, streamed. opts: { temperature, top_p, max_tokens, onToken, onWait, signal }.
 * Waits and retries on per-minute rate limits; fails clearly on daily limits.
 */
export async function chat(prompt, opts = {}) {
  const key = getKey();
  if (!key) throw new CloudError('Add your Groq API key in Settings → AI model.', 'nokey');
  let lean = false; // drop optional reasoning parameters if Groq refuses them
  for (let attempt = 0; attempt < 6; attempt++) {
    const body = {
      model: MODEL_ID,
      messages: [{ role: 'user', content: prompt }],
      temperature: opts.temperature ?? 0.8,
      top_p: opts.top_p ?? 0.92,
      // gpt-oss reasons before answering; the reasoning counts toward this limit.
      max_completion_tokens: (opts.max_tokens ?? 220) + 700,
      stream: true,
    };
    if (!lean) { body.reasoning_effort = 'low'; body.include_reasoning = false; }
    let res;
    try {
      res = await fetch(`${ENDPOINT}/chat/completions`, {
        method: 'POST', signal: opts.signal,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw new CloudError('Couldn’t reach Groq. Check your internet connection and try again.', 'network');
    }
    if (res.status === 429) {
      const msg = await readError(res);
      const wait = retryDelay(msg, res.headers.get('retry-after'));
      if (wait === null) throw new CloudError('You’ve used today’s free Groq allowance. It resets within 24 hours; until then, switch to an on-device model in Settings.', 'daily');
      if (opts.onWait) opts.onWait(Math.ceil(wait));
      await sleep(wait * 1000, opts.signal);
      continue;
    }
    if (res.status === 400 && !lean) {
      const msg = await readError(res);
      if (/reasoning/i.test(msg)) { lean = true; continue; }
      throw new CloudError(`Groq couldn’t process the request: ${msg}`, 'http');
    }
    if (res.status === 401) throw new CloudError('Groq rejected your API key. Add a new one in Settings → AI model.', 'auth');
    if (res.status === 413) throw new CloudError('This request was larger than Groq’s free tier accepts at once.', 'size');
    if (res.status >= 500) { if (attempt < 2) { await sleep(1500 * (attempt + 1), opts.signal); continue; } throw new CloudError('Groq is having trouble right now. Try again in a minute.', 'server'); }
    if (!res.ok) throw new CloudError(`Groq answered with an error (${res.status}): ${await readError(res)}`, 'http');
    return readStream(res, opts);
  }
  throw new CloudError('Groq stayed busy after several tries. Try again in a minute.', 'busy');
}

async function readStream(res, opts) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', out = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return out;
      let j; try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw new CloudError(`Groq stopped with an error: ${j.error.message || 'unknown'}`, 'stream');
      const piece = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
      if (piece) { out += piece; if (opts.onToken) opts.onToken(out); }
    }
  }
  return out;
}
