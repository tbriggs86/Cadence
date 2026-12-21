// Cadence — builds the prompts. Everything the model sees is assembled here from the
// user's own profile, the match's stored details and the conversation, within a size budget
// suited to a small on-device model.
import { clip, contentStems, stemSet, questions, sensitivity, estimateTokens } from './text.js';
import { voiceParts, restrictionIds, lengthLimit } from './onboarding.js';
import { ANGLES, EXAMPLES, modeById } from './modes.js';
import { RESTRICTIONS } from './text.js';

export const RECENT_MESSAGES = 12;

/** Character budgets by model tier. Smaller models and phones get tighter prompts. */
export function budgets(tier, scale = 1) {
  const b = tier === 'phone' ? { voice: 650, samples: 420, match: 650, convo: 900, avoid: 260, example: false }
    : tier === 'cloud' ? { voice: 1000, samples: 650, match: 1000, convo: 1500, avoid: 400, example: true }
    : tier === 'workstation' ? { voice: 1800, samples: 1100, match: 1800, convo: 3200, avoid: 600, example: true }
    : { voice: 1400, samples: 900, match: 1500, convo: 2600, avoid: 500, example: true };
  if (scale === 1) return b;
  const out = { ...b };
  for (const k of ['voice', 'samples', 'match', 'convo', 'avoid']) out[k] = Math.round(b[k] * scale);
  if (scale < 0.8) out.example = false;
  return out;
}

/**
 * Build a prompt, shrinking the context sections until it fits `maxTokens` (estimated
 * conservatively). Used so a phone can run with a small, memory-saving context window.
 */
export function fit(build, maxTokens) {
  let p = '';
  for (const scale of [1, 0.8, 0.65, 0.5, 0.38]) {
    p = build(scale);
    if (!maxTokens || estimateTokens(p) <= maxTokens) return p;
  }
  return p;
}

const SAMPLE_RANK = { sent: 0, edited: 1, liked: 2, pasted: 3, scenario: 4 };
export function allSamples(profile) {
  const out = (profile.samples || []).map((s) => ({ ...s }));
  for (const [id, a] of Object.entries(profile.answers || {})) if (id.startsWith('sc_') && a.text && a.text.trim()) out.push({ id, text: a.text.trim(), source: 'scenario', createdAt: 0 });
  return out.sort((a, b) => (SAMPLE_RANK[a.source] ?? 9) - (SAMPLE_RANK[b.source] ?? 9) || (b.createdAt || 0) - (a.createdAt || 0));
}

export function voiceCard(profile, max) {
  const v = voiceParts(profile);
  const lines = [];
  if (v.traits.length || v.traitsText) lines.push('Personality: ' + [v.traits.slice(0, 12).join(', '), v.traitsText].filter(Boolean).join('. '));
  if (v.style || v.styleText) lines.push('How I write: ' + [v.style, v.styleText].filter(Boolean).join('. '));
  if (v.humor.length || v.humorText) lines.push('Humor and flirtation: ' + [v.humor.join(', '), v.flirtWhen && 'flirts ' + v.flirtWhen.toLowerCase(), v.humorText].filter(Boolean).join('. '));
  if (v.goals.length) lines.push('Looking for: ' + v.goals.join(', '));
  if (v.life.length) lines.push('Facts about me (the only personal facts you may use): ' + v.life.map(([l, t]) => `${l}: ${t}`).join(' | '));
  if (v.values.length) lines.push('What matters to me: ' + v.values.map(([l, t]) => `${l}: ${t}`).join(' | '));
  if (profile.summary && profile.summary.text && profile.summary.confirmed) lines.push('Summary I approved: ' + profile.summary.text);
  if (!lines.length) return '(I have not described myself yet. Write in a neutral, natural, understated voice and do not state any personal facts about me.)';
  return clip(lines.join('\n'), max);
}

export function samplesBlock(profile, max) {
  const out = [];
  let used = 0;
  for (const s of allSamples(profile)) {
    const t = '- ' + clip(s.text.replace(/\s+/g, ' '), 220);
    if (used + t.length > max) break;
    out.push(t); used += t.length;
  }
  return out.join('\n');
}

export function restrictionLines(profile) {
  const ids = new Set(restrictionIds(profile));
  const out = RESTRICTIONS.filter((r) => ids.has(r.id)).map((r) => r.label.toLowerCase());
  const extra = voiceParts(profile).restrictionsText;
  return { list: out, extra };
}

