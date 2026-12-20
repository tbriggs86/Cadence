// Cadence — application shell: boot, lock screen, navigation and routing.
import * as store from './store.js';
import * as llm from './llm.js';
import { h, icon, clear, toast, go } from './ui.js';
import { applyAppearance } from './appearance.js';
import * as auth from './views/auth.js';
import * as pages from './views/pages.js';
import * as match from './views/match.js';
import * as voice from './views/voice.js';
import * as settings from './views/settings.js';

const NAV = [['home', 'Home', 'home'], ['matches', 'Matches', 'people'], ['coach', 'Coach', 'chat'], ['saved', 'Saved', 'bookmark'], ['voice', 'My Voice', 'wave'], ['settings', 'Settings', 'gear']];
const app = document.getElementById('app');

function route() {
  const [name = 'home', ...params] = (location.hash.replace(/^#/, '') || 'home').split('/');
  return { name, params };
}

function render() {
  clear(app);
  if (!store.isUnlocked()) { document.body.classList.add('locked'); auth.render(app, () => { if (!location.hash || location.hash === '#') location.hash = '#home'; render(); }); return; }
  document.body.classList.remove('locked');
  const { name, params } = route();
  const current = name === 'match' ? 'matches' : name;
  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' },
    h('a', { class: 'nav-brand', href: '#home' }, h('img', { src: 'icons/icon.svg', alt: '', width: 32, height: 32 }), h('span', null, 'Cadence')),
    NAV.map(([id, label, ic]) => h('a', { href: '#' + id, class: current === id ? 'on' : '', 'aria-current': current === id ? 'page' : null }, icon(ic, 22), h('span', null, label))));
  const main = h('main', { class: 'view', id: 'view', tabindex: '-1' });
  app.append(h('a', { class: 'skip', href: '#view' }, 'Skip to content'), nav, main);
  try {
    if (name === 'match') match.render(main, params);
    else if (name === 'matches') pages.matches(main);
    else if (name === 'coach') pages.coach(main);
    else if (name === 'saved') pages.saved(main);
    else if (name === 'voice') voice.render(main, params);
    else if (name === 'settings') settings.render(main);
    else pages.home(main);
  } catch (e) { console.error(e); main.append(h('div', { class: 'notice warn' }, 'Something went wrong showing this page: ' + e.message)); }
}

let lastHash = null;
window.addEventListener('hashchange', () => {
  const same = lastHash && lastHash.split('/').slice(0, 2).join('/') === location.hash.split('/').slice(0, 2).join('/');
  lastHash = location.hash;
  render();
  if (!same) window.scrollTo(0, 0);
});
// Locking returns to the lock screen. Unlocking is handled by the auth view itself (it may still need to show a recovery key).
store.onChange((kind) => { if (kind === 'session' && !store.isUnlocked()) { history.replaceState(null, '', location.pathname); render(); } });
llm.onState(() => { const card = document.querySelector('.model-card'); if (card && route().name === 'home') { const fresh = pages.modelStatusCard(); card.replaceWith(fresh); } });
window.addEventListener('unhandledrejection', (e) => { if (e.reason && e.reason.name === 'CancelledError') { e.preventDefault(); return; } console.error(e.reason); });

async function boot() {
  await applyAppearance();
  if (!window.isSecureContext || !crypto.subtle) { app.append(h('div', { class: 'auth' }, h('div', { class: 'auth-card' }, h('h1', null, 'A secure connection is required'), h('p', null, 'Cadence encrypts your data in the browser, which only works over HTTPS (or on localhost). Open this page using its https:// address.')))); return; }
  if (!window.indexedDB) { app.append(h('div', { class: 'auth' }, h('div', { class: 'auth-card' }, h('h1', null, 'Storage is unavailable'), h('p', null, 'This browser is blocking on-device storage (for example in some private-browsing modes), so Cadence has nowhere to keep your data.')))); return; }
  await llm.init();
  await store.resume();
  lastHash = location.hash;
  render();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) toast('A new version of Cadence is ready. Reload to use it.'); }); });
    } catch { /* offline support is optional */ }
  }
}
boot().catch((e) => { console.error(e); app.append(h('div', { class: 'auth' }, h('div', { class: 'auth-card' }, h('h1', null, 'Cadence could not start'), h('p', null, String(e.message || e))))); });
export { go };
