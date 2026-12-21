// Cadence — Settings: the on-device model, appearance, security, data and privacy.
import * as store from '../store.js';
import * as llm from '../llm.js';
import * as G from '../generate.js';
import { MODELS, CLOUD_MODEL } from '../models.js';
import { h, btn, icon, toast, sheet, field, chips, clear, confirmDialog, download, go, copyText } from '../ui.js';
import { showRecoveryKey } from './auth.js';
import { applyAppearance } from '../appearance.js';
import { VERSION } from '../version.js';
import { claudeExport } from '../export-md.js';
import * as G from '../generate.js';

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });

async function modelSection(box) {
  clear(box);
  const info = await llm.assessDevice();
  const s = llm.state;
  const rec = llm.recommended(info);
  const installed = {};
  for (const m of MODELS) installed[m.key] = await llm.isInstalled(m.key);
  if (!box.isConnected) return;

  box.append(h('div', { class: 'card' }, h('h3', null, 'This device'),
    h('dl', { class: 'dl compact' },
      h('dt', null, 'WebGPU'), h('dd', null, info.webgpu ? `Available${info.gpu ? ' · ' + info.gpu : ''}${info.f16 ? '' : ' · no 16-bit float support (larger model files are used)'}` : 'Not available in this browser'),
      h('dt', null, 'Memory'), h('dd', null, info.memoryGB ? `${info.memoryGB >= 8 ? '8 GB or more' : info.memoryGB + ' GB'} reported` : 'Not reported by this browser'),
      h('dt', null, 'Free browser storage'), h('dd', null, info.freeGB !== null ? `${info.freeGB.toFixed(1)} GB${info.persisted ? ' · protected from automatic clearing' : ''}` : 'Unknown')),
    !info.webgpu ? h('div', { class: 'notice warn' }, icon('info', 18), h('span', null, 'On-device AI needs WebGPU. Use a current version of Safari (iOS/iPadOS/macOS 26 or later), Chrome or Edge. Cadence will not fall back to templates or to a cloud service; without a model it simply cannot draft, though you can still organise matches and conversations.')) : null));

  // ---- optional cloud model (Groq)
  {
    const C = CLOUD_MODEL;
    const active = s.selectedKey === C.key;
    const has = llm.cloud.hasKey();
    const card = h('div', { class: 'card model cloud' + (active ? ' active' : '') },
      h('div', { class: 'row between gap wrap' }, h('h3', null, 'High quality: ', C.name), h('span', { class: 'row gap' },
        active ? h('span', { class: 'badge sent' }, 'In use') : has ? h('span', { class: 'badge' }, 'Key added') : null)),
      h('p', { class: 'muted small' }, `Model by ${C.developer}, ${C.origin} · ${C.license} licence (open-weight) · ${C.params} parameters · run by ${C.host}`),
      h('p', { class: 'small' }, C.quality + ' Free with your own Groq key: about 1,000 requests and 200,000 tokens a day, enough for dozens of rounds of suggestions.'),
      h('p', { class: 'small verdict risky' }, icon('info', 16), h('span', null, h('strong', null, 'Not on-device. '), 'When this model is in use, the text Cadence sends to write a suggestion (relevant details from My Voice, this match’s profile and your conversation) goes to Groq over an encrypted connection. Groq states it does not train on API data. Turn on Zero Data Retention in your Groq account so it is not stored. Everything else stays encrypted on this device.')));
    const keyInput = h('input', { type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, placeholder: has ? 'Key saved — paste a new one to replace it' : 'Paste your Groq API key (starts with gsk_)', 'aria-label': 'Groq API key', id: 'groq-key' });
    const status = h('p', { class: 'small', 'aria-live': 'polite' });
    const row = h('div', { class: 'row gap wrap' },
      btn(has ? 'Replace key' : 'Save key', async () => {
        try { status.textContent = 'Checking the key with Groq…'; await llm.cloud.testKey(keyInput.value.trim()); await llm.cloud.setKey(keyInput.value); keyInput.value = ''; toast('Groq key saved and working'); modelSection(box); }
        catch (e) { status.textContent = e.message; }
      }, { small: true, kind: has ? '' : 'primary' }),
      has && !active ? btn('Use this model', async () => { try { await llm.install(C.key); toast('Cadence will now write with gpt-oss-120b on Groq'); modelSection(box); } catch (e) { toast(e.message, 'error'); } }, { small: true, kind: 'primary' }) : null,
      has ? btn('Test key', async () => { status.textContent = 'Checking…'; try { await llm.cloud.testKey(); status.textContent = 'The key works.'; } catch (e) { status.textContent = e.message; } }, { small: true }) : null,
      has ? btn('Remove key', async () => { if (!(await confirmDialog('Remove your Groq key from Cadence?', { confirmLabel: 'Remove', danger: true, detail: 'Cadence stops using Groq. The key itself still works until you delete it on console.groq.com.' }))) return; await llm.remove(C.key); toast('Groq key removed'); modelSection(box); }, { small: true, kind: 'danger', icon: 'trash' }) : null);
    card.append(field('Groq API key', keyInput, 'Stored encrypted with the rest of your account and never included in exports or backups.'), row, status,
      h('details', { class: 'small' }, h('summary', null, 'How to get a free key'), h('ol', null,
        h('li', null, 'Open ', h('a', { href: 'https://console.groq.com', target: '_blank', rel: 'noopener' }, 'console.groq.com'), ' and create a free account.'),
        h('li', null, 'In Settings → Data Controls, turn on Zero Data Retention.'),
        h('li', null, 'In API Keys, create a key named Cadence and copy it. It is shown only once.'),
        h('li', null, 'Paste it above and tap Save key.'))));
    box.append(card);
    box.append(h('h3', { class: 'section-title' }, 'On-device models'), h('p', { class: 'muted small' }, 'Private: nothing leaves this device. Smaller, so the writing is more basic.'));
  }

  for (const m of MODELS) {
    const vd = llm.verdict(m, info, installed[m.key]);
    const active = s.selectedKey === m.key;
    const busyHere = active && (s.phase === 'downloading' || s.phase === 'loading');
    const card = h('div', { class: 'card model ' + vd.level + (active ? ' active' : '') },
      h('div', { class: 'row between gap wrap' }, h('h3', null, m.name), h('span', { class: 'row gap' },
        rec && rec.key === m.key ? h('span', { class: 'badge accent' }, 'Suggested for this device') : null,
        active && (s.phase === 'ready' || s.phase === 'generating') ? h('span', { class: 'badge sent' }, 'Loaded') : installed[m.key] ? h('span', { class: 'badge' }, 'Installed') : null)),
      h('p', { class: 'muted small' }, `${m.developer}, ${m.origin} · ${m.license} licence · ${m.params} parameters · about ${m.downloadGB} GB download`),
      m.openSource === false ? h('p', { class: 'small verdict risky' }, icon('info', 16), h('span', null, m.licenseNote, ' ', h('a', { href: m.licenseUrl, target: '_blank', rel: 'noopener' }, 'Licence'))) : null,
      h('p', { class: 'small' }, m.quality),
      h('p', { class: 'small verdict ' + vd.level }, icon(vd.level === 'ok' ? 'check' : 'info', 16), h('span', null, vd.reason)));
    if (busyHere || (s.phase === 'downloading' && llm.state.pendingKey === m.key)) {
      card.append(h('div', { class: 'bar' }, h('i', { style: { width: Math.round(s.progress * 100) + '%' } })), h('p', { class: 'muted small' }, `${s.phase === 'loading' ? 'Loading into memory' : 'Downloading'} · ${Math.round(s.progress * 100)}% · ${s.detail || ''}`),
        btn('Cancel', () => { llm.cancelInstall(); toast('Stopped. What was downloaded is kept and resumes next time.'); }, { small: true }));
    } else {
      const row = h('div', { class: 'row gap wrap' });
      if (vd.level !== 'no') row.append(btn(installed[m.key] ? (active ? (s.phase === 'ready' || s.phase === 'generating' ? 'Loaded' : 'Load now') : 'Use this model') : `Download and install (${m.downloadGB} GB)`, async () => {
        if (!installed[m.key] && vd.level === 'risky' && !(await confirmDialog(`Try ${m.name} on this device?`, { confirmLabel: 'Download', detail: vd.reason + ' If it fails, Cadence will tell you and nothing else is affected.' }))) return;
        llm.state.pendingKey = m.key;
        const prev = llm.state.selectedKey;
        llm.state.selectedKey = m.key;
        try { await llm.install(m.key); toast(`${m.name} is ready`); }
        catch (e) { if (!(e instanceof llm.CancelledError)) toast(e.message, 'error'); if (!(await llm.isInstalled(m.key))) llm.state.selectedKey = prev && prev !== m.key ? prev : null; }
        finally { llm.state.pendingKey = null; if (box.isConnected) modelSection(box); }
      }, { kind: 'primary', small: true, disabled: s.phase === 'downloading' || s.phase === 'loading' || (active && (s.phase === 'ready' || s.phase === 'generating')) }));
      if (installed[m.key]) row.append(btn('Remove', async () => { if (!(await confirmDialog(`Remove ${m.name} from this device?`, { confirmLabel: 'Remove', danger: true, detail: `Frees about ${m.downloadGB} GB. You can download it again later.` }))) return; await llm.remove(m.key); toast('Model removed'); modelSection(box); }, { small: true, kind: 'danger', icon: 'trash' }));
      if (active && (s.phase === 'ready')) row.append(btn('Unload from memory', async () => { await llm.unload(); modelSection(box); }, { small: true }));
      card.append(row);
    }
    if (active && s.phase === 'error') card.append(h('div', { class: 'notice warn' }, icon('info', 18), h('span', null, s.error)));
    card.append(h('details', { class: 'small' }, h('summary', null, 'Provenance and verification'), h('p', null, `Developed by ${m.developer} in ${m.origin}. Released under the ${m.license}${m.openSource === false ? ', which is free to use but not an OSI-approved open-source licence' : ' licence, an OSI-approved open-source licence'}. Original model: `, h('a', { href: m.source, target: '_blank', rel: 'noopener' }, m.source.replace('https://', '')), '. The browser-ready conversion is published by the MLC project. Cadence pins the SHA-384 fingerprint of the compiled runtime file and refuses to load it if it differs; the weight files are fetched over HTTPS from Hugging Face.')));
    box.append(card);
  }
  const profile = G.getProfile();
  const key = info.mobile ? 'judgePhone' : 'judge';
  const judge = h('input', { type: 'checkbox', checked: G.reviewEnabled(profile), onChange: async (e) => { const p = G.getProfile(); p.options = { ...(p.options || {}), [key]: e.target.checked }; await G.saveProfile(p); } });
  box.append(h('label', { class: 'check card' }, judge, h('span', null, h('strong', null, 'Second-opinion review. '), 'After drafting, the model re-reads its own suggestions and rewrites any it judges generic or unnatural. Better results, but slower.', info.mobile ? ' Off by default on phones, where Cadence also writes three suggestions instead of four to keep each run short.' : '', ' The rule-based checks always run.')));
  if (info.mobile) box.append(h('p', { class: 'muted small' }, llm.screenWakeSupported() ? 'Cadence keeps the screen on while it writes. Stay in the app until the suggestions appear: leaving it can make the phone release the AI model.' : 'Keep Cadence open on screen while it writes. If the screen locks or you switch apps, the phone can release the AI model.'));
  box.append(h('p', { class: 'muted small' }, 'Every model offered is developed by a US organisation. All are open source except Llama 3.2 1B, which is free to use under Meta’s own licence. Cadence never changes model on its own: it uses Groq only when you choose it here, and never falls back to it.'));
}

