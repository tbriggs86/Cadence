// Cadence — conversation handling without any AI: parsing pasted text, removing overlap
// between screenshots, counting, and plain-rule advice about timing.
import { normalize, questions, similarity, sensitivity, stemSet } from './text.js';

const NOISE = /^(delivered|read|sent|seen|today|yesterday|typing…?|imessage|text message|sms|mms|now|just now|active (now|today|\d+\w* ago)|(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?( \w+ \d+)?( at)?( \d{1,2}:\d{2}( ?[ap]m)?)?|\d{1,2}:\d{2}( ?[ap]m)?|\d{1,2}\/\d{1,2}\/\d{2,4}.*|you matched.*|send a message|type a message|message…?|gif|[^a-z0-9]{0,3})$/i;
const TIME_PREFIX = /^\[?\d{1,2}[:.]\d{2}(:\d{2})?( ?[ap]\.?m\.?)?\]?\s*[-–,]?\s*|^\[?\d{1,2}\/\d{1,2}\/\d{2,4},? \d{1,2}:\d{2}(:\d{2})?( ?[ap]m)?\]?\s*[-–]?\s*/i;

/**
 * Turn pasted conversation text into messages. Recognises "Me:", "You:" and "<Name>:" prefixes
 * and chat-export timestamps. Lines with no speaker continue the previous message. When no
 * speakers are marked at all, messages alternate starting with `firstSpeaker` and the user corrects them.
 */
export function parsePasted(text, matchName = '', firstSpeaker = 'them') {
  const name = matchName.trim().toLowerCase();
  const first = name.split(/\s+/)[0];
  const out = [];
  let anySpeaker = false;
  for (let raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim().replace(TIME_PREFIX, '');
    if (!line || NOISE.test(line)) { if (!line && out.length) out[out.length - 1].closed = true; continue; }
    const m = line.match(/^([A-Za-z][\w .'’-]{0,24}?)\s*[:：]\s+(.*)$/);
    let who = null;
    if (m) {
      const sp = m[1].trim().toLowerCase();
      if (['me', 'i', 'you', 'myself', 'mine'].includes(sp)) who = 'me';
      else if (sp === 'them' || sp === 'her' || sp === 'him' || sp === 'she' || sp === 'he' || (name && (sp === name || sp === first))) who = 'them';
      else if (/^[a-z][a-z .'’-]*$/.test(sp) && sp.split(' ').length <= 2 && m[2].length > 0 && !/^(https?|note|ps|p\.s|update|edit|fyi|also|btw|side note|question|answer|q|a|re)$/i.test(sp)) who = 'them';
      if (who) { line = m[2].trim(); anySpeaker = true; }
    }
    if (who) out.push({ who, text: line, marked: true });
    else if (out.length && !out[out.length - 1].closed && anySpeaker) out[out.length - 1].text += '\n' + line;
    else out.push({ who: null, text: line });
  }
  if (!anySpeaker) {
    let cur = firstSpeaker;
    for (const m of out) { m.who = cur; cur = cur === 'me' ? 'them' : 'me'; }
  } else {
    let cur = firstSpeaker;
    for (const m of out) { if (m.who) cur = m.who; else m.who = cur; }
  }
  return out.map((m) => ({ who: m.who, text: m.text.trim(), guessed: !m.marked })).filter((m) => m.text);
}

/**
 * Group OCR text lines into chat bubbles. `lines` are { text, x0, x1, y0, y1 } in image pixels,
 * top to bottom. Lines that sit close together on the same side form one bubble. Bubbles that
 * start well in from the left edge are the phone owner's (right-hand side); the user reviews
 * every assignment before anything is saved.
 */
export function bubblesFromOcr(lines, imageWidth) {
  const out = [];
  for (const l of lines) {
    const text = l.text.replace(/\s{2,}/g, ' ').trim();
    if (!text || NOISE.test(text) || text.replace(/[^A-Za-z0-9]/g, '').length < 2) continue;
    const who = l.x0 / imageWidth > 0.2 ? 'me' : 'them';
    const height = Math.max(8, l.y1 - l.y0);
    const last = out[out.length - 1];
    if (last && last.who === who && l.y0 - last.y1 < height * 0.8 && Math.abs(l.x0 - last.x0) < imageWidth * 0.05) { last.text += ' ' + text; last.y1 = l.y1; continue; }
    out.push({ who, text, guessed: true, x0: l.x0, y0: l.y0, y1: l.y1 });
  }
  return out.map(({ who, text, guessed }) => ({ who, text, guessed }));
}

/** Remove messages that are already in the history (overlapping screenshots, re-pasted text). */
export function dropOverlap(incoming, existing) {
  const seen = existing.map((m) => ({ who: m.who, n: normalize(m.text), text: m.text }));
  const fresh = [];
  let skipped = 0;
  for (const m of incoming) {
    const n = normalize(m.text);
    const dup = [...seen, ...fresh.map((f) => ({ who: f.who, n: normalize(f.text), text: f.text }))].some((s) =>
      s.n === n || (n.length > 20 && (s.n.includes(n) || n.includes(s.n)) && Math.min(n.length, s.n.length) / Math.max(n.length, s.n.length) > 0.8) || (n.length > 30 && similarity(s.text, m.text) > 0.9));
    if (dup) skipped++; else fresh.push(m);
  }
  return { fresh, skipped };
}

export function stats(messages) {
  const s = { me: { n: 0, chars: 0, q: 0 }, them: { n: 0, chars: 0, q: 0 }, lastWho: null, trailingMine: 0, trailingTheirs: 0 };
  for (const m of messages) { const b = s[m.who]; if (!b) continue; b.n++; b.chars += m.text.length; b.q += questions(m.text).length; }
  if (messages.length) {
    s.lastWho = messages[messages.length - 1].who;
    for (let i = messages.length - 1; i >= 0 && messages[i].who === 'me'; i--) s.trailingMine++;
    for (let i = messages.length - 1; i >= 0 && messages[i].who === 'them'; i--) s.trailingTheirs++;
  }
  s.me.avg = s.me.n ? Math.round(s.me.chars / s.me.n) : 0;
  s.them.avg = s.them.n ? Math.round(s.them.chars / s.them.n) : 0;
  return s;
}
export function statsText(messages, name = 'They') {
  const s = stats(messages);
  if (!messages.length) return '';
  return [
    `Messages: I sent ${s.me.n}, ${name} sent ${s.them.n}.`,
    `Average length: mine ${s.me.avg} characters, ${name}’s ${s.them.avg} characters.`,
    `Questions asked: I asked ${s.me.q}, ${name} asked ${s.them.q}.`,
    `Last message was from ${s.lastWho === 'me' ? 'me' : name}.` + (s.trailingMine > 1 ? ` My last ${s.trailingMine} messages are unanswered.` : ''),
  ].join('\n');
}

const DECLINE = /\b(not interested|no longer interested|not feeling (it|a connection|the spark)|don(’|')?t (think|feel) (we|this|it)|not (a|the right) (match|fit)|wish you (the best|luck|well)|good luck (out there|with)|please (stop|don(’|')?t) (messag|text|contact)|stop (messaging|texting|contacting)|leave me alone|i(’|')?m seeing someone|met someone|taking a break from (dating|the app))\b/i;

/**
 * Plain-rule guidance shown before drafting. Returns { block, notes[] }.
 * block: a reason Cadence will not draft for this objective right now.
 */
export function advise(mode, match, params = {}, sens = 'none') {
  const msgs = match.messages || [];
  const s = stats(msgs);
  const notes = [];
  let block = null;
  const lastThem = [...msgs].reverse().find((m) => m.who === 'them');
  const declined = lastThem && DECLINE.test(lastThem.text);
  const name = match.name || 'they';

  if (declined && !['difficult', 'custom'].includes(mode)) {
    block = `${name}’s last message reads as a clear “no”. The respectful thing is to leave it there, or to send one gracious closing note (use Difficult conversation → Responding to rejection).`;
  }
  if (sens === 'heavy' && (mode === 'flirt' || mode === 'laugh')) {
    block = `${name} has just shared something painful. Cadence won’t draft ${mode === 'flirt' ? 'flirtation' : 'jokes'} in reply to that. Use Continue the conversation for a supportive reply.`;
  }
  if (['continue', 'change', 'reengage', 'call', 'meet'].includes(mode) && !s.them.n) {
    block = block || `There are no messages from ${name} yet. Add the conversation first (paste it or upload a screenshot), or use Start a conversation.`;
  }
  if (mode === 'continue' && s.lastWho === 'me') notes.push(`The last message in the history is yours${s.trailingMine > 1 ? ` (${s.trailingMine} in a row)` : ''}. If ${name} has replied since, add it first so the suggestions answer it.`);
  if (mode === 'reengage') {
    const gap = params.gap || '';
    if (s.trailingMine >= 2) block = block || `Your last ${s.trailingMine} messages have gone unanswered. Sending another is unlikely to help and can feel like pressure. Cadence recommends letting this one rest.`;
    else if (s.lastWho === 'me' && /Less than a day|1–2 days/.test(gap)) notes.push('It has only been a short while since your last message. Waiting a few days usually reads better than a quick follow-up.');
    else if (s.lastWho === 'me' && /Longer than 2 weeks/.test(gap)) notes.push('After more than two weeks of silence a reply is not very likely. One light, no-pressure message is reasonable; after that, let it go.');
    else if (s.lastWho === 'them') notes.push(`The last message was from ${name}, so the ball is with you: a normal reply (Continue the conversation) may be all that’s needed.`);
  }
  if (mode === 'meet' || mode === 'call') {
    if (s.them.n < 4) notes.push(`You’ve only had ${s.them.n} message${s.them.n === 1 ? '' : 's'} from ${name}. Suggesting a ${mode === 'meet' ? 'meeting' : 'call'} may feel early; that’s your call.`);
    if (s.them.n >= 3 && s.them.avg < 25) notes.push(`${name}’s replies have been short (about ${s.them.avg} characters on average). That can mean many things, but it is weak evidence of enthusiasm so far.`);
  }
  if (mode === 'flirt') {
    if (s.them.n < 3) notes.push('There is not much conversation yet to judge whether flirtation would be welcome. The subtler levels are the safer choice.');
    if (sens === 'delicate') notes.push('A sensitive topic came up recently. Consider acknowledging it before changing the mood.');
  }
  if (s.me.q >= 4 && s.me.q >= s.them.q * 3 && s.me.n >= 3) notes.push(`You’ve asked ${s.me.q} questions to ${name}’s ${s.them.q}. Suggestions that share something or make an observation may balance things.`);
  return { block, notes };
}

/** Details both people have mentioned (possible common ground, from stated information only). */
export function commonGround(userText, matchText) {
  const a = stemSet(userText), b = stemSet(matchText);
  const skip = new Set(['time', 'year', 'day', 'good', 'great', 'people', 'person', 'life', 'new', 'love', 'make', 'want', 'know', 'think', 'feel', 'look', 'enjoy', 'find', 'work', 'long', 'someone', 'always', 'never', 'going', 'take', 'come', 'back', 'first', 'last', 'best', 'well', 'way', 'big', 'most', 'place', 'spend', 'favorit', 'interest']);
  return [...a].filter((x) => b.has(x) && x.length > 3 && !skip.has(x)).slice(0, 12);
}

export { sensitivity };
