// Cadence — deterministic text analysis used for quality control.
// None of this generates messages. It checks what the language model wrote.

const STOP = new Set(`a an the and or but if so of to in on at for from with by as is are was were be been being am do does did
have has had having i me my mine we us our you your yours he him his she her hers they them their it its this that these those
what which who whom whose when where why how not no nor too very can could would should will just than then there here about into
over under again once all any both each few more some such only own same s t d ll re ve m dont im ive youre youve thats whats
also really quite pretty much many lot lots got get gets one ones thing things something anything even still ever out up down off
bit little kind sort like` .split(/\s+/));

// Words that express the same underlying idea are folded into one concept so that
// "most memorable place you've traveled" and "which trip do you remember most fondly" compare as equal.
const CONCEPTS = {
  TRAVEL: 'travel trip destination place country visit vacation journey abroad getaway holiday',
  BEST: 'memorable remember stay fond fondly favorite favourite best most unforgettable top longest ideal perfect biggest greatest love',
  FOOD: 'food eat restaurant cuisine meal dish dinner',
  FUN: 'fun hobby pastime freetime',
  FILM: 'movie film show series',
  WORK: 'job work career profession',
  HAPPY: 'happy happiness joy fulfil fulfill',
  WEEKEND: 'weekend saturday sunday',
  DATE: 'date evening night',
  SEEK: 'look seek search want',
  PASSION: 'passion passionate',
};
const CONCEPT_OF = new Map();
for (const [c, words] of Object.entries(CONCEPTS)) for (const w of words.split(' ')) CONCEPT_OF.set(w, c);

export function stem(w) {
  w = w.toLowerCase().replace(/[’']s$/, '').replace(/[’']/g, '');
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es') && !/[aeiou]es$/.test(w.slice(-4))) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ly')) w = w.slice(0, -2);
  if (w.length > 3 && /(.)\1$/.test(w) && !/(ll|ss|ee|oo)$/.test(w)) w = w.slice(0, -1); // travell -> travel
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}
const conceptOf = (s) => CONCEPT_OF.get(s) || CONCEPT_OF.get(s + 'e') || null;

