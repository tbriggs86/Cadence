// Cadence — "Export for Claude": readable Markdown documents of the user's own profile and of
// each match, for uploading to a Claude project. No API keys, passphrases or screenshots.
import { SECTIONS, QUESTION_INDEX } from './onboarding.js';
import { allSamples } from './context.js';
import { modeById } from './modes.js';

const SCALE_WORDS = ['', 'strongly toward', 'toward', 'in the middle between', 'toward', 'strongly toward'];
const today = () => new Date().toISOString().slice(0, 10);
const clean = (t) => String(t || '').replace(/\r/g, '').trim();
const quote = (t) => clean(t).split('\n').map((l) => '> ' + l).join('\n');
export const slug = (s) => clean(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'match';

function answerText(q, a) {
  if (!a) return '';
  if (q.type === 'multi' || q.type === 'single') return (a.sel || []).join(', ');
  if (q.type === 'scale') {
    const v = a.value || 0;
    if (!v) return '';
    if (v === 3) return `In the middle (between “${q.low}” and “${q.high}”)`;
    return `${v}/5, ${SCALE_WORDS[v]} “${v < 3 ? q.low : q.high}”`;
  }
  return clean(a.text);
}

/** The user's own profile as one Markdown document. */
export function myVoiceMarkdown(profile, accountName = '') {
  const L = [];
  L.push(`# My Voice — ${accountName || 'me'}`, '');
  L.push(`Exported from Cadence on ${today()}. This document describes **me, the person sending the messages**. Everything here is about me; nothing here describes any match.`, '');
  if (profile.summary && profile.summary.text && profile.summary.confirmed !== false) {
    L.push('## Summary', '', profile.summary.confirmed ? '_I confirmed this summary is accurate._' : '_Not yet confirmed by me; treat as a draft._', '', clean(profile.summary.text), '');
  }
  for (const s of SECTIONS) {
    if (s.id === 'samples') continue;
    const rows = [];
    for (const q of s.questions) {
      const t = answerText(q, (profile.answers || {})[q.id]);
      if (t) rows.push(q.type === 'text' && t.length > 80 ? `**${q.label}**\n\n${t}` : `- **${q.label}:** ${t}`);
    }
    if (rows.length) L.push(`## ${s.title}`, '', ...rows.map((r) => r + (r.startsWith('**') ? '\n' : '')), '');
  }
  const samples = allSamples(profile);
  if (samples.length) {
    const label = { pasted: 'a message I really wrote', sent: 'a message I sent', edited: 'my edit of a suggestion', liked: 'a suggestion I said sounds like me', scenario: 'how I answered a practice scenario' };
    L.push('## Writing samples (match this voice)', '', 'These show how I actually write: vocabulary, rhythm, length and punctuation. They matter more than any description above. Some were sent to matches, so they may mention those people’s details: those details belong to them, not to me. Copy the style, never the facts.', '');
    for (const s of samples) {
      const scen = s.source === 'scenario' && QUESTION_INDEX.get(s.id) ? ` — scenario: “${QUESTION_INDEX.get(s.id).label}”` : '';
      L.push(`- _${label[s.source] || s.source}${scen}_`, '', quote(s.text).replace(/^/gm, '  '), '');
    }
  }
  const prefs = (profile.prefs || []).filter((p) => !p.off);
  if (prefs.length || (profile.never || []).length) {
    L.push('## Learned preferences', '', 'Rules I have given through feedback on earlier suggestions. Follow them.', '');
    for (const p of prefs) L.push(`- ${clean(p.text)}`);
    for (const n of profile.never || []) L.push(`- Never suggest anything like: “${clean(n)}”`);
    L.push('');
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** One match as a Markdown document. `recs` are Cadence suggestions made for this match. */
export function matchMarkdown(match, recs = []) {
  const name = clean(match.name) || 'Match';
  const L = [];
  L.push(`# Match — ${name}`, '');
  L.push(`Exported from Cadence on ${today()}. Everything in this document is about **${name}** or about our conversation. Details listed here belong to ${name}, never to me.`, '');
  const basics = [['Age', match.age], ['General location', match.location], ['Platform', match.platform], ['Date matched', match.matchedOn], ['Where things stand', match.stage], ['What they say they are looking for', match.intentions]].filter(([, v]) => clean(v));
  if (basics.length) L.push('## Basics', '', ...basics.map(([k, v]) => `- **${k}:** ${clean(v)}`), '');
  const facts = match.facts || [];
  if (facts.length) {
    L.push(`## What I know about ${name}`, '', `_Lines copied from their profile are in their own words, so “I” in them means ${name}, not me. “Unconfirmed” marks my own interpretation rather than something they said or showed._`, '');
    const cats = [...new Set(facts.map((f) => f.cat || 'Profile'))];
    for (const c of cats) {
      L.push(`### ${c}`, '');
      for (const f of facts.filter((x) => (x.cat || 'Profile') === c)) L.push(`- ${clean(f.text)}${f.status === 'possible' ? ' _(unconfirmed)_' : ''}`);
      L.push('');
    }
  }
  const mine = [['First impressions', match.impressions], ['What I’m hoping for with this person', match.objectives], ['My private notes', match.notes]].filter(([, v]) => clean(v));
  if (mine.length) L.push('## My notes', '', ...mine.map(([k, v]) => `**${k}:** ${clean(v)}\n`), '');
  if (match.memory && clean(match.memory.text)) L.push('## Notes on the earlier conversation', '', clean(match.memory.text), '');
  const msgs = match.messages || [];
  if (msgs.length) {
    L.push(`## Our conversation (oldest first, ${msgs.length} messages)`, '');
    for (const m of msgs) L.push(`**${m.who === 'me' ? 'Me' : name}:** ${clean(m.text).replace(/\n+/g, ' / ')}`, '');
  } else L.push('## Our conversation', '', '_No messages recorded yet._', '');
  const liked = recs.filter((r) => !r.hidden && (r.liked || r.saved) && !r.sent);
  if (liked.length) {
    L.push('## Suggestions I liked or saved (not yet sent)', '');
    for (const r of liked) L.push(`- (${modeById(r.mode).label}) ${clean(r.text)}`);
    L.push('');
  }
  const prefs = (match.prefs || []).filter((p) => !p.off);
  if (prefs.length || (match.never || []).length) {
    L.push(`## Preferences for ${name} specifically`, '');
    for (const p of prefs) L.push(`- ${clean(p.text)}`);
    for (const n of match.never || []) L.push(`- Never suggest anything like: “${clean(n)}”`);
    L.push('');
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** All files for a Claude project: [{ name, text }]. */
export function claudeExport({ profile, matches, recs, accountName }) {
  const files = [{ name: 'cadence-my-voice.md', text: myVoiceMarkdown(profile, accountName) }];
  const used = new Set();
  for (const m of matches) {
    let n = `cadence-match-${slug(m.name)}.md`, i = 2;
    while (used.has(n)) n = `cadence-match-${slug(m.name)}-${i++}.md`;
    used.add(n);
    files.push({ name: n, text: matchMarkdown(m, recs.filter((r) => r.matchId === m.id)) });
  }
  return files;
}
