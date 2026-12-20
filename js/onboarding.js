// Cadence — the "My Voice" interview: questions, and how answers become a compact voice card.
import { RESTRICTIONS } from './text.js';

const scale = (id, label, low, high) => ({ id, type: 'scale', label, low, high });
const text = (id, label, placeholder, rows = 3) => ({ id, type: 'text', label, placeholder, rows });

export const SECTIONS = [
  {
    id: 'goals', title: 'What you’re hoping for', intro: 'Choose everything that fits. There are no limits and no wrong answers.',
    questions: [
      { id: 'goals', type: 'multi', label: 'What are you ultimately looking for?', options: ['Long-term committed relationship', 'Marriage', 'Meaningful companionship', 'Casual dating', 'Meeting interesting people', 'Friendship with romantic potential', 'Exploring compatibility', 'Developing a relationship organically', 'Open to different possibilities', 'Still determining what I want'] },
      text('goals_text', 'In your own words (optional)', 'Anything the options above don’t capture…'),
    ],
  },
  {
    id: 'traits', title: 'Who you are', intro: 'Pick as many as genuinely describe you, then add nuance in your own words. The nuance matters most.',
    questions: [
      { id: 'traits', type: 'multi', label: 'Which of these are you?', options: ['Intelligent', 'Intellectual', 'Analytical', 'Thoughtful', 'Inquisitive', 'Adventurous', 'Spontaneous', 'Outgoing', 'Introverted', 'Extroverted', 'Ambiverted', 'Confident', 'Reserved', 'Charismatic', 'Sophisticated', 'Playful', 'Romantic', 'Affectionate', 'Empathetic', 'Compassionate', 'Passionate', 'Ambitious', 'Independent', 'Easygoing', 'Sarcastic', 'Witty', 'Serious', 'Optimistic', 'Pragmatic', 'Philosophical', 'Emotionally expressive', 'Emotionally reserved', 'Direct', 'Diplomatic', 'Mischievous', 'Creative', 'Curious', 'Authentic', 'Family-oriented'] },
      text('traits_text', 'Describe yourself in your own words', 'For example: “I’m outgoing with most people but a little reserved when I first meet someone romantically. Dry, occasionally sarcastic humor…”', 5),
    ],
  },
  {
    id: 'style', title: 'How you write', intro: 'Slide toward whichever end sounds more like your real messages. Leave any in the middle if neither fits.',
    questions: [
      scale('len', 'Message length', 'Short and quick', 'Fuller and detailed'),
      scale('formal', 'Register', 'Casual', 'Formal'),
      scale('vocab', 'Vocabulary', 'Conversational', 'Sophisticated'),
      scale('direct', 'Directness', 'Subtle, indirect', 'Straight to the point'),
      scale('express', 'Emotional expressiveness', 'Reserved', 'Openly expressive'),
      scale('humor', 'Humor', 'Rarely joke', 'Humor in most messages'),
      scale('sarcasm', 'Sarcasm', 'None', 'Frequent'),
      scale('story', 'Storytelling', 'Just the point', 'I tell the story'),
      scale('intellect', 'Ideas and discussion', 'Keep it light', 'Love a real discussion'),
      scale('banter', 'Playful banter', 'Not my thing', 'My default mode'),
      scale('questions', 'How often you ask questions', 'Rarely', 'Almost every message'),
      scale('compliments', 'How often you give compliments', 'Rarely', 'Freely'),
      scale('emoji', 'Emoji', 'Never', 'Often'),
      scale('flirt', 'Flirtation', 'Minimal', 'Forward'),
      scale('romance', 'Romantic expression', 'Understated', 'Openly romantic'),
      scale('pace', 'Pace of getting closer', 'Slow and gradual', 'Quick to move things forward'),
      { id: 'abbr', type: 'single', label: 'Abbreviations (lol, tbh, u)', options: ['Never', 'Occasionally', 'Often'] },
      { id: 'punct', type: 'single', label: 'Punctuation', options: ['Careful and complete', 'Relaxed', 'Minimal'] },
      { id: 'caps', type: 'single', label: 'Capitalization', options: ['Standard', 'Mostly lowercase'] },
      text('style_text', 'Any writing habits the sliders miss? (optional)', 'For example: “I use dashes a lot. I never start with ‘Hey’.”'),
    ],
  },
  {
    id: 'humor', title: 'Humor and flirtation', intro: 'What actually sounds like you when you’re being funny or interested?',
    questions: [
      { id: 'humor_kinds', type: 'multi', label: 'Your kinds of humor and romantic expression', options: ['Dry humor', 'Clever wordplay', 'Intellectual humor', 'Light sarcasm', 'Self-deprecating humor', 'Observational humor', 'Playful teasing', 'Witty banter', 'Subtle flirtation', 'Confident flirtation', 'Romantic compliments', 'Charming and understated', 'Bold and direct', 'Lighthearted mischief', 'Minimal flirtation early on'] },
      { id: 'flirt_when', type: 'single', label: 'When do you usually introduce flirtation?', options: ['From the first message', 'After a few good exchanges', 'Once there is clear mutual interest', 'Mostly in person'] },
      text('humor_text', 'Anything to add? (optional)', 'How far is too far, what you’d never say…'),
    ],
  },
  {
    id: 'life', title: 'Your life', intro: 'All optional. Cadence only ever mentions things about you that you tell it here, so the more real detail, the more it can connect.',
    questions: [
      text('work', 'Work and education', 'What you do, what you studied…', 2),
      text('hobbies', 'Hobbies, fitness, sports, outdoors', '', 2),
      text('travel', 'Travel: places you’ve been or love', '', 2),
      text('taste', 'Food, music, books, films, culture', '', 2),
      text('family', 'Family, children, pets', '', 2),
      text('stories', 'Experiences and accomplishments worth mentioning', '', 2),
      text('weekends', 'A typical weekend, and how you like to socialize', '', 2),
      text('future', 'What you’re working toward or looking forward to', '', 2),
    ],
  },
  {
    id: 'values', title: 'What matters to you', intro: 'Optional, and private to this device.',
    questions: [
      text('attract', 'What you find attractive in someone', '', 2),
      text('important', 'What matters most to you in a relationship', '', 2),
      text('needs', 'How you like to communicate, and what you need emotionally', '', 2),
      text('boundaries', 'Boundaries and dealbreakers', '', 2),
      text('philosophy', 'Your general outlook on life and relationships', '', 2),
    ],
  },
  {
    id: 'samples', title: 'Your real voice', intro: 'This is the most valuable part. Paste messages you have actually sent, and answer a few prompts the way you would really text them.',
    questions: [
      { id: 'pasted', type: 'samples', label: 'Messages you’ve really written', placeholder: 'Paste one message, then add another…' },
      { id: 'sc_firstdate', type: 'scenario', label: 'Someone asks: “So what’s your ideal first date?” What do you text back?' },
      { id: 'sc_compliment', type: 'scenario', label: 'They say: “You have a great smile, by the way.” Your reply?' },
      { id: 'sc_tease', type: 'scenario', label: 'They admit they’ve never seen your favorite film. Tease them.' },
      { id: 'sc_meet', type: 'scenario', label: 'You’d like to meet them. How do you say so?' },
      { id: 'sc_hardday', type: 'scenario', label: 'They tell you they’ve had a genuinely rough day. What do you write?' },
      { id: 'sc_vacation', type: 'scenario', label: 'Tell them about a trip you remember well, as you’d text it.' },
    ],
  },
  {
    id: 'avoid', title: 'What to never do', intro: 'Cadence checks every suggestion against this list before showing it to you.',
    questions: [
      { id: 'restrictions', type: 'multi', label: 'Never write messages with…', options: RESTRICTIONS.map((r) => r.label) },
      text('restrictions_text', 'Other rules (optional)', 'For example: “Never open with ‘Hey’. Don’t mention my job unless asked.”'),
    ],
  },
];

