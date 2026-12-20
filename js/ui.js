// Cadence — small DOM toolkit (no framework).

// Element.append() turns null into the text "null". Views pass optional children freely,
// so make append skip null/undefined/false and flatten arrays.
const nativeAppend = Element.prototype.append;
Element.prototype.append = function append(...kids) {
  return nativeAppend.apply(this, kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
};

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list' && k !== 'form' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

const ICONS = {
  home: 'M4 11.5 12 4l8 7.5M6 10v9h12v-9',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.900 2.100 6.500 5.500M16 4.300a3.500 3.500 0 0 1 0 6.400M18.500 14.800c1.700.800 2.700 2.600 3 5.200',
  chat: 'M4 5h16v11H9l-5 4V5Z',
  bookmark: 'M6 4h12v16l-6-4-6 4V4Z',
  wave: 'M4 12v0M8 8v8M12 4v16M16 7v10M20 10.500v3',
  gear: 'M12 15.200a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400ZM19.400 13.500l1.600 1.200-1.800 3.200-1.900-.700a7.800 7.800 0 0 1-1.700 1l-.300 2H11.700l-.300-2a7.800 7.800 0 0 1-1.700-1l-1.900.700L6 14.700l1.600-1.200a8 8 0 0 1 0-3L6 9.300l1.800-3.200 1.900.700a7.800 7.800 0 0 1 1.700-1l.300-2h3.600l.300 2a7.800 7.800 0 0 1 1.700 1l1.900-.700L21 9.300l-1.600 1.200a8 8 0 0 1 0 3Z',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  edit: 'M4 20h4L19 9l-4-4L4 16v4ZM13.500 6.500l4 4',
  spark: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3',
  refresh: 'M20 11a8 8 0 0 0-14.500-4M4 4v4h4M4 13a8 8 0 0 0 14.500 4M20 20v-4h-4',
  check: 'M5 12.500 10 17.500 19 7',
  up: 'M7 11v9H4v-9h3ZM7 11l4-7c1.500 0 2.500 1 2.500 2.500V10h4.500a2 2 0 0 1 2 2.400l-1.200 6a2 2 0 0 1-2 1.600H7',
  down: 'M17 13V4h3v9h-3ZM17 13l-4 7c-1.500 0-2.500-1-2.500-2.500V14H6a2 2 0 0 1-2-2.400l1.200-6a2 2 0 0 1 2-1.600H17',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  image: 'M4 5h16v14H4zM4 16l4.500-4.500 3.500 3.500 3-3 5 5M9 9.500a1 1 0 1 0 0-.010',
  right: 'M9 5l7 7-7 7',
  left: 'M15 5l-7 7 7 7',
  x: 'M6 6l12 12M18 6 6 18',
  reply: 'M10 8 5 12.500l5 4.500M5 12.500h9a5 5 0 0 1 5 5V19',
  depth: 'M12 3v14M7 12l5 5 5-5M5 21h14',
  heart: 'M12 20s-7-4.400-7-10a4 4 0 0 1 7-2.600A4 4 0 0 1 19 10c0 5.600-7 10-7 10Z',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.500 14.500a4.500 4.500 0 0 0 7 0M9 10v.010M15 10v.010',
  turn: 'M4 7h11a5 5 0 0 1 0 10H8M8 13l-4 4 4 4',
  phone: 'M6 3h4l1.500 5-2.500 1.500a12 12 0 0 0 5.500 5.500L16 12.500l5 1.500v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2Z',
  pin: 'M12 21s-6.500-6-6.500-11a6.500 6.500 0 0 1 13 0c0 5-6.500 11-6.500 11ZM12 12a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400Z',
  star: 'm12 4 2.500 5.200 5.700.800-4.100 4 1 5.700L12 17l-5.100 2.700 1-5.700-4.100-4 5.700-.800L12 4Z',
  shield: 'M12 3 5 6v6c0 4.400 3 7.700 7 9 4-1.300 7-4.600 7-9V6l-7-3Z',
  pen: 'M5 19l1.500-5L16 4.500l3.500 3.500L10 17.500 5 19ZM14 6.500l3.500 3.500',
  send: 'M4 12 20 4l-5 16-3.500-6.500L4 12ZM11.500 13.500 20 4',
  arrowup: 'M12 19V5M6 11l6-6 6 6',
  arrowdown: 'M12 5v14M6 13l6 6 6-6',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7.500v.010',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  history: 'M4 12a8 8 0 1 0 2.500-5.800M4 4v4.500h4.500M12 8v4.500l3 2',
};
export function icon(name, size = 20) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.700');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name] || ICONS.info);
  svg.append(p);
  return svg;
}