export function prefLines(profile, match) {
  const g = (profile.prefs || []).filter((p) => !p.off).map((p) => p.text);
  const m = ((match && match.prefs) || []).filter((p) => !p.off).map((p) => p.text);
  return [...g.slice(-8), ...m.slice(-6).map((t) => `(for this person) ${t}`)];
}

export function matchHeader(match) {
  const bits = [];
  if (match.age) bits.push(`age ${match.age}`);
  if (match.location) bits.push(match.location);
  if (match.platform) bits.push(`we matched on ${match.platform}`);
  if (match.intentions) bits.push(`says they want: ${match.intentions}`);
  if (match.stage) bits.push(`stage: ${match.stage}`);
  return bits.join('; ');
}

/** Facts ordered so the anchors for this draft come first and the rest fill remaining space. */
export function matchCard(match, max, anchorIds = []) {
  const facts = [...(match.facts || [])];
  const first = facts.filter((f) => anchorIds.includes(f.id));
  const rest = facts.filter((f) => !anchorIds.includes(f.id)).sort((a, b) => (a.status === 'possible') - (b.status === 'possible'));
  const lines = [];
  let used = 0;
  for (const f of [...first, ...rest]) {
    const t = `- ${f.status === 'possible' ? '(unconfirmed) ' : ''}${clip(f.text, 200)}`;
    if (used + t.length > max) break;
    lines.push(t); used += t.length;
  }
  if (match.notes && used + 40 < max) lines.push('My private notes: ' + clip(match.notes, Math.min(300, max - used)));
  return lines.join('\n') || '(nothing recorded yet)';
}

export function convoBlock(match, max) {
  const msgs = match.messages || [];
  if (!msgs.length) return '';
  const name = (match.name || 'THEM').toUpperCase();
  const parts = [];
  let budget = max;
  if (match.memory && match.memory.text && msgs.length > RECENT_MESSAGES) {
    const mem = clip(match.memory.text, Math.floor(max * 0.4));
    parts.push('Earlier in our conversation (notes):\n' + mem);
    budget -= mem.length;
  }
  const recent = [];
  for (let i = msgs.length - 1; i >= 0 && recent.length < RECENT_MESSAGES; i--) {
    const m = msgs[i];
    const line = `${m.who === 'me' ? 'ME' : name}: ${clip(m.text.replace(/\s+/g, ' '), i === msgs.length - 1 ? 500 : 260)}`;
    if (budget - line.length < 0 && recent.length >= 2) break;
    recent.unshift(line); budget -= line.length;
  }
  parts.push('Most recent messages (oldest first):\n' + recent.join('\n'));
  return parts.join('\n\n');
}

export function lastFrom(match, who) {
  const msgs = match.messages || [];
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].who === who) return msgs[i];
  return null;
}

/** Sensitivity of the recent context: what they last said plus the user's own guidance. */
export function contextSensitivity(match, guidance = '') {
  const recent = (match.messages || []).slice(-4).filter((m) => m.who === 'them').map((m) => m.text).join('\n');
  const a = sensitivity(recent);
  const b = sensitivity(guidance);
  if (a === 'heavy' || b === 'heavy') return 'heavy';
  if (a === 'delicate' || b === 'delicate') return 'delicate';
  return 'none';
}

export function pickExample(angle, modeId) {
  const scored = EXAMPLES.map((e, i) => ({ e, s: (e.tags.includes(angle) ? 2 : 0) + (e.tags.includes(modeId) ? 1 : 0), i }));
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored[0].s > 0 ? scored[0].e : null;
}

/** Everything known about the match as one text, for specificity and attribution checks. */
export function matchKnowledge(match) {
  return [(match.facts || []).map((f) => f.text).join('\n'), (match.sources || []).map((s) => s.text).join('\n'), (match.messages || []).filter((m) => m.who === 'them').map((m) => m.text).join('\n'), match.notes || '', match.impressions || ''].join('\n');
}
export const matchStems = (match) => stemSet(matchKnowledge(match));

export function askedQuestions(match) {
  return (match.messages || []).filter((m) => m.who === 'me').flatMap((m) => questions(m.text));
}

/**
 * The drafting prompt for a single message.
 * d: { profile, match, mode, angle, anchors:[{id?, text}], guidance, params, avoid:[text], tier, feedback, sens }
 */