export const words = (text) => (String(text || '').toLowerCase().match(/[a-z0-9][a-z0-9’'-]*/g) || []);

/** Content stems of a text (stopwords removed). */
export function contentStems(text) {
  const out = [];
  for (const w of words(text)) {
    const bare = w.replace(/[’'-]/g, '');
    if (STOP.has(w) || STOP.has(bare) || bare.length < 2) continue;
    out.push(stem(w));
  }
  return out;
}
/** Content set with concept folding, for meaning-level comparison. */
export function conceptSet(text) {
  const set = new Set();
  for (const s of contentStems(text)) set.add(conceptOf(s) || s);
  return set;
}
/** Content set without concept folding, for "does this mention the specific detail" checks. */
export const stemSet = (text) => new Set(contentStems(text));

const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
const overlap = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n; };

function trigrams(text) {
  const s = ' ' + words(text).join(' ') + ' ';
  const set = new Set();
  for (let i = 0; i < s.length - 2; i++) set.add(s.slice(i, i + 3));
  return set;
}
const dice = (a, b) => { if (!a.size || !b.size) return 0; return (2 * overlap(a, b)) / (a.size + b.size); };

export const sentences = (text) => String(text || '').split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
export const questions = (text) => sentences(text).filter((s) => /\?\s*$/.test(s));
export const openingKey = (text) => words(text).slice(0, 3).join(' ');

/**
 * Similarity between two messages, 0..1. Considers wording (character trigrams),
 * meaning (concept-folded content words) and whether they ask the same underlying question.
 */
export function similarity(a, b) {
  const ca = conceptSet(a), cb = conceptSet(b);
  let score = Math.max(dice(trigrams(a), trigrams(b)), jaccard(ca, cb));
  const small = Math.min(ca.size, cb.size);
  if (small >= 3) score = Math.max(score, 0.85 * (overlap(ca, cb) / small));
  // Same underlying question, even if the surrounding words differ.
  for (const qa of questions(a)) for (const qb of questions(b)) {
    const sa = conceptSet(qa), sb = conceptSet(qb);
    if (sa.size >= 2 && sb.size >= 2) score = Math.max(score, jaccard(sa, sb));
  }
  return score;
}

export const SIMILAR_THRESHOLD = 0.6;

/** Find the most similar earlier text. Returns { score, text, reason } or null when under threshold. */
export function findRepeat(text, earlier, threshold = SIMILAR_THRESHOLD) {
  let best = null;
  const open = openingKey(text);
  for (const e of earlier) {
    if (!e) continue;
    const score = similarity(text, e);
    if (score >= threshold && (!best || score > best.score)) best = { score, text: e, reason: 'too similar to an earlier message' };
    else if (!best && open && words(text).length >= 3 && open === openingKey(e)) best = { score: 0.5, text: e, reason: 'starts the same way as an earlier message' };
  }
  return best;
}

// ---------- generic / formulaic detection ----------
const GENERIC = [
  /what (do|did) you (like|love|enjoy) (to do|doing)( for fun| in your (free|spare) time)?/,
  /what(’|'| i)?s? your (favou?rite|ideal|perfect|dream|go-?to|biggest|greatest) [a-z ]{0,24}\?/,
  /how (was|is|has) your (weekend|day|week|night|evening)( going| been)?/,
  /how('|’)?s (it going|your (day|week|weekend|night))/,
  /tell me (more |a (little|bit) (more )?)?about (yourself|you)\b/,
  /what are you (looking|hoping) for/,
  /what makes you (happy|smile|laugh)/,
  /what(’|'| i)?s? something (people|most people|not many people|others) (don(’|')?t|do not|wouldn(’|')?t) know about you/,
  /what(’|'| i)?s? something you(’|')?re (looking forward to|excited about|passionate about)/,
  /what (are|is) your (hobbies|interests|passions?)/,
  /(any|got any) (fun )?plans (for|this) (the )?(weekend|week)/,
  /^(hey|hi|hello)( there)?[,.! ]*(how are you|how(’|')?s it going|what(’|')?s up)/,
  /where (are|have) you (from|traveled|travelled|been)\?/,
];
const AI_TELLS = [
  /i couldn(’|')?t help but notice/, /caught my (eye|attention)/, /i hope this (message )?finds you/, /i must say/,
  /intrigued by your profile/, /your profile (really )?stood out/, /\bdelve\b/, /\btapestry\b/, /as an ai/, /i came across your profile/,
  /seems like (we|you) (have|share) (a lot|so much) in common/, /i(’|')?d love to (hear|know|learn) more about (you|that)\b/, /i(’|')?d love to get to know you/, /^i notice(d)? that you(’|')?re listed as/,
];
const PICKUP = [/are you a [a-z ]+\? because/, /did it hurt when you fell/, /is your (name|dad|father) /, /do you believe in love at first/, /must be (tired|a thief|an angel)/, /on a scale of 1 to 10/];
const CLICHES = [/partner in crime/, /live(,)? laugh(,)? love/, /work hard(,)? play hard/, /good vibes/, /swept? (me|you) off/, /love at first (sight|swipe)/, /the one that got away/, /fluent in sarcasm/, /looking for my (person|other half)/, /netflix and chill/];
const PET_NAMES = /\b(babe|baby|bae|honey|hun|sweetheart|sweetie|darling|cutie|gorgeous|beautiful|handsome|sexy|doll|princess|angel|my love|my dear|dear)\b(?=[,.!?]|\s*$)|^(hey|hi|hello|morning|good morning|night|goodnight),? (babe|baby|bae|honey|hun|sweetheart|sweetie|darling|cutie|gorgeous|beautiful|handsome|sexy|love)\b/im;
const PROFANITY = /\b(fuck\w*|shit\w*|bitch\w*|asshole\w*|damn|goddamn|bastard|crap|dick|piss\w*|wtf|af)\b/i;
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu;
const EMOTICON = /(^|\s)[:;=]-?[)(DPp]+(?=\s|$)/g;

export function isGeneric(text) { const t = text.toLowerCase(); return GENERIC.some((r) => r.test(t)); }
export function aiTell(text) { const t = text.toLowerCase(); const r = AI_TELLS.find((x) => x.test(t)); return r ? (t.match(r) || [''])[0] : null; }

/** How many distinct specific details from `sourceText` (profile facts, recent messages) the message touches. */
export function specificity(text, sourceText) {
  const src = stemSet(sourceText);
  const hits = new Set();
  for (const s of stemSet(text)) if (src.has(s) && s.length > 2) hits.add(s);
  return hits.size;
}

// ---------- sensitive context ----------
const HEAVY = /\b(passed away|pass(ed|ing) of|died|dying|death|funeral|memorial service|grie(f|ving|ve)|bereave\w*|cancer|chemo\w*|hospice|icu\b|miscarr\w*|stillb\w*|suicid\w*|assault\w*|abus(e|ed|ive)|terminal|overdos\w*|dementia|alzheimer\w*|lost my (mom|mum|dad|mother|father|brother|sister|wife|husband|partner|son|daughter|child|baby|best friend|friend|dog|cat|grand\w+)|put (him|her|my (dog|cat)) (down|to sleep)|in the hospital|emergency room|panic attack)\b/i;
const DELICATE = /\b(divorc\w*|separat(ed|ion)|break-?up|broke up|ex-?(wife|husband|girlfriend|boyfriend)|laid off|layoff|got fired|lost my job|unemployed|stress(ed|ful)?|anxi(ous|ety)|depress\w*|lonel(y|iness)|overwhelm\w*|burn(ed|t) out|burnout|rough (day|week|month|year|time|patch)|hard (day|week|month|year|time)|tough (day|week|month|year|time)|struggl\w*|heartbr\w*|therap(y|ist)|custody|sober|sobriety|recover(y|ing)|surgery|diagnos\w*|sick|illness|injur\w*|disappoint\w*|rejected|ghosted)\b/i;
export function sensitivity(text) {
  if (HEAVY.test(text)) return 'heavy';
  if (DELICATE.test(text)) return 'delicate';
  return 'none';
}
const LEVITY = /\b(lol|lmao|haha+|hehe+|jk|just kidding|wink)\b|😉|😏|😂|🤣/i;
const FLIRT = /\b(cute|hot|sexy|gorgeous|beautiful|handsome|attractive|flirt\w*|kiss\w*|date night|take you out|irresistible|charming smile|can(’|')?t stop thinking)\b/i;
export const hasLevity = (t) => LEVITY.test(t);
export const hasFlirt = (t) => FLIRT.test(t);

// ---------- user restrictions ----------
export const RESTRICTIONS = [
  { id: 'emojis', label: 'Excessive emojis' },
  { id: 'pickup', label: 'Corny pickup lines' },
  { id: 'enthusiastic', label: 'Overly enthusiastic language' },
  { id: 'compliments', label: 'Excessive compliments' },
  { id: 'romantic', label: 'Artificially romantic expressions' },
  { id: 'petnames', label: 'Pet names' },
  { id: 'exclaim', label: 'Excessive exclamation points' },
  { id: 'profanity', label: 'Profanity' },
  { id: 'innuendo', label: 'Sexual innuendo' },
  { id: 'familiar', label: 'Overly familiar language' },
  { id: 'formal', label: 'Overly formal language' },
  { id: 'long', label: 'Excessively lengthy messages' },
  { id: 'cliches', label: 'Clichés' },
  { id: 'repetitive', label: 'Repetitive questions' },
  { id: 'ai', label: 'Language that sounds AI-generated' },
];
const INNUENDO = /\b(in bed|naughty|turn(ed|s)? (me|you) on|bedroom|netflix and chill|what are you wearing|come over tonight|spend the night|hook ?up)\b/i;
const GUSH = /\b(amazing|incredible|awesome|absolutely|literally|super|sooo+|so so|omg|obsessed|stunning|wow)\b/gi;

/**
 * Apply the user's "never do this" list. Fixes what can be fixed mechanically (emojis,
 * exclamation marks) and reports the rest so the model can be asked to rewrite.
 */
export function enforceRestrictions(text, restrictions = []) {
  const r = new Set(restrictions);
  const issues = [];
  let t = text;
  if (r.has('emojis')) {
    const n = (t.match(EMOJI) || []).length;
    if (n > 1) { let kept = 0; t = t.replace(EMOJI, (m) => (kept++ === 0 ? m : '')); }
  }
  if (r.has('exclaim')) { let seen = 0; t = t.replace(/!+/g, () => (seen++ === 0 ? '!' : '.')); if ((text.match(/!/g) || []).length > 2) t = t.replace(/!/g, '.'); }
  if (r.has('petnames') && PET_NAMES.test(t)) issues.push('uses a pet name');
  if (r.has('profanity') && PROFANITY.test(t)) issues.push('contains profanity');
  if (r.has('innuendo') && INNUENDO.test(t)) issues.push('contains sexual innuendo');
  if (r.has('pickup') && PICKUP.some((p) => p.test(t.toLowerCase()))) issues.push('reads like a pickup line');
  if (r.has('cliches') && CLICHES.some((p) => p.test(t.toLowerCase()))) issues.push('uses a cliché');
  if (r.has('long') && t.length > 320) issues.push('is too long');
  if (r.has('enthusiastic') && (t.match(GUSH) || []).length >= 3) issues.push('is overly enthusiastic');
  if (r.has('ai') && aiTell(t)) issues.push(`sounds AI-generated ("${aiTell(t)}")`);
  t = t.replace(/\s+([.,!?])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
  return { text: t, issues };
}
export const stripEmoji = (t) => t.replace(EMOJI, '').replace(EMOTICON, '$1').replace(/[ \t]{2,}/g, ' ').trim();

// ---------- attribution ----------
// Flags first-person claims that borrow a detail belonging only to the match.
const CLAIM = /\b(i also|me too|same here|i(’|')?m also|as a fellow|fellow|i(’|')?ve (also |always |actually )?(been|done|had|visited|traveled|travelled|lived|played|run|climbed|read|seen|tried|made|restored|collected|painted)|i (really |totally |absolutely |genuinely |actually |recently |just |also |once |finally )?(love|adore|enjoy|play|collect|paint|garden|restore|run|climb|practice|speak|own|have|grew up|live|work|teach|study|ski|surf|sail|hike|bake|cook|made|make|mix|brew|visited|traveled|travelled|went|won|beat)|my (own |favou?rite )?[a-z]+)\b/i;
export function misattribution(text, matchOnlyStems, userStems) {
  for (const s of sentences(text)) {
    const m = s.match(CLAIM);
    if (!m) continue;
    const tail = s.slice(m.index); // the claim and what follows it in the sentence
    // When the sentence never addresses the other person, the whole remainder is about the
    // sender ("I've been to some amazing places, and Italy takes the top spot"). When it does,
    // only the clause containing the claim is attributed to the sender.
    const addressesThem = /\b(you|your|yours)\b/i.test(s);
    const clause = addressesThem ? tail.split(/[,;—–]| but | though | which | that you | because you /i)[0] : tail;
    for (const st of contentStems(clause)) {
      if (st.length > 3 && matchOnlyStems.has(st) && !userStems.has(st)) return { sentence: s, detail: st };
    }
  }
  return null;
}

// An opening message that asks the other person out before any conversation has happened.
const PREMATURE_ASK = /\b(over|for|grab(bing)?|get) (a )?(coffee|drinks?|dinner|lunch)\b|\b(meet|meeting) (up|in person)\b|\bget to know you better\b|\b(want|like|love) to (go out|take you out|meet)\b/i;
export const asksOutEarly = (t) => PREMATURE_ASK.test(t);

// ---------- misc ----------
export const estimateTokens = (text) => Math.ceil(String(text || '').length / 3.4);
export function clip(text, maxChars) {
  text = String(text || '');
  if (text.length <= maxChars) return text;
  return text.slice(0, Math.max(0, maxChars - 1)).replace(/\s+\S*$/, '') + '…';
}
export const normalize = (t) => words(t).join(' ');
