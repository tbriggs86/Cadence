// Cadence — Home, Matches, Conversation Coach and Saved Messages.
import * as store from '../store.js';
import * as llm from '../llm.js';
import * as G from '../generate.js';
import { completeness } from '../onboarding.js';
import { modeById } from '../modes.js';
import { h, btn, icon, sheet, empty, go, ago, initials, clear, chips } from '../ui.js';
import { matchForm, askPanel } from './match.js';
import { openImport } from './import.js';
import { recCard } from './recs.js';

const sortedMatches = () => store.all('match').sort((a, b) => (b.lastActivity || b.updatedAt || 0) - (a.lastActivity || a.updatedAt || 0));

function matchRow(m) {
  const last = (m.messages || [])[(m.messages || []).length - 1];
  const sub = last ? `${last.who === 'me' ? 'You: ' : ''}${last.text.replace(/\s+/g, ' ').slice(0, 80)}` : (m.facts || []).length ? `${m.facts.length} profile detail${m.facts.length === 1 ? '' : 's'} · no messages yet` : 'Nothing added yet';
  return h('a', { class: 'match-row', href: `#match/${m.id}` }, h('div', { class: 'avatar' }, initials(m.name)),
    h('div', { class: 'grow' }, h('div', { class: 'row between' }, h('strong', null, m.name), h('span', { class: 'muted small' }, ago(m.lastActivity || m.updatedAt))), h('div', { class: 'muted small clamp' }, sub),
      last && last.who === 'them' ? h('span', { class: 'badge accent' }, 'Your turn') : null),
    icon('right', 18));
}

export function pickMatch(title, onPick) {
  const list = sortedMatches();
  if (!list.length) return matchForm(null, (m) => onPick(m));
  const close = sheet({ title, body: h('div', { class: 'list' }, list.map((m) => h('button', { class: 'match-row', onClick: () => { close(); onPick(m); } }, h('div', { class: 'avatar' }, initials(m.name)), h('div', { class: 'grow' }, h('strong', null, m.name)), icon('right', 18))),
    btn('Add a new match', () => { close(); matchForm(null, (m) => onPick(m)); }, { icon: 'plus' })) });
}

export function modelStatusCard() {
  const s = llm.state;
  const m = llm.currentModel();
  const label = s.phase === 'ready' || s.phase === 'generating' ? 'Ready' : s.phase === 'downloading' ? `Downloading ${Math.round(s.progress * 100)}%` : s.phase === 'loading' ? 'Loading…' : s.phase === 'error' ? 'Needs attention' : m ? 'Installed · loads when needed' : 'Not installed';
  return h('a', { class: 'card model-card ' + (m ? s.phase : 'none'), href: '#settings' },
    h('div', { class: 'dot' }), h('div', { class: 'grow' }, h('strong', null, m ? m.name : 'On-device AI model'), h('div', { class: 'muted small' }, m ? `${m.cloud ? (llm.hasModel() ? 'Ready' : 'Needs your Groq key') + ' · runs on Groq’s servers' : label + ' · runs on this device'}` : 'Required before Cadence can write. Tap to set up.')), icon('right', 18));
}

const isIPhone = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform || ''));

/** A one-time welcome for each account that has no AI model yet. */
async function maybeShowModelWelcome(account) {
  const key = 'modelWelcome:' + account.id;
  try { if (await store.device.get(key, false)) return; await store.device.set(key, true); } catch { return; }
  if (document.querySelector('.sheet')) return;
  const close = sheet({ title: 'Welcome to Cadence', body: h('div', null,
    h('p', null, h('strong', null, 'One step before Cadence can write: choose the AI model that writes your suggestions.'), ' Go to ', h('strong', null, 'Settings → AI model'), ' and pick one of these:'),
    h('ul', { class: 'points' },
      h('li', null, icon('spark', 18), h('span', null, h('strong', null, 'High quality (Groq). '), 'The best writing, free with your own Groq key, which takes about five minutes to set up. The text needed for each suggestion is sent to Groq.')),
      h('li', null, icon('lock', 18), h('span', null, h('strong', null, 'On-device. '), 'Free and fully private: nothing leaves your phone. The writing is more basic, and it needs a fairly powerful device.'))),
    isIPhone() ? h('div', { class: 'notice soft' }, icon('info', 18), h('span', null, 'On iPhone, Safari limits how much memory a web app can use, so on-device models usually can’t run. Choose Groq.')) : null,
    h('div', { class: 'row end gap top' }, btn('Later', () => close(), { small: true }), btn('Choose a model', () => { close(); go('#settings'); }, { kind: 'primary' }))) });
}