export function draftPrompt(d) {
  if (d.maxTokens && !d.scale) return fit((scale) => draftPrompt({ ...d, scale, maxTokens: 0 }), d.maxTokens);
  const b = budgets(d.tier, d.scale || 1);
  const name = d.match.name || 'my match';
  const mode = modeById(d.mode);
  const angle = ANGLES[d.angle] || ANGLES.natural;
  const limit = lengthLimit(d.profile);
  const { list: never, extra: neverExtra } = restrictionLines(d.profile);
  const prefs = prefLines(d.profile, d.match);
  const samples = samplesBlock(d.profile, b.samples);
  const convo = convoBlock(d.match, b.convo);
  const header = matchHeader(d.match);
  const P = [];

  P.push(`You draft ONE message for a dating conversation. I am the sender. ${name} is the recipient. Write it exactly as I would text it: first person, my voice, ready to send.`);
  P.push(`ABOUT ME (the sender)\n${voiceCard(d.profile, b.voice)}`);
  if (samples) P.push(`MESSAGES I HAVE REALLY WRITTEN (match this voice: vocabulary, rhythm, length, punctuation)\n${samples}`);
  if (prefs.length) P.push(`WHAT I HAVE TOLD YOU ABOUT PAST SUGGESTIONS\n${prefs.map((p) => '- ' + p).join('\n')}`);
  P.push(`ABOUT ${name.toUpperCase()} (the recipient). These details belong to ${name}, never to me.${header ? '\n' + header : ''}\n${matchCard(d.match, b.match, d.anchors.map((a) => a.id).filter(Boolean))}`);
  if (convo) P.push(`OUR CONVERSATION\n${convo}`);

  let task = mode.task.replaceAll('{name}', name).replace('{difficult}', (d.params && d.params.difficult) || 'see my guidance');
  const T = [`TASK\n${task}`, `Approach: ${angle.label}. ${angle.how}`];
  if (d.anchors.length) T.push(`Build the message around ${d.anchors.length > 1 ? 'these details' : 'this detail'}: ${d.anchors.map((a) => `“${clip(a.text, 220)}”`).join(' and ')}`);
  if (d.params && d.params.gap) T.push(`Time since the last message: ${d.params.gap}.`);
  if (d.params && d.params.date) T.push(`What happened on the date (my account): ${clip(d.params.date, 700)}`);
  if (d.params && d.params.plan) T.push(`Practical details for meeting (use only these): ${clip(d.params.plan, 300)}`);
  if (d.guidance) T.push(`My guidance for this message (follow it closely): ${clip(d.guidance, 700)}`);
  if (d.sens === 'heavy') T.push(`${name} has shared something painful. Lead with empathy. No jokes, no flirting, no advice, no silver linings, and do not change the subject.`);
  else if (d.sens === 'delicate') T.push('There is a sensitive subject in play. Be considerate; keep any lightness gentle and only if my guidance asks for it.');
  P.push(T.join('\n'));

  const R = [
    `Use only facts given above. Never invent anything about me or ${name}: no experiences, places, plans, availability or shared history that is not stated.`,
    `Never present ${name}’s interests or experiences as mine. Mention something about me only if it appears under ABOUT ME.`,
    'The message must depend on a specific detail. If it could be sent to anyone else unchanged, it has failed.',
    'No greeting formulas, no “I noticed your profile”, no stock questions (favorite X, what do you do for fun, how was your weekend, tell me about yourself).',
    `One idea only. At most ${limit} characters. At most one question${d.angle === 'statement' ? '; for this draft, no question at all' : '; a statement that invites a reply is just as good'}.`,
    'Plain text. No quotation marks around the message, no hashtags, no sign-off.',
  ];
  if (never.length) R.push('Never use: ' + never.join(', ') + '.');
  if (neverExtra) R.push('My own rules: ' + clip(neverExtra, 300));
  if (d.avoid && d.avoid.length) {
    let used = 0; const keep = [];
    for (const a of d.avoid) { const t = clip(a.replace(/\s+/g, ' '), 110); if (used + t.length > b.avoid) break; keep.push(t); used += t.length; }
    if (keep.length) R.push('Already used with this person. Do not repeat these ideas, questions or openings:\n' + keep.map((k) => '  • ' + k).join('\n'));
  }
  P.push('RULES\n' + R.map((r) => '- ' + r).join('\n'));

  const ex = b.example && pickExample(d.angle, d.mode);
  if (ex) P.push(`ILLUSTRATION OF THE THINKING (about a different person; never reuse its wording or its idea)\nDetail: ${ex.detail}\nWeak: ${ex.weak}\nStrong: ${ex.strong}`);
  if (d.feedback) P.push(`YOUR PREVIOUS DRAFT WAS REJECTED\nIt ${d.feedback}. Write a clearly different draft that fixes this.`);
  P.push('Reply in exactly this format and nothing else:\nMESSAGE: <the message>\nWHY: <one sentence: which detail it uses and what kind of reply it invites>');
  return P.join('\n\n');
}

