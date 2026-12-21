// Cadence — the workspace for one person: compose, conversation, profile, ask, history.
import * as store from '../store.js';
import * as llm from '../llm.js';
import * as G from '../generate.js';
import * as X from '../context.js';
import { MODES, modeById, DIFFICULT_KINDS, FLIRT_LEVELS, GAP_OPTIONS } from '../modes.js';
import { commonGround, stats } from '../convo.js';
import { userLifeText } from '../onboarding.js';
import { questions } from '../text.js';
import { h, btn, icon, toast, sheet, textarea, chips, field, empty, confirmDialog, go, ago, initials, clear } from '../ui.js';
import { recCard, modelGate } from './recs.js';
import { VERSION } from '../version.js';
import { openImport, openShot } from './import.js';

export const PLATFORMS = ['Hinge', 'Bumble', 'Tinder', 'Match', 'Facebook Dating', 'Coffee Meets Bagel', 'OkCupid', 'Instagram', 'WhatsApp', 'iMessage', 'Text messages', 'Other'];
export const STAGES = ['Haven’t messaged yet', 'Just matched', 'Early messages', 'Good back-and-forth', 'Talking off the app', 'Planning to meet', 'Met in person', 'Dating', 'Gone quiet', 'Ended'];

const compose = {};   // per-match compose state, kept while the app is open (unsaved work survives navigation)
let job = null;       // the generation currently running: { matchId, status }

export function matchForm(existing, onSaved) {
  const m = existing ? { ...existing } : { name: '', facts: [], sources: [], messages: [] };
  const inp = (key, props = {}) => { const el = h('input', { type: 'text', value: m[key] || '', ...props }); el.addEventListener('input', () => { m[key] = el.value; }); return el; };
  const sel = (key, options) => { const el = h('select', null, h('option', { value: '' }, '—'), options.map((o) => h('option', { value: o, selected: m[key] === o }, o))); el.addEventListener('change', () => { m[key] = el.value; }); return el; };
  const area = (key, placeholder) => { const el = textarea({ placeholder }); el.value = m[key] || ''; el.addEventListener('input', () => { m[key] = el.value; }); return el; };
  const close = sheet({ title: existing ? `Edit ${existing.name || 'match'}` : 'Add a new match', wide: true, body: h('form', { class: 'form', onSubmit: async (e) => {
    e.preventDefault();
    if (!(m.name || '').trim()) return toast('A first name or nickname is all that’s required', 'error');
    m.name = m.name.trim(); m.lastActivity = Date.now();
    const saved = await store.put('match', m);
    close(); toast(existing ? 'Saved' : `${saved.name} added`);
    if (onSaved) onSaved(saved);
  } },
    field('First name or nickname', inp('name', { required: true, autocomplete: 'off', placeholder: 'Required' })),
    h('div', { class: 'grid2' }, field('Age', inp('age', { inputmode: 'numeric', placeholder: 'If known' })), field('Platform', sel('platform', PLATFORMS))),
    h('div', { class: 'grid2' }, field('General location', inp('location', { placeholder: 'City or area' })), field('Date matched', inp('matchedOn', { type: 'date' }))),
    field('Where things stand', sel('stage', STAGES)),
    field('What they say they’re looking for', inp('intentions', { placeholder: 'If their profile says' })),
    field('First impressions', area('impressions', 'What stood out to you?')),
    field('What you’re hoping for with this person', area('objectives', 'For example: “See if the humor holds up in person.”')),
    field('Private notes', area('notes', 'Only you see these. Cadence uses them as context.')),
    h('p', { class: 'muted small' }, 'Everything except the name is optional. You can add their profile and your conversation next.'),
    h('div', { class: 'row end gap' }, btn('Cancel', () => close()), btn(existing ? 'Save' : 'Add match', null, { kind: 'primary', type: 'submit' }))) });
}

