// Cadence — a single recommendation card. Each card owns its own state so that acting on
// one suggestion (edit, enhance, regenerate, feedback) never disturbs the others.
import * as store from '../store.js';
import * as llm from '../llm.js';
import * as G from '../generate.js';
import { ANGLES, FEEDBACK, QUICK_ENHANCE, modeById } from '../modes.js';
import { h, btn, icon, toast, copyText, chips, textarea, confirmDialog, go, ago } from '../ui.js';

const POSITIVE = ['like_me', 'approach', 'more'];

export function modelGate() {
  if (llm.hasModel()) return null;
  return h('div', { class: 'notice' }, h('strong', null, 'The on-device AI model isn’t installed yet. '),
    'Cadence writes every suggestion with a language model that runs on this device, so nothing can be drafted until one is installed.',
    h('div', { class: 'row gap top' }, btn('Set up the AI model', () => go('#settings'), { kind: 'primary', small: true })));
}

export function recCard(recId, opts = {}) {
  const ui = { editing: false, enhance: false, feedback: null, details: false, versions: false, busy: '', draft: null, chips: [], note: '', fbSel: [], fbNote: '', fbScope: 'global' };
  const root = h('article', { class: 'rec', dataset: { rec: recId } });

  const run = async (label, fn) => {
    if (ui.busy) return;
    ui.busy = label; draw();
    try { await fn(); } catch (e) {
      if (!(e instanceof llm.CancelledError)) toast(e.message || String(e), 'error');
    } finally { ui.busy = ''; if (root.isConnected) draw(); }
  };

  function draw() {
    const rec = store.get('rec', recId);
    if (!rec) { root.remove(); return; }
    const match = store.get('match', rec.matchId);
    const angle = ANGLES[rec.angle] || { label: 'Suggestion' };
    const ver = rec.versions[rec.v] || rec.versions[0];
    const node = h('div', null);

    node.append(h('div', { class: 'rec-head' },
      h('span', { class: 'approach' }, angle.label),
      h('span', { class: 'badges' },
        rec.sent ? h('span', { class: 'badge sent' }, 'Sent') : null,
        rec.saved ? h('span', { class: 'badge' }, 'Saved') : null,
        ver.kind === 'enhanced' ? h('span', { class: 'badge' }, 'Enhanced') : ver.kind === 'edited' ? h('span', { class: 'badge' }, 'Edited') : null,
        opts.showMatch && match ? h('a', { class: 'badge link', href: `#match/${match.id}` }, match.name || 'Match') : null)));

    if (ui.editing) {
      const ta = textarea({ class: 'rec-edit', 'aria-label': 'Edit message' });
      ta.value = ui.draft ?? rec.text;
      ta.addEventListener('input', () => { ui.draft = ta.value; });
      node.append(ta, h('div', { class: 'row gap end' },
        btn('Cancel', () => { ui.editing = false; ui.draft = null; draw(); }, { small: true }),
        btn('Save edit', async () => { await G.saveEdit(recId, ta.value); ui.editing = false; ui.draft = null; draw(); toast('Edit saved'); }, { kind: 'primary', small: true })));
      requestAnimationFrame(() => ta.focus());
    } else {
      node.append(h('p', { class: 'rec-text' }, rec.text));
    }

    if (rec.compare !== null && rec.compare !== undefined && rec.versions[rec.compare] && !ui.editing) {
      node.append(h('div', { class: 'compare' },
        h('div', { class: 'compare-label' }, 'Before this enhancement'),
        h('p', null, rec.versions[rec.compare].text),
        h('div', { class: 'row gap' },
          btn('Keep the new version', async () => { await store.put('rec', { ...store.get('rec', recId), compare: null }); draw(); }, { small: true, kind: 'primary', icon: 'check' }),
          btn('Undo', async () => { await G.setVersion(recId, rec.compare); draw(); toast('Enhancement undone'); }, { small: true }),
          rec.compare !== 0 ? btn('Restore original', async () => { await G.setVersion(recId, 0); draw(); }, { small: true }) : null)));
    }

    if (rec.why) node.append(h('p', { class: 'why' }, h('strong', null, 'Why this could work. '), rec.why));

    const det = h('details', { class: 'ctx', open: ui.details, onToggle: (e) => { ui.details = e.target.open; } },
      h('summary', null, 'Context used'),
      h('ul', null,
        rec.anchors.map((a, i) => h('li', null, h('span', { class: 'tag' }, rec.anchorKinds && rec.anchorKinds[i] === 'message' ? 'Their message' : 'Their profile'), ' “' + (a.length > 180 ? a.slice(0, 180) + '…' : a) + '”')),
        h('li', null, h('span', { class: 'tag' }, 'Objective'), ' ' + modeById(rec.mode).label + (rec.guidance ? ` — “${rec.guidance}”` : '')),
        rec.voice && rec.voice.length ? h('li', null, h('span', { class: 'tag' }, 'Your voice'), ' ' + rec.voice.join(', ')) : null,
        rec.review ? h('li', null, h('span', { class: 'tag' }, 'Second opinion'), ` specific: ${rec.review.specific ? 'yes' : 'no'}, natural: ${rec.review.natural ? 'yes' : 'no'}${rec.review.rewritten ? ' (rewritten after review)' : ''}`) : null,
        h('li', null, h('span', { class: 'tag' }, 'Checks passed'), ' specific to this person, not a repeat, within your rules, no borrowed facts')));
    node.append(det);

    const A = (label, ic, fn, extra = {}) => h('button', { type: 'button', class: 'act' + (extra.on ? ' on' : ''), disabled: !!ui.busy || extra.disabled, onClick: fn, 'aria-pressed': extra.on === undefined ? null : String(!!extra.on) }, icon(ic, 18), h('span', null, label));
    node.append(h('div', { class: 'actions' },
      A('Copy', 'copy', async () => { const ok = await copyText(ui.editing && ui.draft ? ui.draft : rec.text); if (ok) { toast('Copied'); await store.put('rec', { ...store.get('rec', recId), copied: true }); } else toast('Copy failed — select the text manually', 'error'); }),
      A('Edit', 'edit', () => { ui.editing = !ui.editing; draw(); }, { on: ui.editing }),
      A('Enhance', 'spark', () => { ui.enhance = !ui.enhance; ui.feedback = null; draw(); }, { on: ui.enhance }),
      A('Regenerate', 'refresh', () => run('Writing a replacement…', async () => {
        const out = await G.regenerateOne(recId, (e) => { if (e.type === 'status') { ui.busy = e.text; drawStatus(); } });
        if (out.rec) { if (opts.onReplace) opts.onReplace(recId, out.rec.id); toast('Replaced with a new suggestion'); } else toast(out.explanation || 'No better draft was produced.', 'error');
      })),
      A(rec.saved ? 'Saved' : 'Save', 'bookmark', async () => { await store.put('rec', { ...store.get('rec', recId), saved: !rec.saved }); draw(); toast(rec.saved ? 'Removed from saved' : 'Saved'); }, { on: rec.saved }),
      A(rec.sent ? 'Sent' : 'I sent this', 'send', async () => {
        if (rec.sent) return;
        if (!(await confirmDialog('Add this to the conversation as sent?', { confirmLabel: 'Yes, I sent it', detail: 'Cadence only treats a suggestion as sent when you confirm it here. It will be added to your conversation history exactly as shown.' }))) return;
        if (ui.editing && ui.draft) { await G.saveEdit(recId, ui.draft); ui.editing = false; ui.draft = null; }
        await G.markSent(recId); draw(); toast('Added to the conversation'); if (opts.onSent) opts.onSent(recId);
      }, { on: rec.sent, disabled: rec.sent }),
      A('Like', 'up', () => { ui.feedback = ui.feedback === 'up' ? null : 'up'; ui.enhance = false; ui.fbSel = []; draw(); }, { on: rec.liked || ui.feedback === 'up' }),
      A('Dislike', 'down', () => { ui.feedback = ui.feedback === 'down' ? null : 'down'; ui.enhance = false; ui.fbSel = []; draw(); }, { on: rec.disliked || ui.feedback === 'down' })));

    const status = h('div', { class: 'rec-status', 'aria-live': 'polite' });
    node.append(status);
    function drawStatus() { status.replaceChildren(...(ui.busy ? [h('span', { class: 'spinner' }), h('span', null, ui.busy), btn('Cancel', () => llm.cancel(), { small: true })] : [])); }
    root._drawStatus = drawStatus;
    drawStatus();

    if (ui.enhance) {
      const ta = textarea({ placeholder: 'Tell Cadence how to improve this one. For example: “Make it a little more playful and mention her trip to Greece.”', 'aria-label': 'Enhancement instructions' });
      ta.value = ui.note; ta.addEventListener('input', () => { ui.note = ta.value; });
      const picker = chips(QUICK_ENHANCE, ui.chips, { small: true, onChange: (v) => { ui.chips = v; } });
      node.append(h('div', { class: 'panel' },
        h('div', { class: 'panel-title' }, 'Enhance this message'),
        picker, ta,
        h('div', { class: 'row gap end' },
          rec.versions.length > 1 ? btn(ui.versions ? 'Hide versions' : `Versions (${rec.versions.length})`, () => { ui.versions = !ui.versions; draw(); }, { small: true, icon: 'history' }) : null,
          btn('Enhance', () => run('Enhancing…', async () => {
            const out = await G.enhance(recId, { chips: ui.chips, text: ui.note, current: ui.editing && ui.draft ? ui.draft : null, onStatus: (t) => { ui.busy = t; drawStatus(); } });
            if (out.rec) { ui.note = ''; ui.chips = []; ui.editing = false; ui.draft = null; ui.enhance = false; toast('Enhanced. The earlier version is shown for comparison.'); requestAnimationFrame(() => root.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); } else toast(out.explanation, 'error');
          }), { kind: 'primary', small: true, icon: 'spark', disabled: !!ui.busy })),
        ui.versions ? h('ol', { class: 'versions' }, rec.versions.map((v, i) => h('li', { class: i === rec.v ? 'current' : '' },
          h('div', { class: 'v-meta' }, `${i === 0 ? 'Original' : v.kind === 'edited' ? 'Your edit' : 'Enhancement'}${v.request ? ` — “${v.request}”` : ''}`),
          h('p', null, v.text),
          i === rec.v ? h('span', { class: 'badge' }, 'Showing') : btn('Use this version', async () => { await G.setVersion(recId, i); draw(); }, { small: true })))) : null));
    }

    if (ui.feedback) {
      const options = FEEDBACK.filter((f) => (ui.feedback === 'up') === POSITIVE.includes(f.id)).map((f) => [f.id, f.label]);
      const note = textarea({ placeholder: 'Anything else Cadence should remember? (optional)', 'aria-label': 'Feedback' });
      note.value = ui.fbNote; note.addEventListener('input', () => { ui.fbNote = note.value; });
      node.append(h('div', { class: 'panel' },
        h('div', { class: 'panel-title' }, ui.feedback === 'up' ? 'What worked?' : 'What was off?'),
        chips(options, ui.fbSel, { small: true, onChange: (v) => { ui.fbSel = v; } }), note,
        h('div', { class: 'row gap between wrap' },
          chips([['global', 'Remember for everyone'], ['match', `Only for ${match ? match.name || 'this person' : 'this person'}`]], [ui.fbScope], { multi: false, small: true, onChange: (v) => { ui.fbScope = v[0] || 'global'; } }),
          btn('Save feedback', async () => {
            const ids = ui.fbSel.length ? ui.fbSel : [];
            if (!ids.length && !ui.fbNote.trim()) { await store.put('rec', { ...store.get('rec', recId), liked: ui.feedback === 'up', disliked: ui.feedback === 'down' }); }
            else await G.giveFeedback(recId, ids, ui.fbNote, ui.fbScope);
            if (ui.feedback === 'up' && !ids.length) await store.put('rec', { ...store.get('rec', recId), liked: true, disliked: false });
            ui.feedback = null; ui.fbSel = []; ui.fbNote = ''; draw(); toast('Thanks — saved to your preference memory');
          }, { kind: 'primary', small: true }))));
    }
    if (opts.showTime) node.append(h('div', { class: 'rec-time muted' }, ago(rec.createdAt)));
    root.replaceChildren(node);
  }
  draw();
  root.redraw = draw;
  return root;
}