export function enhancePrompt(d) {
  if (d.maxTokens && !d.scale) return fit((scale) => enhancePrompt({ ...d, scale, maxTokens: 0 }), d.maxTokens);
  const b = budgets(d.tier, d.scale || 1);
  const name = d.match ? d.match.name || 'my match' : 'my match';
  const { list: never, extra: neverExtra } = restrictionLines(d.profile);
  const P = [];
  P.push(`You revise ONE dating message that I will send to ${name}. Keep it in my voice and keep what already works.`);
  P.push(`ABOUT ME (the sender)\n${voiceCard(d.profile, Math.floor(b.voice * 0.8))}`);
  const samples = samplesBlock(d.profile, Math.floor(b.samples * 0.7));
  if (samples) P.push(`MESSAGES I HAVE REALLY WRITTEN\n${samples}`);
  if (d.match) {
    P.push(`ABOUT ${name.toUpperCase()} (the recipient). These details belong to ${name}, never to me.\n${matchCard(d.match, Math.floor(b.match * 0.8))}`);
    const convo = convoBlock(d.match, Math.floor(b.convo * 0.6));
    if (convo) P.push(`OUR CONVERSATION\n${convo}`);
  }
  if (d.objective) P.push(`WHAT THE MESSAGE IS FOR\n${d.objective}`);
  P.push(`CURRENT MESSAGE\n${d.current}`);
  if (d.others && d.others.length) P.push('OTHER SUGGESTIONS ON MY SCREEN (use only if my request refers to them)\n' + d.others.map((o, i) => `${i + 1}. ${clip(o, 260)}`).join('\n'));
  P.push(`MY REVISION REQUEST\n${d.request}`);
  const R = [
    'Make the changes I asked for and nothing unrelated.',
    `Use only facts given above. Never invent anything about me or ${name}. Never present ${name}’s interests as mine.`,
    `At most ${lengthLimit(d.profile)} characters unless my request asks for longer. Plain text, no quotation marks.`,
  ];
  if (never.length) R.push('Never use: ' + never.join(', ') + '.');
  if (neverExtra) R.push('My own rules: ' + clip(neverExtra, 300));
  P.push('RULES\n' + R.map((r) => '- ' + r).join('\n'));
  if (d.feedback) P.push(`YOUR PREVIOUS REVISION WAS REJECTED\nIt ${d.feedback}. Try again.`);
  P.push('Reply in exactly this format and nothing else:\nMESSAGE: <the revised message>\nWHY: <one sentence: what you changed>');
  return P.join('\n\n');
}

export function judgePrompt(match, drafts) {
  const name = match.name || 'the recipient';
  return [
    `You are a strict reviewer of draft dating messages written to ${name}.`,
    `Known details about ${name}:\n${matchCard(match, 900)}`,
    convoBlock(match, 700) ? `Conversation:\n${convoBlock(match, 700)}` : '',
    'For each draft decide:\nSPECIFIC = yes only if the draft clearly depends on a detail above; no if it could be sent unchanged to many other people.\nNATURAL = yes only if a real person would plausibly text it; no if it is stiff, gushing or essay-like.',
    'Drafts:\n' + drafts.map((t, i) => `${i + 1}. ${t.replace(/\s+/g, ' ')}`).join('\n'),
    `Reply with exactly ${drafts.length} lines in this format and nothing else:\n1: SPECIFIC=yes NATURAL=yes`,
  ].filter(Boolean).join('\n\n');
}

export const FACT_CATEGORIES = ['Background', 'Career', 'Hobbies', 'Travel', 'Family', 'Pets', 'Lifestyle', 'Interests', 'Humor', 'Values', 'Intentions', 'Preferences', 'Experiences', 'Distinctive'];