export const QUESTION_INDEX = new Map(SECTIONS.flatMap((s) => s.questions.map((q) => [q.id, q])));

export function emptyProfile() {
  return { id: 'me', answers: {}, samples: [], prefs: [], summary: null, onboarded: false, options: { judge: true } };
}

const sel = (p, id) => (p.answers[id] && p.answers[id].sel) || [];
const txt = (p, id) => ((p.answers[id] && p.answers[id].text) || '').trim();
const val = (p, id) => (p.answers[id] && p.answers[id].value) || 0;

/** Restriction ids chosen by the user. */
export function restrictionIds(profile) {
  const labels = new Set(sel(profile, 'restrictions'));
  return RESTRICTIONS.filter((r) => labels.has(r.label)).map((r) => r.id);
}

const SCALE_PHRASES = {
  len: ['keeps messages short', 'writes fuller, more detailed messages'],
  formal: ['casual register', 'fairly formal register'],
  vocab: ['plain conversational words', 'sophisticated vocabulary'],
  direct: ['subtle and indirect', 'direct and to the point'],
  express: ['emotionally reserved in writing', 'openly expressive'],
  humor: ['rarely jokes', 'uses humor in most messages'],
  sarcasm: ['no sarcasm', 'frequent light sarcasm'],
  story: ['gets to the point', 'likes telling the story'],
  intellect: ['keeps topics light', 'enjoys real discussion of ideas'],
  banter: ['not much banter', 'banter is the default mode'],
  questions: ['rarely asks questions', 'asks questions often'],
  compliments: ['rarely gives compliments', 'gives compliments freely'],
  emoji: ['no emoji', 'uses emoji often'],
  flirt: ['minimal flirtation', 'forward flirtation'],
  romance: ['understated about romance', 'openly romantic'],
  pace: ['prefers a slow, gradual pace', 'likes to move things forward quickly'],
};