export function home(root) {
  const account = store.currentAccount();
  const profile = G.getProfile();
  const matches = sortedMatches();
  const recs = store.all('rec').filter((r) => !r.hidden).sort((a, b) => b.createdAt - a.createdAt);
  const saved = recs.filter((r) => r.saved);
  const comp = completeness(profile);
  const hour = new Date().getHours();
  root.append(h('header', { class: 'page-head' }, h('p', { class: 'eyebrow' }, hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'), h('h1', null, account.name)));

  // Step 1 for every new user: choose an AI model. Nothing can be written until they do.
  if (!llm.hasModel()) {
    root.append(h('a', { class: 'card hero', href: '#settings', id: 'choose-model' }, h('p', { class: 'eyebrow light' }, 'Step 1'), h('h2', null, 'Choose your AI model'), h('p', null, 'Cadence can’t write any suggestions until you pick the AI that does the writing. It takes a minute or two.'), h('span', { class: 'btn primary' }, 'Choose a model')));
    maybeShowModelWelcome(account);
  }
  if (!profile.onboarded) root.append(h('a', { class: 'card hero' + (llm.hasModel() ? '' : ' soft'), href: '#voice' }, !llm.hasModel() ? h('p', { class: 'eyebrow light' }, 'Step 2') : null, h('h2', null, 'Teach Cadence your voice'), h('p', null, 'A short interview about how you talk, what you find funny and what you’d never say. It’s what makes suggestions sound like you instead of like an app.'), h('span', { class: 'btn primary' }, comp.answered ? 'Continue the interview' : 'Start the interview')));
  if (llm.hasModel()) root.append(modelStatusCard());

  root.append(h('div', { class: 'quick' },
    h('button', { class: 'quick-btn', onClick: () => matchForm(null, (m) => go(`#match/${m.id}/profile`)) }, icon('plus'), h('span', null, 'Add new match')),
    h('button', { class: 'quick-btn', onClick: () => pickMatch('Whose conversation?', (m) => openImport(m.id, 'conversation', () => go(`#match/${m.id}/compose`))) }, icon('image'), h('span', null, 'Upload conversation')),
    h('button', { class: 'quick-btn', onClick: () => pickMatch('Write to whom?', (m) => go(`#match/${m.id}/compose`)) }, icon('spark'), h('span', null, 'Generate a message')),
    h('button', { class: 'quick-btn', onClick: () => { const active = matches.find((m) => (m.messages || []).length); if (active) go(`#match/${active.id}/compose`); else pickMatch('Continue with whom?', (m) => go(`#match/${m.id}/conversation`)); } }, icon('reply'), h('span', null, 'Continue a conversation'))));

  root.append(h('div', { class: 'row between' }, h('h2', { class: 'section-title' }, 'Recent matches'), matches.length ? h('a', { href: '#matches', class: 'small' }, 'See all') : null));
  if (!matches.length) root.append(empty('No matches yet', 'Add someone you’re talking to, or would like to, and give Cadence their profile to work from.', btn('Add your first match', () => matchForm(null, (m) => go(`#match/${m.id}/profile`)), { kind: 'primary', icon: 'plus' })));
  else root.append(h('div', { class: 'list' }, matches.slice(0, 4).map(matchRow)));

  if (recs.length) {
    root.append(h('h2', { class: 'section-title' }, 'Recent suggestions'));
    root.append(h('div', { class: 'list' }, recs.slice(0, 3).map((r) => { const m = store.get('match', r.matchId); return h('a', { class: 'mini-rec', href: `#match/${r.matchId}/history` }, h('div', { class: 'muted small' }, `${m ? m.name : ''} · ${modeById(r.mode).label} · ${ago(r.createdAt)}`), h('div', { class: 'clamp2' }, r.text)); })));
  }
  root.append(h('div', { class: 'grid2 top' },
    h('a', { class: 'card stat', href: '#saved' }, icon('bookmark'), h('strong', null, String(saved.length)), h('span', { class: 'muted small' }, 'Saved favorites')),
    h('a', { class: 'card stat', href: '#voice' }, icon('wave'), h('strong', null, `${Math.round(comp.ratio * 100)}%`), h('span', { class: 'muted small' }, 'My Voice complete'))));
}

export function matches(root) {
  const list = sortedMatches();
  root.append(h('header', { class: 'page-head row between' }, h('h1', null, 'Matches'), btn('Add', () => matchForm(null, (m) => go(`#match/${m.id}/profile`)), { kind: 'primary', icon: 'plus', small: true })));
  if (!list.length) return root.append(empty('No one here yet', 'Each person gets a private workspace: their profile, your conversation, and every suggestion Cadence has made.', btn('Add a match', () => matchForm(null, (m) => go(`#match/${m.id}/profile`)), { kind: 'primary', icon: 'plus' })));
  const search = h('input', { type: 'search', placeholder: 'Search by name', 'aria-label': 'Search matches' });
  const box = h('div', { class: 'list' });
  const draw = () => { clear(box); const q = search.value.trim().toLowerCase(); list.filter((m) => !q || m.name.toLowerCase().includes(q)).forEach((m) => box.append(matchRow(m))); };
  search.addEventListener('input', draw);
  if (list.length > 5) root.append(search);
  root.append(box); draw();
}

let coachMatch = null;
export function coach(root) {
  const list = sortedMatches();
  root.append(h('header', { class: 'page-head' }, h('h1', null, 'Conversation Coach'), h('p', { class: 'muted' }, 'Ask about a specific person and conversation, or about dating communication in general.')));
  if (coachMatch && !store.get('match', coachMatch)) coachMatch = null;
  const pane = h('div', { class: 'pane' });
  const draw = () => { clear(pane); askPanel(pane, coachMatch); };
  root.append(chips([['', 'General'], ...list.map((m) => [m.id, m.name])], [coachMatch || ''], { multi: false, small: true, onChange: (v) => { coachMatch = v[0] || null; draw(); } }), pane);
  draw();
}

export function saved(root) {
  const recs = store.all('rec').filter((r) => r.saved && !r.hidden).sort((a, b) => b.createdAt - a.createdAt);
  root.append(h('header', { class: 'page-head' }, h('h1', null, 'Saved Messages')));
  if (!recs.length) return root.append(empty('Nothing saved yet', 'Tap Save on any suggestion to keep it here.'));
  const box = h('div', { class: 'recs' });
  const draw = () => { clear(box); store.all('rec').filter((r) => r.saved && !r.hidden).sort((a, b) => b.createdAt - a.createdAt).forEach((r) => box.append(recCard(r.id, { showMatch: true, showTime: true, onReplace: draw }))); };
  root.append(box); draw();
}