export function extractPrompt(name, text) {
  return [
    `Below is text from ${name}’s dating profile (bio, prompt answers) and possibly my notes about their photos. List the distinct facts about ${name}.`,
    `One fact per line in this format:\nCATEGORY | fact\nCategories: ${FACT_CATEGORIES.join(', ')}.`,
    `Rules:\n- Only what the text states. Do not add anything.\n- Each fact is one short sentence about ${name}.\n- If something is your interpretation rather than stated, begin the fact with (possibly).\n- Nothing about physical appearance. No guesses about personality from photos.\n- At most 14 lines. No other text.`,
    `TEXT:\n${clip(text, 3200)}`,
  ].join('\n\n');
}

export function memoryPrompt(match, upto) {
  const name = match.name || 'THEM';
  const lines = match.messages.slice(0, upto).map((m) => `${m.who === 'me' ? 'ME' : name.toUpperCase()}: ${clip(m.text.replace(/\s+/g, ' '), 300)}`).join('\n');
  return [
    `Make brief notes on this dating conversation between ME and ${name}, so the important details are not forgotten later.`,
    `Use these headings, each followed by short phrases:\nTOPICS COVERED:\n${name.toUpperCase()} TOLD ME:\nI TOLD ${name.toUpperCase()}:\nQUESTIONS I ALREADY ASKED:\nJOKES AND RUNNING REFERENCES:\nWHAT GOT LONG, ENGAGED REPLIES:\nWHAT GOT SHORT REPLIES:\nTHREADS WORTH RETURNING TO:`,
    'Only what is in the conversation. No interpretation of feelings. At most 170 words.',
    `CONVERSATION:\n${clip(lines, 7000)}`,
  ].join('\n\n');
}

export function voiceSummaryPrompt(profile) {
  const samples = samplesBlock(profile, 1200);
  return [
    'Write a short profile of how I communicate, addressed to me as “you”. It will be shown to me so I can confirm it is accurate.',
    `WHAT I TOLD YOU\n${voiceCard({ ...profile, summary: null }, 2600)}`,
    samples ? `MESSAGES I HAVE REALLY WRITTEN\n${samples}` : '',
    'Use these headings, one or two sentences each: Personality. How you write. Humor and flirtation. What you’re looking for. Strengths in conversation. Boundaries.\nUse only what is given; where I gave nothing for a heading, write “Not enough information yet.” Describe what the writing samples show about word choice, rhythm and punctuation. 120 to 190 words. No flattery.',
  ].filter(Boolean).join('\n\n');
}

export function consultPrompt({ profile, match, question, stats, history, tier, maxTokens, scale }) {
  if (maxTokens && !scale) return fit((sc) => consultPrompt({ profile, match, question, stats, history, tier, scale: sc }), maxTokens);
  const b = budgets(tier, scale || 1);
  const name = match ? match.name || 'my match' : null;
  const P = ['You are Cadence, a thoughtful, candid dating-communication coach. Answer my question.'];
  P.push(`ABOUT ME\n${voiceCard(profile, Math.floor(b.voice * 0.7))}`);
  if (match) {
    P.push(`ABOUT ${name.toUpperCase()}\n${matchHeader(match)}\n${matchCard(match, b.match)}`);
    const convo = convoBlock(match, b.convo);
    if (convo) P.push(`OUR CONVERSATION\n${convo}`);
    if (stats) P.push(`MEASURED FACTS ABOUT THE CONVERSATION (counted, reliable)\n${stats}`);
  }
  if (history && history.length) P.push('EARLIER IN THIS COACHING CHAT\n' + history.slice(-3).map((h) => `Q: ${clip(h.q, 200)}\nA: ${clip(h.a, 400)}`).join('\n'));
  P.push(`MY QUESTION\n${clip(question, 600)}`);
  P.push(`RULES\n- Ground every observation in a specific detail above and say which one.\n- You cannot know what ${name || 'another person'} feels, wants or intends. When you interpret, say it is an interpretation and give more than one plausible reading.\n- Do not invent facts. If the information above is not enough to answer, say what is missing.\n- Respect both people’s boundaries and stated intentions. Never suggest pressure, deception or manipulation.\n- Be direct and practical. Under 170 words. Plain text.`);
  return P.join('\n\n');
}

export { contentStems };
