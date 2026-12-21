// Cadence — the generation pipeline: draft with the on-device model, check every draft
// against the quality-control rules, retry or discard, then (optionally) have the model
// review the survivors. Nothing here contains pre-written messages.
import * as store from './store.js';
import * as llm from './llm.js';
import * as T from './text.js';
import * as X from './context.js';
import { ANGLES, EXAMPLES, FEEDBACK, modeById } from './modes.js';
import { emptyProfile, restrictionIds, lengthLimit, userLifeText, comfort } from './onboarding.js';
import { advise, statsText } from './convo.js';
import { modelByKey } from './models.js';

export const getProfile = () => store.get('profile', 'me') || emptyProfile();
export const saveProfile = (p) => store.put('profile', { ...p, id: 'me' });
const tier = () => { const m = modelByKey(llm.state.selectedKey); return m ? m.tier : 'computer'; };
// On a phone the small model is slow, and long runs are more likely to be interrupted, so
// Cadence writes three suggestions instead of four, allows one rewrite instead of two,
// and runs the second-opinion review only if the user switched it on for this device.
const light = () => llm.onPhone();
export const reviewEnabled = (profile) => (light() ? !!(profile.options && profile.options.judgePhone) : !(profile.options && profile.options.judge === false));

// ---------- parsing model output ----------
export function parseDraft(raw) {
  let text = String(raw || '').replace(/\r/g, '').trim();
  let why = '';
  const m = text.match(/MESSAGE\s*:\s*([\s\S]*?)(?:\n\s*WHY\s*:\s*([\s\S]*))?$/i);
  if (m) { text = m[1]; why = (m[2] || '').trim(); }
  else { const w = text.match(/([\s\S]*?)\n\s*WHY\s*:\s*([\s\S]*)$/i); if (w) { text = w[1]; why = w[2].trim(); } }
  const inlineWhy = text.match(/([\s\S]*?)\s+WHY\s*:\s*([\s\S]*)$/);
  if (inlineWhy) { text = inlineWhy[1]; why = why || inlineWhy[2].trim(); }
  text = text.split(/\n\s*\n/)[0].trim();                       // first paragraph only
  text = text.replace(/^(here(’|')?s|here is|sure|okay|certainly)[^:\n]*:\s*/i, '');
  text = text.replace(/^(me|message|draft|revised message)\s*:\s*/i, '');
  text = text.replace(/\*\*|__|^#+\s*/g, '').replace(/\s*\((note|this message)[^)]*\)\s*$/i, '');
  text = text.replace(/^["“”'‘]+|["“”'’]+$/g, '').replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  why = why.split(/\n/)[0].replace(/^["“]|["”]$/g, '').trim();
  return { text, why };
}

// ---------- quality control ----------
/**
 * Check one draft. Returns { ok, text, issues[] } where text may have mechanical fixes applied
 * (emoji / exclamation limits). `c` carries everything the checks need.
 */
export function checkDraft(text, c) {
  const issues = [];
  if (!text || T.words(text).length < 4) return { ok: false, text, issues: ['was empty or too short to be a real message'] };
  if (/^(as an ai|i (cannot|can(’|')?t|am unable)|i(’|')?m sorry,? but)/i.test(text)) return { ok: false, text, issues: ['was a refusal rather than a message'] };
  if (/\[(name|your name|her name|his name|insert|city|place)[^\]]*\]|<[^>]{2,30}>|\{[^}]{2,30}\}/i.test(text)) issues.push('contained a fill-in-the-blank placeholder');

  const fixed = T.enforceRestrictions(text, c.restrictions);
  text = fixed.text;
  issues.push(...fixed.issues);
  if (c.comfort && c.comfort.emoji <= 1 && !c.restrictions.includes('emojis')) text = T.stripEmoji(text);

  if (text.length > c.limit * 1.25) issues.push(`was too long (${text.length} characters; my limit is about ${c.limit})`);
  if (T.questions(text).length > (c.maxQuestions ?? 1)) issues.push('asked more than one question');
  if (c.noQuestion && /\?/.test(text)) issues.push('asked a question when it should be a statement');
  if (c.needQuestion && !/\?/.test(text)) issues.push('did not include a question');

  const spec = T.specificity(text, c.knowledge);
  if (T.isGeneric(text) && spec < 3) issues.push('used a generic stock question that could be sent to anyone');
  else if (spec < (c.minSpecific ?? 1)) issues.push(`did not refer to any specific detail about ${c.name} or our conversation`);
  if (c.anchorStems && c.anchorStems.size && ![...T.stemSet(text)].some((s) => c.anchorStems.has(s))) {
    if (spec < 2) issues.push('ignored the detail it was asked to build on');
  }
  const tell = T.aiTell(text);
  if (tell && !issues.some((i) => i.includes('AI-generated'))) issues.push(`used a stock phrase that sounds artificial (“${tell}”)`);

  const mis = T.misattribution(text, c.matchOnly, c.userStems);
  if (mis) issues.push(`claimed something of ${c.name}’s as my own (“${mis.detail}”), which I never said about myself`);

  if (c.mode === 'start' && T.asksOutEarly(text)) issues.push('asked them out in a first message instead of starting a conversation');
  if (c.sens === 'heavy' && !c.allowLevity && (T.hasLevity(text) || T.hasFlirt(text))) issues.push('used humor or flirtation in reply to something painful');

  const rep = T.findRepeat(text, c.history);
  if (rep) issues.push(`was ${rep.reason}: “${T.clip(rep.text, 70)}”`);
  if (EXAMPLES.some((e) => T.similarity(text, e.strong) >= 0.55)) issues.push('copied the illustration instead of writing something new');

  return { ok: issues.length === 0, text, issues, specificity: spec };
}

export function qcContext(profile, match, extra = {}) {
  const knowledge = match ? X.matchKnowledge(match) : '';
  const userStems = T.stemSet(userLifeText(profile) + '\n' + X.allSamples(profile).map((s) => s.text).join('\n') + '\n' + ((match && match.messages) || []).filter((m) => m.who === 'me').map((m) => m.text).join('\n'));
  const matchOnly = new Set([...T.stemSet(match ? [(match.facts || []).map((f) => f.text).join('\n'), (match.sources || []).map((s) => s.text).join('\n')].join('\n') : '')].filter((s) => !userStems.has(s)));
  return {
    name: (match && match.name) || 'them',
    restrictions: restrictionIds(profile),
    limit: lengthLimit(profile),
    comfort: comfort(profile),
    knowledge, userStems, matchOnly,
    history: [], sens: 'none',
    ...extra,
  };
}

/** Everything already suggested or sent to this person, plus things the user banned. */
export function historyFor(profile, match, exceptRecId) {
  const recs = store.all('rec').filter((r) => r.matchId === match.id && r.id !== exceptRecId);
  const texts = [];
  for (const r of recs) for (const v of r.versions || []) texts.push(v.text);
  for (const m of match.messages || []) if (m.who === 'me') texts.push(m.text);
  for (const n of match.never || []) texts.push(n);
  for (const n of profile.never || []) texts.push(n);
  return [...new Set(texts.filter(Boolean))];
}

// ---------- anchors ----------
function rankFacts(match) {
  return [...(match.facts || [])].sort((a, b) => (a.status === 'possible') - (b.status === 'possible') || (a.uses || 0) - (b.uses || 0) || b.text.length - a.text.length);
}
function pickAnchors(match, mode, angles, offset = 0) {
  const facts = rankFacts(match);
  const lastThem = X.lastFrom(match, 'them');
  const convoModes = ['continue', 'reengage', 'call', 'meet'];
  const out = [];
  const convoText = (match.messages || []).map((m) => m.text).join('\n');
  const convoStems = T.stemSet(convoText);
  const fresh = facts.filter((f) => T.contentStems(f.text).filter((s) => convoStems.has(s)).length < 2);
  angles.forEach((angle, i) => {
    const a = [];
    const pool = mode === 'change' ? (fresh.length ? fresh : facts) : facts;
    const f1 = pool.length ? pool[(i + offset) % pool.length] : null;
    if (convoModes.includes(mode) && lastThem) {
      a.push({ text: lastThem.text, kind: 'message' });
      if (f1 && (angle === 'thoughtful' || angle === 'meaningful' || mode === 'meet' || mode === 'call') ) a.push({ id: f1.id, text: f1.text, kind: 'fact' });
    } else if (mode === 'change' && f1) {
      a.push({ id: f1.id, text: f1.text, kind: 'fact' });
    } else if (f1) {
      a.push({ id: f1.id, text: f1.text, kind: 'fact' });
      if (angle === 'connect' && pool.length > 1) {
        const f2 = pool.find((f) => f.id !== f1.id && f.cat !== f1.cat) || pool.find((f) => f.id !== f1.id);
        if (f2) a.push({ id: f2.id, text: f2.text, kind: 'fact' });
      }
      if (lastThem && ['deeper', 'flirt', 'laugh', 'afterdate', 'difficult', 'custom'].includes(mode) && i % 2 === 0) { a.length = 0; a.push({ text: lastThem.text, kind: 'message' }); }
    } else if (lastThem) {
      a.push({ text: lastThem.text, kind: 'message' });
    }
    out.push(a);
  });
  return out;
}

function chooseAngles(mode, profile, params, sens, count, rotation) {
  const m = modeById(mode);
  let pool = [...m.angles];
  if (mode === 'flirt') {
    const chosen = (params.levels && params.levels.length) ? params.levels : (comfort(profile).flirt <= 2 ? ['subtle', 'charming'] : comfort(profile).flirt >= 4 ? ['charming', 'flirtplay', 'flirtconf'] : ['subtle', 'charming', 'flirtplay']);
    pool = pool.filter((a) => chosen.includes(a));
  }
  if (sens === 'heavy') pool = pool.filter((a) => !['playful', 'humorous', 'confident', 'subtle', 'charming', 'flirtplay', 'flirtconf', 'romantic', 'intellectual'].includes(a));
  if (sens === 'heavy' && !pool.length) pool = ['warm', 'meaningful'];
  if (comfort(profile).humor <= 1) pool = pool.filter((a) => a !== 'humorous' || mode === 'laugh');
  if (!pool.length) pool = ['natural'];
  const out = [];
  for (let i = 0; i < count; i++) out.push(pool[(i + rotation) % pool.length]);
  return count <= pool.length ? [...new Set(out)] : out;
}

/** What Cadence needs before it can draft; returns { ok, need[], block, notes[] }. */
export function preflight({ matchId, mode, guidance = '', params = {} }) {
  const match = store.get('match', matchId);
  const m = modeById(mode);
  const need = [];
  const facts = (match.facts || []).length;
  const themMsgs = (match.messages || []).filter((x) => x.who === 'them').length;
  const sens = X.contextSensitivity(match, guidance + ' ' + (params.date || ''));
  const adv = advise(mode, match, params, sens);
  if (m.needs === 'profile' && facts < 2) need.push(`Cadence knows ${facts === 0 ? 'nothing' : 'only one thing'} about ${match.name || 'this person'} yet. Add their bio or prompt answers (paste the text or upload screenshots), or describe what’s in their photos. Two or three concrete details are enough to write something that isn’t generic.`);
  if (m.needs === 'any' && !facts && !themMsgs) need.push(`Add something about ${match.name || 'this person'} first: profile details or part of your conversation.`);
  if (m.extra === 'required-guidance' && guidance.trim().length < 8) need.push('Describe what you want this message to accomplish.');
  if (m.extra === 'date' && !(params.date || '').trim()) need.push('Describe the date: what you did, a moment that stood out, how it ended, and what you’re hoping for next.');
  if (m.extra === 'difficult' && !params.difficult) need.push('Choose what kind of difficult conversation this is.');
  if (m.extra === 'difficult' && guidance.trim().length < 8) need.push('Briefly describe the situation in your own words, so nothing has to be assumed.');
  return { ok: !need.length && !adv.block, need, block: adv.block, notes: adv.notes, sens };
}

async function draftOne({ profile, match, mode, angle, anchors, guidance, params, sens, history, batch, onStatus, label }) {
  const c = qcContext(profile, match, {
    history: [...history, ...batch], sens,
    allowLevity: mode === 'custom' && /\b(humou?r|funny|joke|light|playful|laugh)\b/i.test(guidance),
    noQuestion: angle === 'statement', mode,
    minSpecific: mode === 'difficult' ? 0 : 1,
    anchorStems: T.stemSet(anchors.map((a) => a.text).join(' ')),
  });
  if (mode === 'difficult' || mode === 'afterdate' || mode === 'custom') c.knowledge += '\n' + guidance + '\n' + (params.date || '');
  let feedback = null;
  const rejected = [];
  for (let attempt = 0; attempt < (light() ? 2 : 3); attempt++) {
    if (onStatus) onStatus(attempt ? `${label}: rewriting (quality check failed)…` : `${label}: drafting…`);
    const prompt = X.draftPrompt({ profile, match, mode, angle, anchors, guidance, params, sens, tier: tier(), feedback, avoid: [...batch, ...history].slice(0, 10), maxTokens: llm.promptRoom(200) });
    const raw = await llm.complete(prompt, { temperature: 0.85 + attempt * 0.1, max_tokens: 200 });
    const { text, why } = parseDraft(raw);
    const res = checkDraft(text, c);
    if (res.ok) return { ok: true, text: res.text, why, specificity: res.specificity, attempts: attempt + 1 };
    rejected.push({ text, issues: res.issues });
    feedback = res.issues.slice(0, 2).join(' and ');
  }
  return { ok: false, rejected };
}

/**
 * Generate a batch of recommendations. Calls onEvent with
 *   { type: 'status', text } | { type: 'rec', rec } | { type: 'discard', issues } | { type: 'replace', rec }
 * Returns { recs, discarded[], explanation } — explanation is set when nothing passed.
 */
export async function generateBatch({ matchId, mode, guidance = '', params = {}, count = 4, onEvent = () => {}, single = null }) {
  const profile = getProfile();
  let match = store.get('match', matchId);
  const pf = preflight({ matchId, mode, guidance, params });
  if (!pf.ok) return { recs: [], discarded: [], explanation: [pf.block, ...pf.need].filter(Boolean).join(' ') };
  const sens = pf.sens;

  // Refresh long-conversation notes first so older details stay available.
  if ((match.messages || []).length > X.RECENT_MESSAGES && (!match.memory || match.messages.length - (match.memory.upto || 0) >= 10)) {
    onEvent({ type: 'status', text: 'Updating notes on the earlier conversation…' });
    try { match = await updateMemory(matchId); } catch (e) { if (e instanceof llm.CancelledError) throw e; }
  }

  if (light() && !single) count = Math.min(count, 3);
  const earlier = store.all('rec').filter((r) => r.matchId === matchId && r.mode === mode).length;
  const nFacts = (match.facts || []).length;
  const hasConvo = (match.messages || []).some((m) => m.who === 'them');
  if (!single && !hasConvo && nFacts < count) count = Math.max(1, Math.min(count, nFacts * 2));
  const angles = single ? [single.angle] : chooseAngles(mode, profile, params, sens, count, Math.floor(earlier / 2));
  const anchorSets = pickAnchors(match, mode, angles, single ? (single.offset || 1) + earlier : earlier);
  const history = historyFor(profile, match, single && single.exceptRecId);
  const batchId = single ? single.batchId : store.uid();
  const batchTexts = single ? [...(single.siblings || [])] : [];
  const recs = [];
  const discarded = [];
  const anchorsOf = new Map();

  for (let i = 0; i < angles.length; i++) {
    const label = angles.length > 1 ? `Suggestion ${i + 1} of ${angles.length}` : 'Suggestion';
    const out = await draftOne({ profile, match, mode, angle: angles[i], anchors: anchorSets[i], guidance, params, sens, history, batch: batchTexts, label, onStatus: (text) => onEvent({ type: 'status', text }) });
    if (!out.ok) { discarded.push({ angle: angles[i], rejected: out.rejected }); onEvent({ type: 'discard', issues: out.rejected.flatMap((r) => r.issues) }); continue; }
    batchTexts.push(out.text);
    const rec = makeRec({ matchId, batchId, mode, guidance, params, angle: angles[i], anchors: anchorSets[i], text: out.text, why: out.why, specificity: out.specificity, profile });
    recs.push(rec);
    anchorsOf.set(rec.id, anchorSets[i]);
    onEvent({ type: 'rec', rec });
  }

  // Second opinion from the model itself.
  if (recs.length && reviewEnabled(profile)) {
    onEvent({ type: 'status', text: 'Reviewing the drafts…' });
    try {
      const verdicts = parseJudge(await llm.complete(X.judgePrompt(match, recs.map((r) => r.text)), { temperature: 0.1, max_tokens: 20 * recs.length + 20 }), recs.length);
      for (let i = recs.length - 1; i >= 0; i--) {
        const v = verdicts[i];
        if (!v) continue;
        recs[i].review = v;
        if (v.specific && v.natural) continue;
        const fb = !v.specific ? 'could have been sent to almost anyone' : 'did not sound like something a person would really text';
        onEvent({ type: 'status', text: `Suggestion ${i + 1}: improving after review…` });
        const c = qcContext(profile, match, { history: [...history, ...batchTexts.filter((t) => t !== recs[i].text)], sens, noQuestion: recs[i].angle === 'statement', anchorStems: T.stemSet(recs[i].anchors.join(' ')) });
        const raw = await llm.complete(X.draftPrompt({ profile, match, mode, angle: recs[i].angle, anchors: anchorsOf.get(recs[i].id) || [], guidance, params, sens, tier: tier(), feedback: fb, avoid: batchTexts, maxTokens: llm.promptRoom(200) }), { temperature: 0.9, max_tokens: 200 });
        const p = parseDraft(raw);
        const res = checkDraft(p.text, c);
        if (res.ok) {
          batchTexts[batchTexts.indexOf(recs[i].text)] = res.text;
          recs[i].text = res.text; recs[i].why = p.why || recs[i].why; recs[i].versions = [{ text: res.text, why: recs[i].why, kind: 'original', at: Date.now() }];
          recs[i].review = { ...v, rewritten: true };
          onEvent({ type: 'replace', rec: recs[i] });
        } else if (!v.specific && recs[i].specificity < 2) {
          discarded.push({ angle: recs[i].angle, rejected: [{ text: recs[i].text, issues: ['the review judged it too generic'] }] });
          onEvent({ type: 'remove', rec: recs[i] });
          recs.splice(i, 1);
        }
      }
    } catch (e) { if (e instanceof llm.CancelledError) throw e; /* review is best-effort */ }
  }

  for (const r of recs) await store.put('rec', r);
  // Remember which details have been used so later rounds reach for different ones.
  const used = new Set(recs.flatMap((r) => r.anchorIds || []));
  if (used.size) {
    const fresh = store.get('match', matchId);
    for (const f of fresh.facts || []) if (used.has(f.id)) f.uses = (f.uses || 0) + 1;
    await store.put('match', fresh);
  }
  let explanation = '';
  if (!recs.length) explanation = explainFailure(match, discarded);
  return { recs, discarded, explanation, notes: pf.notes };
}

function explainFailure(match, discarded) {
  const reasons = [...new Set(discarded.flatMap((d) => d.rejected.flatMap((r) => r.issues)).map((i) => i.replace(/:.*$/, '')))].slice(0, 4);
  const name = match.name || 'this person';
  return `Every draft failed Cadence’s quality checks (${reasons.join('; ') || 'no usable output'}), so none are shown rather than showing weak ones. What would help: more concrete details about ${name} (prompt answers, what’s in their photos, things they’ve said), the latest messages if the conversation has moved on, or a sentence of guidance about what you want to say.`;
}

export function parseJudge(raw, n) {
  const out = new Array(n).fill(null);
  for (const line of String(raw || '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s*[:.)]\s*(.*)$/);
    if (!m) continue;
    const i = +m[1] - 1;
    if (i < 0 || i >= n) continue;
    const s = /SPECIFIC\s*[=:]\s*(yes|no)/i.exec(m[2]);
    const t = /NATURAL\s*[=:]\s*(yes|no)/i.exec(m[2]);
    if (!s && !t) continue;
    out[i] = { specific: s ? /yes/i.test(s[1]) : true, natural: t ? /yes/i.test(t[1]) : true };
  }
  return out;
}

function voiceNotes(profile) {
  const notes = [];
  const n = X.allSamples(profile).length;
  if (n) notes.push(`${n} of your writing sample${n === 1 ? '' : 's'}`);
  const lim = lengthLimit(profile);
  notes.push(`your length preference (about ${lim} characters)`);
  const r = restrictionIds(profile).length; if (r) notes.push(`your ${r} “never do this” rule${r === 1 ? '' : 's'}`);
  const p = (profile.prefs || []).filter((x) => !x.off).length; if (p) notes.push(`${p} learned preference${p === 1 ? '' : 's'}`);
  return notes;
}

function makeRec({ matchId, batchId, mode, guidance, params, angle, anchors, text, why, specificity, profile }) {
  return {
    id: store.uid(), matchId, batchId, mode, guidance, params, angle,
    anchors: anchors.map((a) => a.text), anchorKinds: anchors.map((a) => a.kind), anchorIds: anchors.map((a) => a.id).filter(Boolean),
    voice: voiceNotes(profile), specificity,
    text, why, versions: [{ text, why, kind: 'original', at: Date.now() }], v: 0,
    createdAt: Date.now(), saved: false, sent: false, copied: false, liked: false, disliked: false, feedback: [],
  };
}

/** Replace one suggestion with a fresh one using the same approach and a different detail. */
export async function regenerateOne(recId, onEvent = () => {}) {
  const old = store.get('rec', recId);
  const siblings = store.all('rec').filter((r) => r.batchId === old.batchId && r.id !== recId && !r.hidden).map((r) => r.text);
  const out = await generateBatch({ matchId: old.matchId, mode: old.mode, guidance: old.guidance, params: old.params || {}, onEvent,
    single: { angle: old.angle, batchId: old.batchId, siblings: [...siblings, old.text], offset: (old.regen || 0) + 1 } });
  if (out.recs.length) {
    const fresh = out.recs[0];
    fresh.createdAt = old.createdAt; fresh.regen = (old.regen || 0) + 1;
    await store.put('rec', fresh);
    await store.put('rec', { ...old, hidden: true, replacedBy: fresh.id });
    return { rec: fresh };
  }
  return { rec: null, explanation: out.explanation };
}

// ---------- enhancement ----------
export async function enhance(recId, { chips = [], text = '', current = null, onStatus = () => {} }) {
  const profile = getProfile();
  const rec = store.get('rec', recId);
  const match = store.get('match', rec.matchId);
  const base = current ?? rec.text;
  const request = [...chips, text.trim()].filter(Boolean).join('. ');
  if (!request) throw new Error('Choose an option or describe how to improve the message.');
  const lc = request.toLowerCase();
  const others = store.all('rec').filter((r) => r.batchId === rec.batchId && r.id !== recId && !r.hidden).sort((a, b) => a.createdAt - b.createdAt).map((r) => r.text);
  const sens = X.contextSensitivity(match, rec.guidance || '');
  const c = qcContext(profile, match, {
    history: historyFor(profile, match, recId).filter((h) => !others.includes(h)), sens,
    allowLevity: /humou?r|funn|playful|flirt|sarcas/i.test(lc),
    noQuestion: /remove (the |any |its |final |last )*question|no question|turn it into an? (interesting )?(observation|statement)/i.test(lc),
    needQuestion: /add a question/i.test(lc),
    minSpecific: 0, maxQuestions: 2,
  });
  c.knowledge += '\n' + request;
  if (/longer|more detail|expand/i.test(lc)) c.limit = Math.round(c.limit * 1.6);
  const wantShorter = /concise|shorter|brief/i.test(lc);
  const mode = modeById(rec.mode);
  let feedback = null, last = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    onStatus(attempt ? 'Rewriting (quality check failed)…' : 'Enhancing…');
    const raw = await llm.complete(X.enhancePrompt({ profile, match, current: base, request, others, objective: `${mode.label}${rec.guidance ? ' — ' + rec.guidance : ''}`, tier: tier(), feedback, maxTokens: llm.promptRoom(220) }), { temperature: 0.75 + attempt * 0.1, max_tokens: 220 });
    const p = parseDraft(raw);
    const res = checkDraft(p.text, c);
    const issues = res.issues.filter((i) => !/did not refer|ignored the detail/.test(i));
    if (T.normalize(res.text) === T.normalize(base)) issues.push('was identical to the message I asked you to change');
    if (wantShorter && res.text.length >= base.length) issues.push('was not shorter than the original');
    last = { text: res.text, why: p.why, issues };
    if (!issues.length) {
      const versions = [...rec.versions];
      if (base !== rec.text) versions.push({ text: base, why: 'Your manual edit', kind: 'edited', at: Date.now() });
      versions.push({ text: res.text, why: p.why, kind: 'enhanced', request, at: Date.now() });
      const next = { ...rec, versions, v: versions.length - 1, text: res.text, why: p.why || rec.why, compare: versions.length - 2 };
      await store.put('rec', next);
      await learnFromRequest(request);
      return { rec: next };
    }
    feedback = issues.slice(0, 2).join(' and ');
  }
  return { rec: null, explanation: `The model’s revisions kept failing quality checks (${last.issues.map((i) => i.replace(/:.*$/, '')).join('; ')}). Your message was left unchanged. Try a simpler or more specific request.` };
}

export async function setVersion(recId, index) {
  const rec = store.get('rec', recId);
  if (!rec.versions[index]) return rec;
  return store.put('rec', { ...rec, v: index, text: rec.versions[index].text, why: rec.versions[index].why || rec.why, compare: null });
}
export async function saveEdit(recId, text) {
  const rec = store.get('rec', recId);
  text = text.trim();
  if (!text || text === rec.text) return rec;
  const versions = [...rec.versions, { text, why: 'Your manual edit', kind: 'edited', at: Date.now() }];
  return store.put('rec', { ...rec, versions, v: versions.length - 1, text, compare: null });
}

// ---------- learning ----------
async function addPref(textValue, source, matchId) {
  if (matchId) {
    const m = store.get('match', matchId);
    m.prefs = m.prefs || [];
    if (!m.prefs.some((p) => p.text === textValue)) { m.prefs.push({ id: store.uid(), text: textValue, source, at: Date.now() }); await store.put('match', m); }
    return;
  }
  const p = getProfile();
  p.prefs = p.prefs || [];
  if (!p.prefs.some((x) => x.text === textValue)) { p.prefs.push({ id: store.uid(), text: textValue, source, at: Date.now() }); await saveProfile(p); }
}
async function addSample(textValue, source) {
  const p = getProfile();
  p.samples = p.samples || [];
  if (p.samples.some((s) => T.normalize(s.text) === T.normalize(textValue))) return;
  p.samples.push({ id: store.uid(), text: textValue, source, createdAt: Date.now() });
  // Keep learned samples bounded; pasted samples are never dropped automatically.
  const learned = p.samples.filter((s) => s.source !== 'pasted');
  if (learned.length > 14) { const drop = learned.sort((a, b) => a.createdAt - b.createdAt)[0]; p.samples = p.samples.filter((s) => s.id !== drop.id); }
  await saveProfile(p);
}

// Enhancement requests that recur are remembered as standing preferences.
async function learnFromRequest(request) {
  const p = getProfile();
  p.requestLog = p.requestLog || {};
  const map = { 'less formal': 'Use more casual, relaxed wording.', 'more concise': 'Keep messages shorter.', 'more playful': 'Lean a little more playful.', 'less enthusiastic': 'Tone down enthusiasm; stay understated.', 'more natural': 'Write the way a person actually texts; nothing polished or essay-like.', 'sound more like me': 'Stay closer to my real writing samples; earlier suggestions drifted from my voice.', 'less predictable': 'Take a more surprising or intriguing angle.', 'less aggressive': 'Be less forward and less intense.' };
  let changed = false;
  for (const [k, pref] of Object.entries(map)) {
    if (request.toLowerCase().includes(k)) {
      p.requestLog[k] = (p.requestLog[k] || 0) + 1; changed = true;
      if (p.requestLog[k] === 3 && !(p.prefs || []).some((x) => x.text === pref)) (p.prefs = p.prefs || []).push({ id: store.uid(), text: pref, source: `You asked for “${k}” three times`, at: Date.now() });
    }
  }
  if (changed) await saveProfile(p);
}

/** Record feedback on a suggestion and turn it into editable preference memory. */
export async function giveFeedback(recId, ids, note = '', scope = 'global') {
  const rec = store.get('rec', recId);
  const matchId = scope === 'match' ? rec.matchId : null;
  for (const id of ids) {
    const f = FEEDBACK.find((x) => x.id === id);
    if (!f) continue;
    if (f.pref) await addPref(f.pref, `Feedback: “${f.label}”`, matchId);
    if (f.kind === 'sample') await addSample(rec.text, 'liked');
    if (f.kind === 'approach') await addPref(`I like the “${ANGLES[rec.angle] ? ANGLES[rec.angle].label.toLowerCase() : rec.angle}” approach; use it more.`, 'Feedback: liked this approach', matchId);
    if (f.kind === 'never') {
      if (matchId) { const m = store.get('match', matchId); m.never = [...(m.never || []), rec.text]; await store.put('match', m); }
      else { const p = getProfile(); p.never = [...(p.never || []), rec.text]; await saveProfile(p); }
    }
  }
  if (note.trim()) await addPref(note.trim(), 'Your written feedback', matchId);
  const negative = ids.some((id) => { const f = FEEDBACK.find((x) => x.id === id); return f && (f.pref || f.kind === 'never'); });
  return store.put('rec', { ...store.get('rec', recId), feedback: [...new Set([...(rec.feedback || []), ...ids])], feedbackNote: note.trim() || rec.feedbackNote, disliked: negative || rec.disliked, liked: !negative && ids.length ? true : rec.liked });
}

/** The user confirms they actually sent this. Only now does it enter the conversation history. */
export async function markSent(recId) {
  const rec = store.get('rec', recId);
  if (rec.sent) return rec;
  const match = store.get('match', rec.matchId);
  match.messages = match.messages || [];
  match.messages.push({ id: store.uid(), who: 'me', text: rec.text, at: Date.now(), source: 'cadence', recId });
  match.lastActivity = Date.now();
  await store.put('match', match);
  await addSample(rec.text, rec.versions[rec.v] && rec.versions[rec.v].kind === 'edited' ? 'edited' : 'sent');
  return store.put('rec', { ...store.get('rec', recId), sent: true, sentAt: Date.now() });
}

// ---------- organising match information ----------
/** Split raw profile text into individual statements (no AI; used immediately on paste/OCR). */
export function splitFacts(text) {
  const out = [];
  for (const line of String(text || '').split(/\n+/)) {
    const t = line.trim().replace(/^[-•*·]\s*/, '');
    if (t.length < 3) continue;
    if (t.length <= 200) out.push(t);
    else out.push(...T.sentences(t).map((s) => s.trim()).filter((s) => s.length > 2));
  }
  return [...new Set(out)];
}

export async function addSource(matchId, { text, kind = 'profile', shotId = null }) {
  const match = store.get('match', matchId);
  const source = { id: store.uid(), kind, text: text.trim(), shotId, at: Date.now() };
  match.sources = [...(match.sources || []), source];
  const existing = new Set((match.facts || []).map((f) => T.normalize(f.text)));
  const add = splitFacts(source.text).filter((t) => !existing.has(T.normalize(t))).map((t) => ({ id: store.uid(), cat: kind === 'photo' ? 'Photos (my description)' : 'Profile', text: t, status: 'confirmed', uses: 0, sourceId: source.id }));
  match.facts = [...(match.facts || []), ...add];
  await store.put('match', match);
  return { source, added: add.length };
}

/** Ask the model to organise everything known into categorised facts. Ungrounded lines are dropped. */
export async function organiseFacts(matchId) {
  const match = store.get('match', matchId);
  const raw = [(match.sources || []).map((s) => s.text).join('\n'), (match.facts || []).filter((f) => !f.sourceId).map((f) => f.text).join('\n')].join('\n').trim();
  if (raw.length < 15) throw new Error('There is not enough profile text to organise yet.');
  const out = await llm.complete(X.extractPrompt(match.name || 'this person', raw), { temperature: 0.2, max_tokens: 420 });
  const src = T.stemSet(raw);
  const facts = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*[-•\d.)]*\s*([A-Za-z ]{3,24}?)\s*\|\s*(.+)$/);
    if (!m) continue;
    let text = m[2].trim().replace(/^["“]|["”]$/g, '');
    let status = 'confirmed';
    if (/^\(?possibl[ey]\)?[:,]?\s*/i.test(text)) { status = 'possible'; text = text.replace(/^\(?possibl[ey]\)?[:,]?\s*/i, ''); }
    const stems = T.contentStems(text).filter((s) => s !== T.stem(match.name || ''));
    if (!stems.length) continue;
    const grounded = stems.filter((s) => src.has(s)).length / stems.length;
    if (grounded < 0.5) continue;            // the model added something the text does not say
    if (grounded < 0.75) status = 'possible';
    const cat = X.FACT_CATEGORIES.find((c) => c.toLowerCase() === m[1].trim().toLowerCase()) || 'Distinctive';
    if (facts.some((f) => T.similarity(f.text, text) > 0.8)) continue;
    facts.push({ id: store.uid(), cat, text: text.charAt(0).toUpperCase() + text.slice(1), status, uses: 0, ai: true });
  }
  if (facts.length < 2) throw new Error('The model could not organise this text reliably. Your original details are unchanged.');
  return facts; // the caller shows these for review before replacing anything
}

export async function updateMemory(matchId) {
  const match = store.get('match', matchId);
  const upto = Math.max(0, match.messages.length - X.RECENT_MESSAGES);
  if (!upto) return match;
  const text = (await llm.complete(X.memoryPrompt(match, upto), { temperature: 0.2, max_tokens: 300 })).trim();
  if (text.length < 20) return match;
  const fresh = store.get('match', matchId);
  fresh.memory = { text, upto, at: Date.now() };
  return store.put('match', fresh);
}

export async function writeVoiceSummary(onToken) {
  const profile = getProfile();
  const text = (await llm.complete(X.voiceSummaryPrompt(profile), { temperature: 0.4, max_tokens: 360, onToken })).trim();
  const p = getProfile();
  p.summary = { text, at: Date.now(), confirmed: null, edited: false };
  return saveProfile(p);
}

export async function consult({ matchId = null, question, onToken }) {
  const profile = getProfile();
  const match = matchId ? store.get('match', matchId) : null;
  const key = matchId || 'general';
  const thread = store.get('consult', key) || { id: key, turns: [] };
  const answer = (await llm.complete(X.consultPrompt({ profile, match, question, tier: tier(), history: thread.turns, stats: match ? statsText(match.messages || [], match.name || 'They') : '', maxTokens: llm.promptRoom(320) }), { temperature: 0.5, max_tokens: 320, onToken })).trim();
  thread.turns.push({ q: question, a: answer, at: Date.now() });
  await store.put('consult', thread);
  return answer;
}