export function render(root, [matchId, tab = 'compose']) {
  const match = store.get('match', matchId);
  if (!match) { root.append(empty('That match no longer exists', '', btn('Back to matches', () => go('#matches'), { kind: 'primary' }))); return; }
  const rerender = () => { clear(root); render(root, [matchId, tab]); };
  const sub = [match.platform, match.age && `${match.age}`, match.location, match.stage].filter(Boolean).join(' · ');
  root.append(h('header', { class: 'match-head' },
    h('a', { class: 'icon-btn', href: '#matches', 'aria-label': 'Back to matches' }, icon('left')),
    h('div', { class: 'avatar' }, initials(match.name)),
    h('div', { class: 'grow' }, h('h1', null, match.name), sub ? h('p', { class: 'muted small' }, sub) : null),
    h('button', { class: 'icon-btn', 'aria-label': 'Edit details', onClick: () => matchForm(match, rerender) }, icon('edit'))));
  const tabs = [['compose', 'Compose'], ['conversation', `Conversation${(match.messages || []).length ? ` (${match.messages.length})` : ''}`], ['profile', 'Profile'], ['ask', 'Ask Cadence'], ['history', 'History']];
  root.append(h('nav', { class: 'tabs', 'aria-label': 'Match sections' }, tabs.map(([id, label]) => h('a', { href: `#match/${matchId}/${id}`, class: id === tab ? 'on' : '', 'aria-current': id === tab ? 'page' : null }, label))));
  const pane = h('section', { class: 'pane' });
  root.append(pane);
  ({ compose: composeTab, conversation: conversationTab, profile: profileTab, ask: askTab, history: historyTab }[tab] || composeTab)(pane, match, rerender);
  if (match.lastOpened === undefined || Date.now() - match.lastOpened > 60000) store.put('match', { ...match, lastOpened: Date.now() });
}