export function render(root) {
  const account = store.currentAccount();
  root.append(h('header', { class: 'page-head' }, h('h1', null, 'Settings')));

  // ---- AI model
  root.append(h('h2', { class: 'section-title', id: 'ai' }, 'AI model'));
  const box = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Checking this device…'));
  root.append(box);
  modelSection(box).catch((e) => { clear(box); box.append(h('p', { class: 'muted' }, 'Could not check the device: ' + e.message)); });
  let lastPhase = llm.state.phase, lastPct = -1;
  const off = llm.onState((s) => {
    if (!box.isConnected) return off();
    const pct = Math.round(s.progress * 100);
    if (s.phase !== lastPhase) { lastPhase = s.phase; modelSection(box); }
    else if (pct !== lastPct) { lastPct = pct; const bar = box.querySelector('.model .bar > i'); if (bar) { bar.style.width = pct + '%'; const p = bar.parentElement.nextElementSibling; if (p) p.textContent = `${s.phase === 'loading' ? 'Loading into memory' : 'Downloading'} · ${pct}% · ${s.detail || ''}`; } }
  });

  // ---- Appearance
  root.append(h('h2', { class: 'section-title' }, 'Appearance'));
  const app = h('div', { class: 'card' });
  root.append(app);
  Promise.all([store.device.get('theme', 'system'), store.device.get('textSize', 'default')]).then(([theme, size]) => {
    app.append(field('Theme', chips([['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']], [theme], { multi: false, small: true, onChange: async (v) => { await store.device.set('theme', v[0] || 'system'); applyAppearance(); } })),
      field('Text size', chips([['small', 'Small'], ['default', 'Default'], ['large', 'Large'], ['xlarge', 'Larger']], [size], { multi: false, small: true, onChange: async (v) => { await store.device.set('textSize', v[0] || 'default'); applyAppearance(); } })));
  });

  // ---- Install
  root.append(h('h2', { class: 'section-title' }, 'Add to Home Screen'), h('div', { class: 'card' },
    h('p', { class: 'small' }, 'Cadence can be installed like an app and opens offline once installed. On iPhone or iPad: Share → Add to Home Screen. On Android or desktop Chrome/Edge: the browser menu → Install app.'),
    installPrompt ? btn('Install Cadence', async () => { installPrompt.prompt(); installPrompt = null; }, { small: true, kind: 'primary', icon: 'download' }) : null));

  // ---- Security
  root.append(h('h2', { class: 'section-title' }, 'Account and security'));
  const sec = h('div', { class: 'card stack' });
  root.append(sec);
  store.isRemembered().then((on) => {
    const remember = h('input', { type: 'checkbox', checked: on, onChange: async (e) => { await store.setRemember(e.target.checked); toast(e.target.checked ? 'This device will stay unlocked' : 'You’ll be asked for your passphrase next time'); } });
    sec.append(h('p', null, 'Signed in as ', h('strong', null, account.name), '. This account exists only on this device.'),
      h('label', { class: 'check' }, remember, h('span', null, 'Keep me unlocked on this device. Convenient, but anyone who can open this browser can open Cadence.')),
      h('div', { class: 'row gap wrap' },
        btn('Lock now', async () => { await store.setRemember(false); store.lock(); }, { small: true, icon: 'lock' }),
        btn('Change passphrase', () => passSheet(), { small: true }),
        btn('New recovery key', () => recoverySheet(), { small: true }),
        btn('Rename', () => { const i = h('input', { type: 'text', value: account.name }); const close = sheet({ title: 'Your name', body: h('div', null, i, h('div', { class: 'row end top' }, btn('Save', async () => { await store.renameAccount(i.value); close(); go('#settings'); }, { kind: 'primary' }))) }); }, { small: true })));
  });

  function passSheet() {
    const cur = h('input', { type: 'password', autocomplete: 'current-password' }), n1 = h('input', { type: 'password', autocomplete: 'new-password' }), n2 = h('input', { type: 'password', autocomplete: 'new-password' });
    const close = sheet({ title: 'Change passphrase', body: h('form', { onSubmit: async (e) => { e.preventDefault(); if (n1.value !== n2.value) return toast('The new passphrases don’t match', 'error'); try { await store.changePassphrase(cur.value, n1.value); if (await store.isRemembered()) await store.setRemember(true); close(); toast('Passphrase changed'); } catch (err) { toast(err.message, 'error'); } } },
      field('Current passphrase', cur), field('New passphrase', n1), field('Confirm new passphrase', n2), h('div', { class: 'row end top' }, btn('Change', null, { kind: 'primary', type: 'submit' }))) });
  }
  function recoverySheet() {
    const cur = h('input', { type: 'password', autocomplete: 'current-password' });
    const body = h('form', { onSubmit: async (e) => { e.preventDefault(); try { const key = await store.rotateRecoveryKey(cur.value); clear(body); body.append(showRecoveryKey(key, () => close())); } catch (err) { toast(err.message, 'error'); } } },
      h('p', { class: 'muted' }, 'Creates a new recovery key. The old one stops working.'), field('Passphrase', cur), h('div', { class: 'row end top' }, btn('Create new key', null, { kind: 'primary', type: 'submit' })));
    const close = sheet({ title: 'New recovery key', body });
  }

  // ---- Data
  root.append(h('h2', { class: 'section-title' }, 'Your data'));
  const data = h('div', { class: 'card stack' });
  root.append(data);
  const counts = { matches: store.all('match').length, recs: store.all('rec').length, shots: store.all('shotmeta').length };
  data.append(h('p', { class: 'small' }, `On this device: ${counts.matches} match${counts.matches === 1 ? '' : 'es'}, ${counts.recs} suggestion${counts.recs === 1 ? '' : 's'}, ${counts.shots} stored screenshot${counts.shots === 1 ? '' : 's'}.`),
    h('div', { class: 'row gap wrap' },
      btn('Encrypted backup', () => backupSheet(), { small: true, icon: 'download', kind: 'primary' }),
      btn('Export readable copy', async () => { if (!(await confirmDialog('Export an unencrypted copy?', { confirmLabel: 'Export', detail: 'The file contains your profiles and conversations in readable form (screenshots are not included). Store it somewhere private.' }))) return; download(`cadence-export-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(store.exportData(), null, 2)); }, { small: true, icon: 'download' }),
      btn('Restore from a file', () => restoreSheet(), { small: true }),
      btn('Export for Claude', () => claudeSheet(), { small: true, icon: 'download' })),
    h('div', { class: 'row gap wrap' },
      btn('Clear learned preferences', () => go('#voice'), { small: true }),
      btn('Delete account and all data', async () => {
        if (!(await confirmDialog('Delete your account and everything in it?', { danger: true, confirmLabel: 'Delete everything', detail: 'Erases your voice profile, matches, conversations, screenshots and suggestions from this device. There is no copy anywhere else unless you exported one. Downloaded AI models are shared by all accounts on this device and can be removed above.' }))) return;
        await store.deleteAccount(account.id); toast('Account deleted');
      }, { small: true, kind: 'danger', icon: 'trash' })));

  function claudeSheet() {
    const files = claudeExport({ profile: G.getProfile(), matches: store.all('match').sort((a, b) => (a.name || '').localeCompare(b.name || '')), recs: store.all('rec'), accountName: account.name });
    const chosen = new Set(files.map((f) => f.name));
    const asFiles = () => files.filter((f) => chosen.has(f.name)).map((f) => new File([f.text], f.name, { type: 'text/markdown' }));
    const canShareFiles = () => { try { return !!(navigator.canShare && navigator.canShare({ files: asFiles().slice(0, 1) })); } catch { return false; } };
    const list = h('ul', { class: 'prefs' }, files.map((f) => {
      const cb = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Include ' + f.name, onChange: (e) => { if (e.target.checked) chosen.add(f.name); else chosen.delete(f.name); } });
      return h('li', null, cb, h('div', { class: 'grow' }, h('div', null, f.name), h('span', { class: 'muted small' }, `${Math.max(1, Math.round(f.text.length / 1000))} KB`)),
        h('button', { class: 'icon-btn', 'aria-label': 'Copy ' + f.name, onClick: async () => { if (await copyText(f.text)) toast('Copied ' + f.name); } }, icon('copy', 16)));
    }));
    sheet({ title: 'Export for Claude', wide: true, body: h('div', null,
      h('p', null, 'Readable documents for a Claude project: your My Voice profile, and one document per match with what you know about them and your conversation. No passphrases, API keys or screenshots are included.'),
      h('div', { class: 'notice warn' }, icon('info', 18), h('span', null, 'Uploaded documents are stored with your Claude account, not only on this phone, and match documents contain other people’s messages. Upload only what you need, and delete a match’s document from the project when you no longer need it.')),
      list,
      h('div', { class: 'row gap wrap top' },
        canShareFiles() ? btn('Share or save files', async () => { const fs = asFiles(); if (!fs.length) return toast('Choose at least one document', 'error'); try { await navigator.share({ files: fs, title: 'Cadence for Claude' }); } catch (e) { if (e.name !== 'AbortError') toast('Sharing failed: ' + e.message, 'error'); } }, { kind: 'primary', icon: 'download' }) : null,
        btn('Download files', () => { const fs = files.filter((f) => chosen.has(f.name)); if (!fs.length) return toast('Choose at least one document', 'error'); fs.forEach((f, i) => setTimeout(() => download(f.name, f.text, 'text/markdown'), i * 400)); }, { kind: canShareFiles() ? '' : 'primary', icon: 'download' })),
      h('p', { class: 'muted small' }, 'On iPhone, “Share or save files” lets you choose Save to Files, then upload them to your Claude project from the Files app. You can also copy any document with its copy button and paste it into the project as text.')) });
  }

  function backupSheet() {
    const p = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Passphrase for this backup file' });
    const close = sheet({ title: 'Encrypted backup', body: h('form', { onSubmit: async (e) => { e.preventDefault(); if (p.value.length < 8) return toast('Use at least 8 characters', 'error'); download(`cadence-backup-${new Date().toISOString().slice(0, 10)}.cadence`, JSON.stringify(await store.exportEncrypted(p.value))); close(); toast('Backup saved'); } },
      h('p', { class: 'muted' }, 'Creates a file encrypted with a passphrase you choose. Use it to move to another device or to keep a safe copy. Screenshots are not included.'), field('Backup passphrase', p), h('div', { class: 'row end top' }, btn('Create backup', null, { kind: 'primary', type: 'submit' }))) });
  }
  function restoreSheet() {
    const file = h('input', { type: 'file', accept: '.cadence,.json,application/json' });
    const p = h('input', { type: 'password', placeholder: 'Backup passphrase (encrypted backups only)' });
    const close = sheet({ title: 'Restore from a file', body: h('form', { onSubmit: async (e) => {
      e.preventDefault();
      try {
        if (!file.files[0]) return toast('Choose a file first', 'error');
        const json = JSON.parse(await file.files[0].text());
        const n = json.format === 'cadence-backup' ? await store.importEncrypted(p.value, json) : await store.importData(json);
        close(); toast(`${n} items restored`); go('#home');
      } catch (err) { toast(err.message || 'That file could not be read', 'error'); }
    } }, h('p', { class: 'muted' }, 'Items in the file are merged into this account. Items with the same identity are replaced by the file’s version.'), field('File', file), field('Passphrase', p), h('div', { class: 'row end top' }, btn('Restore', null, { kind: 'primary', type: 'submit' }))) });
  }

  // ---- Privacy
  root.append(h('h2', { class: 'section-title' }, 'How your privacy works'), h('div', { class: 'card prose small' },
    h('p', null, h('strong', null, 'Stored on this device only. '), 'Your voice profile, matches, conversations, screenshots, suggestions and preferences are kept in this browser’s storage, encrypted with a key derived from your passphrase (AES-256-GCM; PBKDF2-SHA-256, 600,000 rounds). Nothing is synchronised; there is no Cadence server and no cloud copy.'),
    h('p', null, h('strong', null, 'Processed on this device, unless you choose Groq. '), 'With an on-device model, the language model and the screenshot reader both run in this browser and none of your content leaves it. If you choose the optional Groq model, the text needed to write each suggestion is sent to Groq (api.groq.com); nothing else is. The site’s security policy blocks every other host except the two that serve the public model files (huggingface.co and raw.githubusercontent.com), which only download files.'),
    h('p', null, h('strong', null, 'No tracking. '), 'No analytics, no advertising, no third-party scripts or fonts. Cadence never uses what you write to train a model, and Groq states it does not either.'),
    h('p', null, h('strong', null, 'If you lose your device or passphrase. '), 'A lost device takes its data with it unless you made a backup. A forgotten passphrase can be reset with your recovery key. If both are lost, the data cannot be recovered by anyone, by design.'),
    h('p', null, h('strong', null, 'Browser storage can be cleared. '), 'Clearing site data, or a browser reclaiming space, erases accounts and downloaded models. Cadence asks the browser to protect its storage, and an encrypted backup is the reliable safeguard.'),
    h('p', null, h('strong', null, 'Other people’s information. '), 'Profiles and messages you add belong to real people. Keep them private, and delete a match’s data when you no longer need it.')));
  root.append(h('p', { class: 'muted small center pad' }, `Cadence version ${VERSION} · open-source components: WebLLM (Apache 2.0), Tesseract.js (Apache 2.0), Fraunces and DM Sans (SIL OFL). Built with Llama (when Llama 3.2 is used).`));
}