export function btn(label, onClick, opts = {}) {
  return h('button', { type: opts.type || 'button', class: 'btn ' + (opts.kind || '') + (opts.small ? ' small' : ''), onClick, disabled: opts.disabled, 'aria-label': opts.aria, title: opts.title, id: opts.id },
    opts.icon ? icon(opts.icon, opts.small ? 16 : 18) : null, label ? h('span', null, label) : null);
}

let toastTimer = null;
export function toast(message, kind = '') {
  let el = $('#toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  el.textContent = message; el.className = 'show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, kind === 'error' ? 5200 : 2600);
}

/** Bottom sheet on phones, centred dialog on larger screens. Returns a close function. */
export function sheet({ title, body, wide = false, onClose }) {
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const panel = h('div', { class: 'sheet' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onClick: close }, icon('x'))),
    h('div', { class: 'sheet-body' }, body));
  const wrap = h('div', { class: 'sheet-wrap', onMousedown: (e) => { if (e.target === wrap) close(); } }, panel);
  document.body.append(wrap);
  document.addEventListener('keydown', onKey);
  const first = panel.querySelector('input,textarea,select,button.primary');
  if (first && !('ontouchstart' in window)) first.focus();
  return close;
}

export function confirmDialog(message, { confirmLabel = 'Confirm', danger = false, detail = '' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; close(); resolve(v); };
    const close = sheet({
      title: message,
      body: h('div', null, detail ? h('p', { class: 'muted' }, detail) : null,
        h('div', { class: 'row end gap' }, btn('Cancel', () => finish(false)), btn(confirmLabel, () => finish(true), { kind: danger ? 'danger' : 'primary' }))),
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
  });
}

export function autosize(ta) {
  const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, window.innerHeight * 0.5) + 'px'; };
  ta.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return ta;
}
export function textarea(props = {}) {
  return autosize(h('textarea', { rows: 2, ...props }));
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }); ta.value = text; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* unsupported */ }
    ta.remove(); return ok;
  }
}

export function download(filename, content, type = 'application/json') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function chips(options, selected, { multi = true, onChange, small = false } = {}) {
  const set = new Set(selected);
  const wrap = h('div', { class: 'chips' + (small ? ' small' : ''), role: 'group' });
  for (const o of options) {
    const [value, label] = Array.isArray(o) ? o : [o, o];
    const b = h('button', { type: 'button', class: 'chip' + (set.has(value) ? ' on' : ''), 'aria-pressed': set.has(value) ? 'true' : 'false', onClick: () => {
      if (multi) { if (set.has(value)) set.delete(value); else set.add(value); }
      else { const was = set.has(value); set.clear(); if (!was) set.add(value); $$('.chip', wrap).forEach((c) => { c.classList.remove('on'); c.setAttribute('aria-pressed', 'false'); }); }
      b.classList.toggle('on', set.has(value)); b.setAttribute('aria-pressed', set.has(value) ? 'true' : 'false');
      if (onChange) onChange([...set]);
    } }, label);
    wrap.append(b);
  }
  wrap.value = () => [...set];
  return wrap;
}

export const field = (label, control, help) => h('label', { class: 'field' }, h('span', { class: 'label' }, label), control, help ? h('span', { class: 'help' }, help) : null);
export const empty = (title, text, action) => h('div', { class: 'empty' }, h('h3', null, title), text ? h('p', null, text) : null, action || null);
export const ago = (ts) => {
  if (!ts) return '';
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  if (s < 86400 * 7) return Math.floor(s / 86400) + ' d ago';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};
export const initials = (name) => (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export function go(hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; }