// ---------------------------------------------------------------- compose
function composeTab(pane, match) {
  const hasThem = (match.messages || []).some((m) => m.who === 'them');
  const st = (compose[match.id] ||= { mode: hasThem ? 'continue' : 'start', guidance: '', params: {}, shown: [], explanation: '', discarded: [], notes: [] });
  const gate = modelGate();

  const modeGrid = h('div', { class: 'modes', role: 'group', 'aria-label': 'What do you want to do?' }, MODES.map((m) => h('button', { type: 'button', class: 'mode' + (st.mode === m.id ? ' on' : ''), 'aria-pressed': String(st.mode === m.id), onClick: () => { st.mode = m.id; redraw(); } }, icon(m.icon, 18), h('span', null, m.short))));
  const extras = h('div', { class: 'extras' });
  const advice = h('div', { class: 'advice' });
  const status = h('div', { class: 'gen-status', 'aria-live': 'polite' });
  const results = h('div', { class: 'recs' });
  const goBtn = btn('Generate suggestions', generate, { kind: 'primary', icon: 'spark', id: 'generate' });
  const guidance = textarea({ placeholder: 'Optional guidance: anything you want this message to do, mention or avoid.', 'aria-label': 'Guidance', id: 'guidance' });
  guidance.value = st.guidance; guidance.addEventListener('input', () => { st.guidance = guidance.value; drawAdvice(); });

  pane.append(h('h2', { class: 'section-title' }, 'What do you want to do?'), modeGrid, h('p', { class: 'mode-desc muted', id: 'mode-desc' }), extras, guidance, advice, gate,
    h('div', { class: 'row between gap wrap' }, h('span', { class: 'muted small' }, `Using ${(match.facts || []).length} profile detail${(match.facts || []).length === 1 ? '' : 's'} and ${(match.messages || []).length} message${(match.messages || []).length === 1 ? '' : 's'}`), goBtn),
    status, results);

  function drawExtras() {
    clear(extras);
    const m = modeById(st.mode);
    pane.querySelector('#mode-desc').textContent = m.label;
    guidance.placeholder = m.extra === 'required-guidance' ? 'Describe exactly what you’re trying to accomplish. For example: “Acknowledge what she said about her divorce without making it heavy, add a little humor, and move toward what she enjoys doing now.”'
      : m.extra === 'difficult' ? 'Describe the situation in your own words: what happened and what you want to get across.' : 'Optional guidance: anything you want this message to do, mention or avoid.';
    if (m.id === 'flirt') extras.append(field('How forward?', chips(FLIRT_LEVELS, st.params.levels || [], { small: true, onChange: (v) => { st.params.levels = v; } }), 'Choose one or more. Leave empty to follow your My Voice settings.'));
    if (m.extra === 'gap') extras.append(field('How long has it been quiet?', chips(GAP_OPTIONS, st.params.gap ? [st.params.gap] : [], { multi: false, small: true, onChange: (v) => { st.params.gap = v[0] || ''; drawAdvice(); } })));
    if (m.extra === 'difficult') extras.append(field('What kind of conversation?', chips(DIFFICULT_KINDS, st.params.difficult ? [st.params.difficult] : [], { multi: false, small: true, onChange: (v) => { st.params.difficult = v[0] || ''; drawAdvice(); } })));
    if (m.extra === 'date') { const ta = textarea({ placeholder: 'What you did, a moment that stood out, what you talked about, how it ended, and what you’re hoping for next.' }); ta.value = st.params.date || ''; ta.addEventListener('input', () => { st.params.date = ta.value; drawAdvice(); }); extras.append(field('Tell Cadence about the date', ta)); }
    if (m.extra === 'meet') { const ta = textarea({ placeholder: 'Optional: days you’re free, the area, anything you’d like to suggest. Cadence won’t invent these.' }); ta.value = st.params.plan || ''; ta.addEventListener('input', () => { st.params.plan = ta.value; }); extras.append(field('Practical details', ta)); }
  }
  function drawAdvice() {
    clear(advice);
    const pf = G.preflight({ matchId: match.id, mode: st.mode, guidance: st.guidance, params: st.params });
    if (pf.block) advice.append(h('div', { class: 'notice warn' }, icon('info', 18), h('span', null, pf.block)));
    for (const n of pf.need) advice.append(h('div', { class: 'notice' }, icon('info', 18), h('span', null, n),
      /Add (their|something)|Cadence knows/.test(n) ? h('div', { class: 'row gap top' }, btn('Add profile details', () => openImport(match.id, 'profile', () => go(`#match/${match.id}/compose`)), { small: true }), btn('Add conversation', () => openImport(match.id, 'conversation', () => go(`#match/${match.id}/compose`)), { small: true })) : null));
    for (const n of pf.notes) advice.append(h('div', { class: 'notice soft' }, icon('info', 18), h('span', null, n)));
    if (pf.sens === 'heavy' && !pf.block) advice.append(h('div', { class: 'notice soft' }, icon('info', 18), h('span', null, 'Something painful has come up. Suggestions will lead with empathy and leave out humor and flirtation.')));
    goBtn.disabled = !pf.ok || !llm.hasModel() || !!job;
  }
  function drawStatus() {
    clear(status);
    if (job && job.matchId === match.id) status.append(h('span', { class: 'spinner' }), h('span', { class: 'grow' }, job.status || 'Working…'), btn('Cancel', () => llm.cancel(), { small: true }));
    else if (job) status.append(h('span', { class: 'muted' }, 'Cadence is busy with another request…'));
  }
  function drawResults() {
    clear(results);
    st.shown = st.shown.filter((id) => { const r = store.get('rec', id); return r && !r.hidden; });
    if (st.explanation) results.append(h('div', { class: 'notice warn' }, icon('info', 18), h('span', null, st.explanation)));
    if (st.shown.length) results.append(h('h2', { class: 'section-title' }, 'Suggestions'));
    for (const id of st.shown) results.append(recCard(id, { onReplace: (oldId, newId) => { st.shown = st.shown.map((x) => (x === oldId ? newId : x)); drawResults(); } }));
    if (st.discarded.length && st.shown.length) results.append(h('details', { class: 'discarded' }, h('summary', null, `${st.discarded.length} weaker draft${st.discarded.length === 1 ? ' was' : 's were'} held back by quality checks`),
      h('ul', null, st.discarded.map((d) => h('li', null, [...new Set(d.rejected.flatMap((r) => r.issues).map((i) => i.replace(/:.*$/, '')))].join('; '))))));
    if (!st.shown.length && !st.explanation && !job) {
      const prior = store.all('rec').filter((r) => r.matchId === match.id && !r.hidden).length;
      results.append(h('p', { class: 'muted center pad' }, prior ? `${prior} earlier suggestion${prior === 1 ? '' : 's'} for ${match.name} are in History.` : 'Suggestions will appear here, each on its own card.'));
    }
  }
  function redraw() {
    modeGrid.querySelectorAll('.mode').forEach((b, i) => { const on = MODES[i].id === st.mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    drawExtras(); drawAdvice(); drawStatus(); drawResults();
  }

  async function generate() {
    if (job) return;
    job = { matchId: match.id, status: 'Preparing…' };
    st.explanation = ''; st.discarded = []; st.shown = [];
    redraw();
    try {
      const out = await G.generateBatch({ matchId: match.id, mode: st.mode, guidance: st.guidance.trim(), params: { ...st.params }, count: 4, onEvent: (e) => {
        if (e.type === 'status') { job.status = e.text; if (pane.isConnected) drawStatus(); }
        if (e.type === 'rec') { store.put('rec', e.rec).then(() => { st.shown.push(e.rec.id); if (pane.isConnected) drawResults(); }); }
        if (e.type === 'replace') { store.put('rec', e.rec).then(() => { const card = results.querySelector(`[data-rec="${e.rec.id}"]`); if (card && card.redraw) card.redraw(); }); }
        if (e.type === 'remove') { store.del('rec', e.rec.id).then(() => { st.shown = st.shown.filter((x) => x !== e.rec.id); if (pane.isConnected) drawResults(); }); }
      } });
      st.explanation = out.explanation || ''; st.discarded = out.discarded || [];
      st.shown = out.recs.map((r) => r.id);
    } catch (e) {
      if (e instanceof llm.CancelledError) toast('Stopped'); else { st.explanation = `${e.message || String(e)} (Cadence ${VERSION})`; }
    } finally {
      job = null;
      if (pane.isConnected) redraw();
    }
  }
  redraw();
}

// ---------------------------------------------------------------- conversation
function conversationTab(pane, match, rerender) {
  const msgs = match.messages || [];
  const save = async (next) => { const fresh = store.get('match', match.id); fresh.messages = next; if (fresh.memory && fresh.memory.upto > next.length) fresh.memory = null; fresh.lastActivity = Date.now(); await store.put('match', fresh); rerender(); };
  pane.append(h('div', { class: 'row gap wrap' },
    btn('Add screenshots', () => openImport(match.id, 'conversation', rerender), { icon: 'image', kind: 'primary', small: true }),
    btn('Paste conversation', () => openImport(match.id, 'conversation', rerender), { icon: 'chat', small: true }),
    msgs.length ? btn('Reply suggestions', () => go(`#match/${match.id}/compose`), { icon: 'spark', small: true }) : null));
  if (!msgs.length) pane.append(empty('No conversation yet', `Add screenshots or paste your messages with ${match.name}. Cadence reads screenshots on this device, removes overlap between them, and lets you confirm who said what.`));
  const list = h('div', { class: 'thread' });
  msgs.forEach((m, i) => {
    const bubble = h('div', { class: 'msg ' + m.who },
      h('div', { class: 'bubble' }, m.text, m.source === 'cadence' ? h('span', { class: 'via' }, 'sent from a Cadence suggestion') : null),
      h('button', { class: 'icon-btn tiny', 'aria-label': 'Message options', onClick: () => editMessage(m, i) }, icon('edit', 14)));
    list.append(bubble);
  });
  pane.append(list);

  function editMessage(m, i) {
    const ta = textarea({ rows: 3 }); ta.value = m.text;
    let who = m.who;
    const close = sheet({ title: 'Edit message', body: h('div', null,
      chips([['them', match.name || 'Them'], ['me', 'Me']], [who], { multi: false, onChange: (v) => { who = v[0] || who; } }), ta,
      h('div', { class: 'row between gap wrap top' },
        h('div', { class: 'row gap' },
          btn('', async () => { if (i > 0) { const n = [...msgs]; n.splice(i - 1, 0, n.splice(i, 1)[0]); close(); await save(n); } }, { icon: 'arrowup', small: true, aria: 'Move earlier', disabled: i === 0 }),
          btn('', async () => { if (i < msgs.length - 1) { const n = [...msgs]; n.splice(i + 1, 0, n.splice(i, 1)[0]); close(); await save(n); } }, { icon: 'arrowdown', small: true, aria: 'Move later', disabled: i === msgs.length - 1 }),
          btn('Delete', async () => { close(); await save(msgs.filter((x) => x.id !== m.id)); toast('Message deleted'); }, { kind: 'danger', small: true, icon: 'trash' })),
        btn('Save', async () => { const n = msgs.map((x) => (x.id === m.id ? { ...x, text: ta.value.trim() || x.text, who } : x)); close(); await save(n); }, { kind: 'primary', small: true }))) });
  }

  let who = msgs.length && msgs[msgs.length - 1].who === 'them' ? 'me' : 'them';
  const ta = textarea({ placeholder: 'Type a message to add it to the history…', 'aria-label': 'New message' });
  pane.append(h('div', { class: 'composer' },
    chips([['them', `${match.name || 'They'} said`], ['me', 'I said']], [who], { multi: false, small: true, onChange: (v) => { who = v[0] || who; } }),
    h('div', { class: 'row gap' }, ta, btn('Add', async () => { if (!ta.value.trim()) return; await save([...msgs, { id: store.uid(), who, text: ta.value.trim(), at: Date.now(), source: 'typed' }]); }, { kind: 'primary' }))));
  if (msgs.length > 3) pane.append(h('div', { class: 'row end top' }, btn('Delete entire conversation', async () => { if (await confirmDialog(`Delete the whole conversation with ${match.name}?`, { danger: true, confirmLabel: 'Delete conversation', detail: 'Profile details and suggestions are kept.' })) { const fresh = store.get('match', match.id); fresh.messages = []; fresh.memory = null; await store.put('match', fresh); rerender(); } }, { kind: 'danger', small: true, icon: 'trash' })));
  requestAnimationFrame(() => { const last = list.lastElementChild; if (last) last.scrollIntoView({ block: 'nearest' }); });
}

// ---------------------------------------------------------------- profile
function profileTab(pane, match, rerender) {
  const profile = G.getProfile();
  pane.append(h('div', { class: 'row gap wrap' },
    btn('Add screenshots', () => openImport(match.id, 'profile', rerender), { icon: 'image', kind: 'primary', small: true }),
    btn('Paste or type details', () => openImport(match.id, 'profile', rerender), { icon: 'edit', small: true }),
    btn('Describe a photo', () => openImport(match.id, 'photo', rerender), { icon: 'image', small: true }),
    btn('Add one detail', () => factSheet(null), { icon: 'plus', small: true })));

  const facts = match.facts || [];
  if (!facts.length) pane.append(empty(`What do you know about ${match.name}?`, 'Add their bio, prompt answers and what’s in their photos. Specific details are what make a message worth answering.'));
  else {
    const cats = [...new Set(facts.map((f) => f.cat || 'Profile'))];
    pane.append(h('div', { class: 'row between gap wrap top' }, h('h2', { class: 'section-title' }, `What you know (${facts.length})`),
      btn('Organise with AI', organise, { icon: 'spark', small: true, disabled: !llm.hasModel(), title: llm.hasModel() ? '' : 'Install the AI model first' })));
    for (const c of cats) pane.append(h('div', { class: 'fact-group' }, h('h3', null, c), h('ul', { class: 'facts' }, facts.filter((f) => (f.cat || 'Profile') === c).map((f) =>
      h('li', null, h('button', { class: 'fact', onClick: () => factSheet(f) }, h('span', null, f.text), f.status === 'possible' ? h('span', { class: 'badge warn' }, 'Unconfirmed') : null, f.uses ? h('span', { class: 'badge' }, `used ${f.uses}×`) : null))))));
  }

  function factSheet(f) {
    const ta = textarea({ rows: 2, placeholder: 'A single detail, e.g. “Runs a pottery studio on weekends.”' }); ta.value = f ? f.text : '';
    let cat = f ? f.cat : 'Interests', status = f ? f.status : 'confirmed';
    const catSel = h('select', null, [...new Set([...X.FACT_CATEGORIES, 'Profile', 'Photos (my description)', cat])].map((c) => h('option', { value: c, selected: c === cat }, c)));
    catSel.addEventListener('change', () => { cat = catSel.value; });
    const close = sheet({ title: f ? 'Edit detail' : 'Add a detail', body: h('div', null, ta, field('Category', catSel),
      field('How sure is this?', chips([['confirmed', 'They said or showed this'], ['possible', 'My interpretation']], [status], { multi: false, small: true, onChange: (v) => { status = v[0] || status; } })),
      h('div', { class: 'row between gap top' }, f ? btn('Delete', async () => { const m = store.get('match', match.id); m.facts = m.facts.filter((x) => x.id !== f.id); await store.put('match', m); close(); rerender(); }, { kind: 'danger', small: true, icon: 'trash' }) : h('span'),
        btn('Save', async () => { const text = ta.value.trim(); if (!text) return; const m = store.get('match', match.id); m.facts = m.facts || []; if (f) m.facts = m.facts.map((x) => (x.id === f.id ? { ...x, text, cat, status } : x)); else m.facts.push({ id: store.uid(), text, cat, status, uses: 0 }); await store.put('match', m); close(); rerender(); }, { kind: 'primary', small: true }))) });
  }

  async function organise() {
    const body = h('div', null, h('div', { class: 'busy' }, h('span', { class: 'spinner' }), h('p', null, 'Organising on this device…'), btn('Cancel', () => llm.cancel(), { small: true })));
    const close = sheet({ title: 'Organise details', body, wide: true });
    try {
      const proposed = await G.organiseFacts(match.id);
      clear(body);
      body.append(h('p', { class: 'muted' }, 'Review the organised list. Lines the profile text didn’t support were discarded automatically; anything the model inferred is marked unconfirmed. Your original text is kept either way.'),
        h('ul', { class: 'facts review' }, proposed.map((f) => h('li', null, h('span', { class: 'tag' }, f.cat), ' ', f.text, f.status === 'possible' ? h('span', { class: 'badge warn' }, 'Unconfirmed') : null))),
        h('div', { class: 'row end gap top' }, btn('Keep my current list', () => close()), btn('Use this organised list', async () => {
          const m = store.get('match', match.id);
          const manual = (m.facts || []).filter((f) => !f.sourceId && !f.ai);
          m.facts = [...proposed, ...manual];
          await store.put('match', m); close(); rerender(); toast('Details organised');
        }, { kind: 'primary' })));
    } catch (e) { close(); if (!(e instanceof llm.CancelledError)) toast(e.message, 'error'); }
  }

  // Insights from stated information only.
  const ground = commonGround(userLifeText(profile), X.matchKnowledge(match));
  const s = stats(match.messages || []);
  const lastThem = X.lastFrom(match, 'them');
  const openQs = lastThem && s.lastWho === 'them' ? questions(lastThem.text) : [];
  if (ground.length || openQs.length) {
    pane.append(h('h2', { class: 'section-title' }, 'Worth noticing'));
    if (ground.length) pane.append(h('div', { class: 'card' }, h('h3', null, 'Possible common ground'), h('p', { class: 'muted small' }, 'Words that appear both in what you’ve told Cadence about yourself and in what you know about ' + match.name + '.'), h('div', { class: 'chips small static' }, ground.map((g) => h('span', { class: 'chip on' }, g)))));
    if (openQs.length) pane.append(h('div', { class: 'card' }, h('h3', null, `${match.name} asked and is waiting on an answer`), h('ul', null, openQs.map((q) => h('li', null, q)))));
  }

  // Conversation notes (memory)
  if ((match.messages || []).length > X.RECENT_MESSAGES || match.memory) {
    const mem = match.memory;
    pane.append(h('h2', { class: 'section-title' }, 'Notes on the earlier conversation'),
      h('div', { class: 'card' }, mem ? h('pre', { class: 'memory' }, mem.text) : h('p', { class: 'muted' }, 'Not written yet. Cadence writes these automatically before drafting once a conversation is long, so older details aren’t lost.'),
        h('div', { class: 'row gap wrap' },
          btn(mem ? 'Rewrite notes' : 'Write notes now', async () => { try { toast('Writing notes on this device…'); await G.updateMemory(match.id); rerender(); } catch (e) { toast(e.message, 'error'); } }, { small: true, icon: 'refresh', disabled: !llm.hasModel() }),
          mem ? btn('Edit', () => { const ta = textarea({ rows: 8 }); ta.value = mem.text; const close = sheet({ title: 'Edit notes', wide: true, body: h('div', null, ta, h('div', { class: 'row end top' }, btn('Save', async () => { const m = store.get('match', match.id); m.memory = { ...m.memory, text: ta.value }; await store.put('match', m); close(); rerender(); }, { kind: 'primary' }))) }); }, { small: true, icon: 'edit' }) : null,
          mem ? btn('Delete', async () => { const m = store.get('match', match.id); m.memory = null; await store.put('match', m); rerender(); }, { small: true, kind: 'danger', icon: 'trash' }) : null)));
  }

  // About / notes
  const about = [['Looking for', match.intentions], ['First impressions', match.impressions], ['What you’re hoping for', match.objectives], ['Private notes', match.notes], ['Matched', match.matchedOn]].filter(([, v]) => v);
  pane.append(h('h2', { class: 'section-title' }, 'Your notes'), h('div', { class: 'card' }, about.length ? h('dl', { class: 'dl' }, about.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])) : h('p', { class: 'muted' }, 'No notes yet.'), btn('Edit details and notes', () => matchForm(match, rerender), { small: true, icon: 'edit' })));

  // Per-person learned preferences
  const prefs = match.prefs || [];
  const never = match.never || [];
  if (prefs.length || never.length) {
    pane.append(h('h2', { class: 'section-title' }, `What Cadence has learned for ${match.name}`), h('div', { class: 'card' },
      h('ul', { class: 'prefs' }, prefs.map((p) => h('li', null, h('span', { class: 'grow' }, p.text), h('button', { class: 'icon-btn', 'aria-label': 'Forget this', onClick: async () => { const m = store.get('match', match.id); m.prefs = m.prefs.filter((x) => x.id !== p.id); await store.put('match', m); rerender(); } }, icon('trash', 16)))),
        never.map((n, i) => h('li', null, h('span', { class: 'grow' }, 'Never suggest: “' + n + '”'), h('button', { class: 'icon-btn', 'aria-label': 'Forget this', onClick: async () => { const m = store.get('match', match.id); m.never.splice(i, 1); await store.put('match', m); rerender(); } }, icon('trash', 16)))))));
  }

  // Sources and screenshots
  const sources = match.sources || [];
  const shots = store.all('shotmeta').filter((x) => x.matchId === match.id);
  if (sources.length || shots.length) {
    pane.append(h('h2', { class: 'section-title' }, 'Original text and screenshots'));
    if (shots.length) pane.append(h('div', { class: 'row gap wrap' }, shots.map((sh, i) => btn(`${sh.kind === 'conversation' ? 'Conversation' : 'Profile'} screenshot ${i + 1}`, () => openShot(sh.id, rerender), { small: true, icon: 'image' }))));
    for (const src of sources) pane.append(h('details', { class: 'source' }, h('summary', null, `${src.kind === 'photo' ? 'Photo description' : 'Profile text'} · ${ago(src.at)}`), h('pre', null, src.text),
      btn('Delete this text and its details', async () => { const m = store.get('match', match.id); m.sources = m.sources.filter((x) => x.id !== src.id); m.facts = (m.facts || []).filter((f) => f.sourceId !== src.id); await store.put('match', m); rerender(); }, { small: true, kind: 'danger', icon: 'trash' })));
  }

  pane.append(h('div', { class: 'danger-zone' }, btn(`Delete ${match.name} and everything about them`, async () => {
    if (!(await confirmDialog(`Delete ${match.name}?`, { danger: true, confirmLabel: 'Delete everything', detail: 'Their profile, your conversation, screenshots, suggestions and coaching history are removed from this device. This cannot be undone.' }))) return;
    await deleteMatch(match.id); toast(`${match.name} deleted`); go('#matches');
  }, { kind: 'danger', icon: 'trash', small: true })));
}

