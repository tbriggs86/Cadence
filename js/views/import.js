// Cadence — bringing information in: screenshots (read on-device), pasted text, typed notes.
// Nothing is saved until the user has reviewed what was extracted.
import * as store from '../store.js';
import * as G from '../generate.js';
import { parsePasted, bubblesFromOcr, dropOverlap } from '../convo.js';
import { h, btn, icon, toast, sheet, textarea, chips, clear } from '../ui.js';

/** kind: 'profile' | 'conversation' | 'photo' */
export function openImport(matchId, kind = 'conversation', onDone = () => {}) {
  const match = () => store.get('match', matchId);
  const st = { kind, step: 'choose', shots: [], text: '', items: [], skipped: 0, keepShots: true, first: 'them', busy: '' };
  const body = h('div', { class: 'import' });
  const close = sheet({ title: kind === 'conversation' ? 'Add to the conversation' : kind === 'photo' ? 'Describe a photo' : 'Add profile details', body, wide: true });
  const name = match().name || 'them';

  const addFiles = (files) => {
    for (const f of files) if (f && f.type && f.type.startsWith('image/')) st.shots.push({ id: store.uid(), file: f, url: URL.createObjectURL(f), text: '', bubbles: [] });
    if (st.shots.length) { st.step = 'shots'; draw(); }
  };
  const onPaste = (e) => {
    const files = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); addFiles(files); }
  };
  body.addEventListener('paste', onPaste);

  async function readShots() {
    const ocr = await import('../ocr.js');
    for (let i = 0; i < st.shots.length; i++) {
      const s = st.shots[i];
      st.busy = `Reading screenshot ${i + 1} of ${st.shots.length} on this device…`; draw();
      const canvas = await ocr.prepareImage(s.file);
      const out = await ocr.readImage(canvas, (p) => { const el = body.querySelector('.bar > i'); if (el) el.style.width = Math.round(((i + p) / st.shots.length) * 100) + '%'; });
      s.text = out.text;
      s.bubbles = bubblesFromOcr(out.lines, out.width);
      s.jpeg = await ocr.canvasToJpeg(canvas);
    }
    st.busy = '';
    if (st.kind === 'conversation') {
      const all = st.shots.flatMap((s) => s.bubbles);
      const { fresh: within } = dropOverlap(all, []);
      const { fresh, skipped } = dropOverlap(within, match().messages || []);
      st.items = fresh; st.skipped = skipped + (all.length - within.length);
    }
    st.step = 'review'; draw();
  }

  async function save() {
    const m = match();
    let shotIds = [];
    if (st.keepShots) for (const s of st.shots) {
      if (!s.jpeg) continue;
      await store.putBlob('shot', s.id, await s.jpeg.arrayBuffer());
      await store.put('shotmeta', { id: s.id, matchId, kind: st.kind, at: Date.now(), text: s.text });
      shotIds.push(s.id);
    }
    if (st.kind === 'conversation') {
      const items = st.items.filter((i) => i.text.trim());
      const fresh = store.get('match', matchId);
      fresh.messages = [...(fresh.messages || []), ...items.map((i) => ({ id: store.uid(), who: i.who, text: i.text.trim(), at: Date.now(), source: st.shots.length ? 'screenshot' : 'pasted' }))];
      fresh.lastActivity = Date.now();
      await store.put('match', fresh);
      toast(`${items.length} message${items.length === 1 ? '' : 's'} added`);
    } else {
      const blocks = st.shots.length ? st.shots.map((s) => ({ text: s.text, shotId: st.keepShots ? s.id : null })) : [{ text: st.text, shotId: null }];
      let added = 0;
      for (const b of blocks) if (b.text.trim()) added += (await G.addSource(matchId, { text: b.text, kind: st.kind === 'photo' ? 'photo' : 'profile', shotId: b.shotId })).added;
      toast(`${added} detail${added === 1 ? '' : 's'} added to ${name}’s profile`);
    }
    st.shots.forEach((s) => URL.revokeObjectURL(s.url));
    close(); onDone();
  }

  function draw() {
    clear(body);
    if (st.busy) { body.append(h('div', { class: 'busy' }, h('span', { class: 'spinner' }), h('p', null, st.busy), h('div', { class: 'bar' }, h('i')))); return; }

    if (st.step === 'choose') {
      if (st.kind === 'photo') {
        const ta = textarea({ rows: 4, placeholder: `What’s in the photo? For example: “On a sailboat with two friends; a golden retriever wearing a life jacket.” Describe activities, places and pets rather than appearance.` });
        ta.value = st.text; ta.addEventListener('input', () => { st.text = ta.value; });
        body.append(h('p', { class: 'muted' }, 'Cadence does not interpret photos automatically. Describe what you see and it becomes a detail you can build a conversation on.'), ta,
          h('div', { class: 'row end gap' }, btn('Add', () => { if (!st.text.trim()) return toast('Write a short description first', 'error'); save(); }, { kind: 'primary' })));
        return;
      }
      const input = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'visually-hidden', onChange: (e) => addFiles(e.target.files) });
      const drop = h('label', { class: 'drop', onDragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, onDragleave: () => drop.classList.remove('over'), onDrop: (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); } },
        input, icon('image', 28), h('strong', null, 'Choose screenshots'), h('span', { class: 'muted' }, 'Select several at once, drag them here, or paste an image. They are read on this device and never uploaded.'));
      const ta = textarea({ rows: 5, placeholder: st.kind === 'conversation' ? `Or paste the conversation. Lines starting with “Me:” or “${name}:” are recognised; otherwise you can assign speakers next.` : `Or paste or type ${name}’s bio and prompt answers.` });
      ta.value = st.text; ta.addEventListener('input', () => { st.text = ta.value; });
      body.append(drop, h('div', { class: 'or' }, 'or'), ta);
      if (st.kind === 'conversation') body.append(h('div', { class: 'row gap wrap' }, h('span', { class: 'muted small' }, 'If speakers aren’t labelled, the first line is from'), chips([['them', name], ['me', 'Me']], [st.first], { multi: false, small: true, onChange: (v) => { st.first = v[0] || 'them'; } })));
      body.append(h('div', { class: 'row end gap' }, btn('Continue', () => {
        if (!st.text.trim()) return toast('Choose screenshots or paste some text first', 'error');
        if (st.kind === 'conversation') { const parsed = parsePasted(st.text, match().name || '', st.first); const r = dropOverlap(parsed, match().messages || []); st.items = r.fresh; st.skipped = r.skipped; }
        st.step = 'review'; draw();
      }, { kind: 'primary' })));
      return;
    }

    if (st.step === 'shots') {
      body.append(h('p', { class: 'muted' }, st.kind === 'conversation' ? 'Put the screenshots in order, oldest first.' : 'These will be read on this device.'));
      body.append(h('div', { class: 'shots' }, st.shots.map((s, i) => h('div', { class: 'shot' },
        h('img', { src: s.url, alt: `Screenshot ${i + 1}` }),
        h('div', { class: 'shot-tools' },
          h('button', { class: 'icon-btn', 'aria-label': 'Move earlier', disabled: i === 0, onClick: () => { st.shots.splice(i - 1, 0, st.shots.splice(i, 1)[0]); draw(); } }, icon('left', 16)),
          h('span', null, String(i + 1)),
          h('button', { class: 'icon-btn', 'aria-label': 'Move later', disabled: i === st.shots.length - 1, onClick: () => { st.shots.splice(i + 1, 0, st.shots.splice(i, 1)[0]); draw(); } }, icon('right', 16)),
          h('button', { class: 'icon-btn', 'aria-label': 'Remove', onClick: () => { URL.revokeObjectURL(s.url); st.shots.splice(i, 1); if (!st.shots.length) st.step = 'choose'; draw(); } }, icon('trash', 16)))))));
      const more = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'visually-hidden', onChange: (e) => addFiles(e.target.files) });
      const keep = h('input', { type: 'checkbox', checked: st.keepShots, onChange: (e) => { st.keepShots = e.target.checked; } });
      body.append(h('label', { class: 'check' }, keep, h('span', null, 'Keep an encrypted copy of these screenshots with this match (you can delete them any time)')),
        h('div', { class: 'row between gap wrap' }, h('label', { class: 'btn small' }, more, icon('plus', 16), h('span', null, 'Add more')),
          btn('Read the text', () => readShots().catch((e) => { st.busy = ''; draw(); toast(e.message || 'Could not read the screenshots', 'error'); }), { kind: 'primary' })));
      return;
    }

    // review
    if (st.kind === 'conversation') {
      body.append(h('p', { class: 'muted' }, st.items.length ? 'Check who said what. Tap a name to switch the speaker; fix any misread text.' : 'No new messages were found.'),
        st.skipped ? h('p', { class: 'note-line' }, `${st.skipped} message${st.skipped === 1 ? ' was' : 's were'} already in the history and left out.`) : null);
      const list = h('div', { class: 'review-list' });
      st.items.forEach((it, i) => {
        const ta = textarea({ 'aria-label': 'Message text' }); ta.value = it.text; ta.addEventListener('input', () => { it.text = ta.value; });
        list.append(h('div', { class: 'review-item ' + it.who },
          h('button', { class: 'who', onClick: () => { it.who = it.who === 'me' ? 'them' : 'me'; draw(); }, title: 'Switch speaker' }, icon('swap', 14), it.who === 'me' ? 'Me' : name),
          ta,
          h('div', { class: 'col' },
            h('button', { class: 'icon-btn', 'aria-label': 'Move up', disabled: i === 0, onClick: () => { st.items.splice(i - 1, 0, st.items.splice(i, 1)[0]); draw(); } }, icon('arrowup', 14)),
            h('button', { class: 'icon-btn', 'aria-label': 'Move down', disabled: i === st.items.length - 1, onClick: () => { st.items.splice(i + 1, 0, st.items.splice(i, 1)[0]); draw(); } }, icon('arrowdown', 14)),
            h('button', { class: 'icon-btn', 'aria-label': 'Remove', onClick: () => { st.items.splice(i, 1); draw(); } }, icon('trash', 14)))));
      });
      body.append(list, h('div', { class: 'row between gap' }, btn('Back', () => { st.step = st.shots.length ? 'shots' : 'choose'; draw(); }),
        btn(`Add ${st.items.length} message${st.items.length === 1 ? '' : 's'}`, save, { kind: 'primary', disabled: !st.items.length })));
    } else {
      body.append(h('p', { class: 'muted' }, 'Correct anything that was misread and delete anything irrelevant. Each line becomes a detail you can review later.'));
      const blocks = st.shots.length ? st.shots : [st];
      blocks.forEach((b, i) => {
        const ta = textarea({ rows: 5, 'aria-label': 'Extracted text' }); ta.value = b.text; ta.addEventListener('input', () => { b.text = ta.value; });
        body.append(h('div', { class: 'extract' }, b.url ? h('img', { src: b.url, alt: `Screenshot ${i + 1}` }) : null, ta));
      });
      body.append(h('div', { class: 'row between gap' }, btn('Back', () => { st.step = st.shots.length ? 'shots' : 'choose'; draw(); }), btn('Add to profile', save, { kind: 'primary' })));
    }
  }
  draw();
}

/** View and delete stored screenshots for a match. */
export async function openShot(shotId, onDeleted) {
  const buf = await store.getBlob('shot', shotId);
  if (!buf) return toast('That screenshot is no longer stored', 'error');
  const url = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }));
  const close = sheet({ title: 'Stored screenshot', wide: true, onClose: () => URL.revokeObjectURL(url),
    body: h('div', null, h('img', { src: url, class: 'shot-full', alt: 'Stored screenshot' }),
      h('div', { class: 'row end gap top' }, btn('Delete screenshot', async () => { await store.delBlob('shot', shotId); await store.del('shotmeta', shotId); close(); toast('Screenshot deleted'); if (onDeleted) onDeleted(); }, { kind: 'danger', icon: 'trash' }))) });
}