/** Plain-language description of the slider answers (only the ones that lean one way). */
export function styleLine(profile) {
  const out = [];
  for (const [id, [lo, hi]] of Object.entries(SCALE_PHRASES)) {
    const v = val(profile, id);
    if (v && v <= 2) out.push((v === 1 ? 'strongly: ' : '') + lo);
    else if (v >= 4) out.push((v === 5 ? 'strongly: ' : '') + hi);
  }
  const abbr = sel(profile, 'abbr')[0]; if (abbr === 'Never') out.push('never uses abbreviations like lol/tbh'); else if (abbr === 'Often') out.push('often uses abbreviations like lol/tbh');
  const punct = sel(profile, 'punct')[0]; if (punct && punct !== 'Relaxed') out.push(punct === 'Minimal' ? 'minimal punctuation' : 'careful, complete punctuation');
  if (sel(profile, 'caps')[0] === 'Mostly lowercase') out.push('types mostly in lowercase');
  return out.join('; ');
}

/** Maximum message length in characters implied by the user's style. */
export function lengthLimit(profile) {
  const v = val(profile, 'len') || 3;
  return [0, 160, 220, 300, 380, 480][v];
}
export const comfort = (profile) => ({ flirt: val(profile, 'flirt') || 3, humor: val(profile, 'humor') || 3, emoji: val(profile, 'emoji') || 2, flirtWhen: sel(profile, 'flirt_when')[0] || '' });

/** Everything the user has said about their own life, for "is this really theirs" checks. */
export function userLifeText(profile) {
  const ids = ['traits_text', 'goals_text', 'style_text', 'humor_text', 'work', 'hobbies', 'travel', 'taste', 'family', 'stories', 'weekends', 'future', 'attract', 'important', 'needs', 'boundaries', 'philosophy'];
  return [...ids.map((id) => txt(profile, id)), ...(profile.samples || []).map((s) => s.text), ...sel(profile, 'traits')].filter(Boolean).join('\n');
}

/** Structured facts for prompts and for the My Voice page. */
export function voiceParts(profile) {
  const life = [['Work/education', 'work'], ['Hobbies', 'hobbies'], ['Travel', 'travel'], ['Tastes', 'taste'], ['Family/pets', 'family'], ['Experiences', 'stories'], ['Weekends', 'weekends'], ['Looking ahead', 'future']]
    .map(([l, id]) => [l, txt(profile, id)]).filter(([, v]) => v);
  const values = [['Finds attractive', 'attract'], ['Values in a relationship', 'important'], ['Communication/emotional needs', 'needs'], ['Boundaries', 'boundaries'], ['Outlook', 'philosophy']]
    .map(([l, id]) => [l, txt(profile, id)]).filter(([, v]) => v);
  return {
    goals: [...sel(profile, 'goals'), txt(profile, 'goals_text')].filter(Boolean),
    traits: sel(profile, 'traits'), traitsText: txt(profile, 'traits_text'),
    style: styleLine(profile), styleText: txt(profile, 'style_text'),
    humor: sel(profile, 'humor_kinds'), humorText: txt(profile, 'humor_text'), flirtWhen: sel(profile, 'flirt_when')[0] || '',
    life, values,
    restrictions: sel(profile, 'restrictions'), restrictionsText: txt(profile, 'restrictions_text'),
  };
}

export function completeness(profile) {
  let answered = 0, total = 0;
  for (const s of SECTIONS) for (const q of s.questions) {
    total++;
    const a = profile.answers[q.id];
    if (q.type === 'samples') { if ((profile.samples || []).some((x) => x.source === 'pasted')) answered++; }
    else if (a && ((a.sel && a.sel.length) || (a.text && a.text.trim()) || a.value)) answered++;
  }
  return { answered, total, ratio: total ? answered / total : 0 };
}
