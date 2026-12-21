// Cadence — accounts on this device: create, unlock, recover.
import * as store from '../store.js';
import { h, btn, icon, toast, field, clear, copyText, download, confirmDialog } from '../ui.js';

export function showRecoveryKey(key, onDone) {
  const box = h('div', { class: 'recovery' }, key);
  const ack = h('input', { type: 'checkbox' });
  const done = btn('Continue', () => onDone(), { kind: 'primary', disabled: true });
  ack.addEventListener('change', () => { done.disabled = !ack.checked; });
  return h('div', { class: 'auth-card' },
    h('h1', null, 'Save your recovery key'),
    h('p', null, 'Your data is encrypted with your passphrase, and Cadence has no server that could reset it for you. This key is the only other way in.'),
    box,
    h('div', { class: 'row gap wrap' }, btn('Copy', async () => { if (await copyText(key)) toast('Recovery key copied'); }, { icon: 'copy', small: true }), btn('Download as a file', () => download('cadence-recovery-key.txt', `Cadence recovery key\n\n${key}\n\nKeep this somewhere safe and private. Anyone with this key and access to your device can open your Cadence account.\n`, 'text/plain'), { icon: 'download', small: true })),
    h('p', { class: 'muted small' }, 'If you lose both your passphrase and this key, the data on this device cannot be recovered by anyone.'),
    h('label', { class: 'check' }, ack, h('span', null, 'I’ve saved my recovery key somewhere safe')), done);
}

export async function render(root, onUnlocked) {
  const accounts = await store.listAccounts();
  const st = { view: accounts.length ? 'unlock' : 'welcome', account: accounts[0] || null, busy: false };
  const last = await store.device.get('lastAccount');
  if (last && accounts.find((a) => a.id === last)) st.account = accounts.find((a) => a.id === last);
  const wrap = h('div', { class: 'auth' });
  root.append(wrap);

  const brand = () => h('div', { class: 'brand' }, h('img', { src: 'icons/icon.svg', alt: '', width: 56, height: 56 }), h('div', { class: 'wordmark' }, 'Cadence'));

  function draw() {
    clear(wrap);
    if (st.view === 'welcome') {
      wrap.append(h('div', { class: 'auth-card' }, brand(),
        h('h1', null, 'Say it the way you’d say it, at your best.'),
        h('p', null, 'Cadence is a private writing consultant for dating conversations. It learns how you actually talk, pays attention to the person you’re talking to, and helps you write messages that sound like you.'),
        h('ul', { class: 'points' },
          h('li', null, icon('lock', 18), h('span', null, h('strong', null, 'Private by default. '), 'Your data is stored only on this device. The AI can run on this device too; an optional, stronger model runs on Groq’s servers only if you choose it.')),
          h('li', null, icon('shield', 18), h('span', null, h('strong', null, 'Encrypted. '), 'Everything you save is encrypted with a passphrase only you know.')),
          h('li', null, icon('wave', 18), h('span', null, h('strong', null, 'Yours. '), 'No subscription, no per-message fees, no Cadence account on anyone’s cloud.'))),
        btn('Create your account', () => { st.view = 'create'; draw(); }, { kind: 'primary' }),
        accounts.length ? btn('I already have an account on this device', () => { st.view = 'unlock'; draw(); }) : null));
      return;
    }
    if (st.view === 'create') {
      const name = h('input', { type: 'text', autocomplete: 'nickname', required: true, placeholder: 'What should Cadence call you?' });
      const p1 = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8, placeholder: 'At least 8 characters' });
      const p2 = h('input', { type: 'password', autocomplete: 'new-password', required: true, placeholder: 'Type it again' });
      wrap.append(h('form', { class: 'auth-card', onSubmit: async (e) => {
        e.preventDefault();
        if (st.busy) return;
        if (p1.value !== p2.value) return toast('The two passphrases don’t match', 'error');
        st.busy = true;
        try {
          const out = await store.createAccount(name.value, p1.value);
          clear(wrap); wrap.append(showRecoveryKey(out.recoveryKey, onUnlocked));
        } catch (err) { toast(err.message, 'error'); } finally { st.busy = false; }
      } }, brand(), h('h1', null, 'Create your account'),
        h('p', { class: 'muted' }, 'This account lives on this device only. Your passphrase encrypts everything; it is never stored or transmitted.'),
        field('Your first name', name), field('Passphrase', p1, 'A few unrelated words make a strong, memorable passphrase.'), field('Confirm passphrase', p2),
        btn('Create account', null, { kind: 'primary', type: 'submit' }),
        btn('Back', () => { st.view = accounts.length ? 'unlock' : 'welcome'; draw(); })));
      return;
    }
    if (st.view === 'unlock') {
      const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true, placeholder: 'Passphrase', autofocus: true });
      const remember = h('input', { type: 'checkbox' });
      wrap.append(h('form', { class: 'auth-card', onSubmit: async (e) => {
        e.preventDefault();
        if (st.busy) return; st.busy = true;
        try { await store.unlock(st.account.id, pass.value); if (remember.checked) await store.setRemember(true); onUnlocked(); }
        catch (err) { toast(err.message, 'error'); pass.select(); } finally { st.busy = false; }
      } }, brand(), h('h1', null, `Welcome back${st.account ? ', ' + st.account.name : ''}`),
        accounts.length > 1 ? field('Account', (() => { const s = h('select', null, accounts.map((a) => h('option', { value: a.id, selected: a.id === st.account.id }, a.name))); s.addEventListener('change', () => { st.account = accounts.find((a) => a.id === s.value); draw(); }); return s; })()) : null,
        field('Passphrase', pass),
        h('label', { class: 'check' }, remember, h('span', null, 'Keep me unlocked on this device')),
        btn('Unlock', null, { kind: 'primary', type: 'submit' }),
        h('div', { class: 'row between gap wrap' }, btn('Forgot passphrase', () => { st.view = 'recover'; draw(); }, { small: true }), btn('New account', () => { st.view = 'create'; draw(); }, { small: true })),
        btn('Delete this account from this device', async () => {
          if (!(await confirmDialog(`Delete ${st.account.name}’s account?`, { danger: true, confirmLabel: 'Delete account', detail: 'All of this account’s encrypted data on this device is erased. This cannot be undone.' }))) return;
          await store.deleteAccount(st.account.id); toast('Account deleted'); clear(root); render(root, onUnlocked);
        }, { small: true, kind: 'danger' })));
      return;
    }
    if (st.view === 'recover') {
      const key = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, required: true, placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX' });
      const p1 = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8, placeholder: 'New passphrase' });
      wrap.append(h('form', { class: 'auth-card', onSubmit: async (e) => {
        e.preventDefault();
        if (st.busy) return; st.busy = true;
        try { const out = await store.unlockWithRecovery(st.account.id, key.value, p1.value); clear(wrap); wrap.append(showRecoveryKey(out.recoveryKey, onUnlocked)); toast('Passphrase reset. Your old recovery key no longer works.'); }
        catch (err) { toast(err.message, 'error'); } finally { st.busy = false; }
      } }, brand(), h('h1', null, 'Reset your passphrase'),
        h('p', { class: 'muted' }, `Enter the recovery key you saved when ${st.account.name}’s account was created. You’ll get a new recovery key afterwards.`),
        field('Recovery key', key), field('New passphrase', p1),
        btn('Reset and unlock', null, { kind: 'primary', type: 'submit' }), btn('Back', () => { st.view = 'unlock'; draw(); })));
    }
  }
  draw();
}