export async function deleteMatch(id) {
  for (const sh of store.all('shotmeta').filter((x) => x.matchId === id)) { await store.delBlob('shot', sh.id); await store.del('shotmeta', sh.id); }
  await store.delWhere('rec', (r) => r.matchId === id);
  if (store.get('consult', id)) await store.del('consult', id);
  await store.del('match', id);
  delete compose[id];
}

// ---------------------------------------------------------------- ask
export const ASK_SUGGESTIONS = ['What have I overlooked in their profile?', 'Where are we most likely compatible?', 'Which of their replies open the door to something deeper?', 'Am I asking too many questions?', 'Does this conversation look balanced?', 'Am I coming across as too eager?', 'Is there a natural opening for flirtation?', 'Would it be reasonable to suggest meeting?', 'Is there anything I should avoid at this stage?', 'What could I say that shows I was paying attention?'];

export function askPanel(pane, matchId) {
  const key = matchId || 'general';
  const match = matchId ? store.get('match', matchId) : null;
  const thread = h('div', { class: 'ask-thread' });
  const ta = textarea({ placeholder: match ? `Ask about ${match.name} or your conversation…` : 'Ask a general question about dating communication…', 'aria-label': 'Your question' });
  let busy = false;
  const draw = () => {
    clear(thread);
    const turns = (store.get('consult', key) || { turns: [] }).turns;
    if (!turns.length) thread.append(h('p', { class: 'muted' }, 'Cadence answers from what you’ve recorded, points to the specific details it’s relying on, and says so when it’s interpreting rather than observing. It can’t know what another person feels.'));
    for (const t of turns) thread.append(h('div', { class: 'q' }, t.q), h('div', { class: 'a' }, t.a));
  };
  const ask = async (q) => {
    q = (q || ta.value).trim();
    if (!q || busy) return;
    if (!llm.hasModel()) return toast('Install the AI model in Settings first', 'error');
    busy = true; ta.value = '';
    const live = h('div', { class: 'a live' }, h('span', { class: 'spinner' }), ' Thinking on this device…');
    thread.append(h('div', { class: 'q' }, q), live); live.scrollIntoView({ block: 'nearest' });
    try { await G.consult({ matchId, question: q, onToken: (t) => { live.textContent = t; } }); draw(); }
    catch (e) { live.remove(); if (!(e instanceof llm.CancelledError)) toast(e.message, 'error'); }
    finally { busy = false; }
  };
  pane.append(modelGate(), thread,
    h('div', { class: 'chips small scroll' }, (match ? ASK_SUGGESTIONS : ['How do I keep a conversation from turning into an interview?', 'How soon is too soon to suggest meeting?', 'How do I recover from a joke that didn’t land?', 'How do I show interest without overdoing it?']).map((s) => h('button', { class: 'chip', onClick: () => ask(s) }, s))),
    h('div', { class: 'composer row gap' }, ta, btn('Ask', () => ask(), { kind: 'primary' })),
    h('div', { class: 'row end top' }, btn('Clear this chat', async () => { if (store.get('consult', key)) await store.del('consult', key); draw(); }, { small: true, icon: 'trash' })));
  draw();
}
function askTab(pane, match) { askPanel(pane, match.id); }

// ---------------------------------------------------------------- history
function historyTab(pane, match) {
  let filter = 'all';
  const list = h('div', { class: 'recs' });
  const draw = () => {
    clear(list);
    let recs = store.all('rec').filter((r) => r.matchId === match.id && !r.hidden).sort((a, b) => b.createdAt - a.createdAt);
    if (filter === 'saved') recs = recs.filter((r) => r.saved);
    if (filter === 'sent') recs = recs.filter((r) => r.sent);
    if (filter === 'enhanced') recs = recs.filter((r) => r.versions.length > 1);
    if (!recs.length) { list.append(empty('Nothing here yet', filter === 'all' ? 'Every suggestion Cadence makes for this person is kept here, with its versions.' : 'No suggestions match this filter.')); return; }
    let lastBatch = null;
    for (const r of recs) {
      if (r.batchId !== lastBatch) { list.append(h('h3', { class: 'batch-title' }, `${modeById(r.mode).label} · ${ago(r.createdAt)}`)); lastBatch = r.batchId; }
      list.append(recCard(r.id, { onReplace: draw }));
    }
  };
  pane.append(chips([['all', 'All'], ['saved', 'Saved'], ['sent', 'Sent'], ['enhanced', 'Enhanced or edited']], ['all'], { multi: false, small: true, onChange: (v) => { filter = v[0] || 'all'; draw(); } }), list);
  draw();
}
