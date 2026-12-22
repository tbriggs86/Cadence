// End-to-end test in headless Chrome against a local static server (npm run serve).
// The language model is replaced by a scripted stand-in (no GPU here); everything else is real:
// the interface, encryption, storage, on-device OCR and the quality-control pipeline.
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const BASE = process.env.CADENCE_URL || 'http://localhost:8765/';
const SHOTS = process.env.SHOTS || '/tmp/cadence-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--no-proxy-server', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const problems = []; const requests = new Set();
page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('request', (r) => { if (!r.url().startsWith('data:') && !r.url().startsWith('blob:')) requests.add(new URL(r.url()).origin); });

let n = 0; const failed = [];
const step = async (name, fn) => { try { await fn(); n++; console.log('  ok  ' + name); } catch (e) { failed.push(name); console.log('FAIL  ' + name + '\n      ' + String(e.stack || e).split('\n').slice(0, 5).join('\n      ')); await page.screenshot({ path: `${SHOTS}/FAIL-${n}.png` }); } };
const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clickText = async (text, sel = 'button, a, label.btn') => {
  const ok = await page.evaluate((text, sel) => { const els = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null && e.textContent.trim().replace(/\s+/g, ' ').startsWith(text)); const el = els[els.length - 1]; if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; }, text, sel);
  assert.ok(ok, `no visible control starting with “${text}”`); await sleep(120);
};
const type = async (sel, value) => { await page.waitForSelector(sel, { visible: true }); await page.$eval(sel, (el, v) => { el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, value); };
const text = () => page.evaluate(() => document.body.innerText);
const waitText = (t, timeout = 15000) => page.waitForFunction((t) => document.body.textContent.includes(t), { timeout }, t);
const PASS = 'test-passphrase-one';

await page.goto(BASE, { waitUntil: 'networkidle0' });

await step('create an account and see the recovery key', async () => {
  await clickText('Create your account');
  await type('input[autocomplete=nickname]', 'Tom');
  const pw = await page.$$('input[type=password]'); await pw[0].type(PASS); await pw[1].type(PASS);
  await clickText('Create account');
  await waitText('Save your recovery key');
  const key = await page.$eval('.recovery', (e) => e.textContent);
  assert.match(key, /^([A-Z2-9]{4}-){5}[A-Z2-9]{4}$/);
  await page.click('.auth-card input[type=checkbox]'); await clickText('Continue');
  await waitText('One step before Cadence can write'); await shot('01-model-welcome');
  assert.match(await text(), /Settings → AI model/);
  await clickText('Later'); await sleep(200);
  await waitText('Choose your AI model'); await waitText('Teach Cadence your voice'); await shot('01-home-empty');
  await page.evaluate(() => { location.hash = '#matches'; }); await sleep(200); await page.evaluate(() => { location.hash = '#home'; }); await sleep(300);
  assert.equal(await page.$('.sheet'), null, 'the welcome appears only once per account');
});

await step('My Voice interview saves answers and builds the profile', async () => {
  await page.evaluate(() => { location.hash = '#voice'; }); await waitText('What you’re hoping for');
  await clickText('Long-term committed relationship', '.chip'); await clickText('Next');
  await waitText('Who you are'); await clickText('Witty', '.chip'); await clickText('Thoughtful', '.chip');
  await type('.q-block textarea', 'Dry, slightly sarcastic, warms up once I know someone.'); await shot('02-interview'); await clickText('Next');
  await waitText('How you write'); await page.evaluate(() => { const rows = [...document.querySelectorAll('.scale-q')]; rows[0].querySelectorAll('.dot')[1].click(); rows[5].querySelectorAll('.dot')[3].click(); rows[12].querySelectorAll('.dot')[0].click(); }); await clickText('Next');
  await waitText('Humor and flirtation'); await clickText('Dry humor', '.chip'); await clickText('Next');
  await waitText('Your life'); await type('.q-block textarea', 'Structural engineer.'); await page.evaluate(() => { const t = document.querySelectorAll('.q-block textarea')[1]; t.value = 'I run half marathons and cook a lot of Italian food.'; t.dispatchEvent(new Event('input', { bubbles: true })); }); await clickText('Next');
  await waitText('What matters to you'); await clickText('Next');
  await waitText('Your real voice'); await type('.q-block textarea', 'Honestly the best part of a long run is the sandwich afterwards.'); await clickText('Add'); await clickText('Next');
  await waitText('What to never do'); await clickText('Pet names', '.chip'); await clickText('Excessive emojis', '.chip'); await clickText('Finish');
  await waitText('Your communication profile');
  const t = await text(); assert.match(t, /Witty, Thoughtful/); assert.match(t, /keeps messages short/); assert.match(t, /best part of a long run/); await shot('03-my-voice');
});

await step('add a match and paste profile details', async () => {
  await page.evaluate(() => { location.hash = '#matches'; }); await waitText('No one here yet'); await clickText('Add a match');
  await type('.sheet input[required]', 'Maya'); await page.select('.sheet select', 'Hinge'); await clickText('Add match');
  await waitText('What do you know about Maya?'); await clickText('Paste or type details');
  await type('.sheet textarea', 'Corporate attorney.\nI restore antique radios.\nI have been to 32 countries and Italy is my favorite.\nI make exceptional margaritas and I am ruthless at board games.'); await clickText('Continue'); await clickText('Add to profile');
  await waitText('What you know (4)'); await shot('04-profile');
});

await step('minimal information: Cadence asks for more instead of drafting', async () => {
  await page.evaluate(() => { location.hash = '#matches'; }); await clickText('Add'); await type('.sheet input[required]', 'Jo'); await clickText('Add match'); await waitText('What do you know about Jo?');
  await clickText('Compose', '.tabs a'); await waitText('Cadence knows nothing about Jo');
  assert.equal(await page.$eval('#generate', (b) => b.disabled), true);
});

await step('without a model nothing is drafted and the app says so plainly', async () => {
  const id = await page.evaluate(async () => { const s = await import('./js/store.js'); return s.all('match').find((m) => m.name === 'Maya').id; });
  await page.evaluate((id) => { location.hash = `#match/${id}/compose`; }, id); await waitText('The on-device AI model isn’t installed yet');
  assert.equal(await page.$eval('#generate', (b) => b.disabled), true);
  await page.evaluate(() => { location.hash = '#settings'; }); await waitText('This device'); await sleep(400);
  const t = await text(); assert.match(t, /OLMo 2 1B Instruct/); assert.match(t, /Allen Institute for AI/); assert.match(t, /Phi-4 mini/); assert.match(t, /Apache 2\.0|MIT/); await shot('05-settings-model');
});

// --- scripted stand-in for the language model (tests only) ---
await page.evaluate(async () => {
  const llm = await import('./js/llm.js');
  let k = 0;
  window.__prompts = [];
  llm.setTestEngine(async (messages) => {
    const q = messages[0].content; window.__prompts.push(q);
    if (/strict reviewer/.test(q)) return (q.match(/^\d+\. /gm) || []).map((_, i) => `${i + 1}: SPECIFIC=yes NATURAL=yes`).join('\n');
    if (/^You are Cadence/.test(q)) return 'Looking at the counted facts, you have asked more questions than Maya has. One reading is that she is brief by habit; another is that she is waiting for you to share more. This is interpretation, not something I can know.';
    if (/Write a short profile of how I communicate/.test(q)) return 'Personality. You are witty and thoughtful, with dry humor.\nHow you write. Short messages, no emoji.';
    if (/MY REVISION REQUEST/.test(q)) { const cur = (q.match(/CURRENT MESSAGE\n([\s\S]*?)\n\n/) || [])[1] || ''; return `MESSAGE: ${cur.replace(/\?.*$/, '.').replace(/\.$/, '')}, and honestly that is a rather attractive quality.\nWHY: Added a light flirtatious note and removed the question.`; }
    const anchors = [...q.matchAll(/“([^”]+)”/g)].map((m) => m[1]).filter((a) => q.includes('Build the message around'));
    const a = (anchors[0] || 'that').replace(/^I /, 'you ').replace(/ my /g, ' your ').replace(/ I am /g, ' you are ').replace(/\.$/, '');
    const shapes = [
      (x) => `So ${x}. I have questions, and most of them start with how.`,
      (x) => `I keep coming back to the part where ${x}. That is not a detail a person adds by accident.`,
      (x) => `Somewhere between the lines of “${x}” there is a story, and I suspect it is a good one.`,
      (x) => `Noted: ${x}. I am trying to decide whether that is discipline or a very specific kind of fun.`,
      (x) => `There is a confidence to someone who writes ${x} and just leaves it there. Respect.`,
      (x) => `Reading that ${x}, my first thought was that there has to be an origin story.`,
    ];
    return `MESSAGE: ${shapes[k++ % shapes.length](a)}\nWHY: Built on that detail; invites the story behind it.`;
  });
});

let mayaId;
await step('generate: several distinct, specific suggestions appear on separate cards', async () => {
  mayaId = await page.evaluate(async () => { const s = await import('./js/store.js'); return s.all('match').find((m) => m.name === 'Maya').id; });
  await page.evaluate((id) => { location.hash = `#match/${id}/compose`; }, mayaId); await page.waitForSelector('#generate:not([disabled])');
  await page.$eval('#generate', (b) => b.click()); await page.waitForFunction(() => document.querySelectorAll('.rec').length >= 4 && !document.querySelector('.gen-status .spinner'), { timeout: 20000 });
  const cards = await page.$$eval('.rec', (els) => els.map((e) => ({ approach: e.querySelector('.approach').textContent, text: e.querySelector('.rec-text').textContent, actions: [...e.querySelectorAll('.act span')].map((s) => s.textContent) })));
  assert.equal(cards.length, 4); assert.equal(new Set(cards.map((c) => c.approach)).size, 4); assert.equal(new Set(cards.map((c) => c.text)).size, 4);
  assert.deepEqual(cards[0].actions, ['Copy', 'Edit', 'Enhance', 'Regenerate', 'Save', 'I sent this', 'Like', 'Dislike']);
  assert.ok(cards.every((c) => /radio|attorney|countries|Italy|margarita|board game/i.test(c.text)));
  await shot('06-suggestions');
});

await step('enhance only the second suggestion; the others are untouched; undo restores it', async () => {
  const before = await page.$$eval('.rec .rec-text', (els) => els.map((e) => e.textContent));
  await page.evaluate(() => { [...document.querySelectorAll('.rec')][1].querySelectorAll('.act')[2].click(); }); await sleep(150);
  await clickText('More flirtatious', '.rec .chip'); await type('.rec .panel textarea', 'Remove the final question.'); await shot('07-enhance-panel');
  await clickText('Enhance', '.rec .panel .btn'); await waitText('Before this enhancement'); await sleep(500);
  const after = await page.$$eval('.rec .rec-text', (els) => els.map((e) => e.textContent));
  assert.notEqual(after[1], before[1]); assert.match(after[1], /attractive quality/); assert.deepEqual([after[0], after[2], after[3]], [before[0], before[2], before[3]]);
  await shot('08-enhanced-compare');
  await clickText('Undo', '.rec .compare .btn'); await sleep(200);
  assert.equal((await page.$$eval('.rec .rec-text', (els) => els.map((e) => e.textContent)))[1], before[1]);
});

await step('edit, save, like-with-feedback and copy act on one card only', async () => {
  await page.evaluate(() => { [...document.querySelectorAll('.rec')][0].querySelectorAll('.act')[1].click(); }); await sleep(150);
  await type('.rec .rec-edit', 'Edited by hand about the antique radios.'); await clickText('Save edit'); await sleep(200);
  assert.equal(await page.$eval('.rec .rec-text', (e) => e.textContent), 'Edited by hand about the antique radios.');
  await page.evaluate(() => { [...document.querySelectorAll('.rec')][2].querySelectorAll('.act')[4].click(); }); await sleep(200);
  await page.evaluate(() => { [...document.querySelectorAll('.rec')][3].querySelectorAll('.act')[7].click(); }); await sleep(150);
  await clickText('Too formal', '.rec .chip'); await clickText('Save feedback'); await sleep(300);
  const prefs = await page.evaluate(async () => { const s = await import('./js/store.js'); return s.get('profile', 'me').prefs.map((p) => p.text); });
  assert.ok(prefs.some((p) => /casual/.test(p)));
});

await step('“I sent this” asks for confirmation, then adds the message to the conversation', async () => {
  await page.evaluate(() => { [...document.querySelectorAll('.rec')][0].querySelectorAll('.act')[5].click(); }); await waitText('Add this to the conversation as sent?'); await clickText('Yes, I sent it'); await sleep(300);
  await clickText('Conversation', '.tabs a'); await waitText('sent from a Cadence suggestion');
  assert.equal((await page.$$('.msg.me')).length, 1);
});

await step('a conversation screenshot is read on-device and split into speakers; overlap is removed', async () => {
  // Draw a realistic chat screenshot, then feed it through the same file input a person would use.
  const p2 = await browser.newPage(); await p2.setViewport({ width: 390, height: 700, deviceScaleFactor: 3 });
  await p2.setContent(`<body style="margin:0;background:#fff;font:17px -apple-system,Helvetica,Arial,sans-serif"><div style="padding:16px;display:grid;gap:14px">
    <div style="justify-self:end;max-width:70%;background:#e9e9eb;color:#000;padding:10px 14px;border-radius:18px">Edited by hand about the antique radios.</div>
    <div style="justify-self:start;max-width:70%;background:#e9e9eb;color:#000;padding:10px 14px;border-radius:18px">Ha! The radios started as a pandemic project and got out of hand.</div>
    <div style="justify-self:end;max-width:70%;background:#d9e8ff;color:#000;padding:10px 14px;border-radius:18px">Out of hand how? Are we talking three radios or thirty?</div>
    <div style="justify-self:start;max-width:70%;background:#e9e9eb;color:#000;padding:10px 14px;border-radius:18px">Eleven. My grandmother's is the only one that works.</div></div></body>`);
  await p2.screenshot({ path: `${SHOTS}/chat-input.png` }); await p2.close();
  await clickText('Add screenshots'); const input = await page.waitForSelector('.sheet input[type=file]'); await input.uploadFile(`${SHOTS}/chat-input.png`);
  await waitText('Read the text'); await clickText('Read the text'); await waitText('Check who said what', 90000); await shot('09-ocr-review');
  const items = await page.$$eval('.review-item', (els) => els.map((e) => ({ who: e.classList.contains('me') ? 'me' : 'them', text: e.querySelector('textarea').value })));
  assert.equal(items.length, 3, JSON.stringify(items)); assert.deepEqual(items.map((i) => i.who), ['them', 'me', 'them']);
  assert.match(items[0].text, /pandemic project/); assert.match(items[2].text, /Eleven/); assert.match(await text(), /1 message was already in the history/);
  await clickText('Add 3 messages'); await sleep(400);
  assert.equal((await page.$$('.msg')).length, 4); await shot('10-conversation');
});

await step('reply suggestions answer the latest message; coaching cites counted facts and hedges', async () => {
  await clickText('Compose', '.tabs a'); await page.waitForSelector('#generate:not([disabled])'); await clickText('Reply', '.mode'); await page.$eval('#generate', (b) => b.click());
  await page.waitForFunction(() => document.querySelectorAll('.rec').length >= 2 && !document.querySelector('.gen-status .spinner'), { timeout: 20000 });
  const last = await page.evaluate(() => window.__prompts.filter((q) => /Build the message around/.test(q)).pop());
  assert.match(last, /MAYA: Eleven\. My grandmother/); assert.match(last, /ABOUT ME[\s\S]*Structural engineer/); assert.match(last, /Never use:.*pet names/);
  await clickText('Ask Cadence', '.tabs a'); await clickText('Am I asking too many questions?', '.chip'); await waitText('interpretation, not something I can know');
  const q = await page.evaluate(() => window.__prompts.pop()); assert.match(q, /MEASURED FACTS[\s\S]*Questions asked: I asked/);
});

await step('history keeps every suggestion; saved list shows the saved one', async () => {
  await clickText('History', '.tabs a'); await sleep(300); assert.ok((await page.$$('.rec')).length >= 6); await shot('11-history');
  await page.evaluate(() => { location.hash = '#saved'; }); await sleep(300); assert.equal((await page.$$('.rec')).length, 1);
});

await step('lock and unlock: wrong passphrase refused, data intact afterwards', async () => {
  await page.evaluate(() => { location.hash = '#settings'; }); await waitText('Account and security'); await clickText('Lock now'); await waitText('Welcome back, Tom');
  await (await page.$('input[type=password]')).type('not-the-passphrase'); await clickText('Unlock'); await waitText('That passphrase is not correct');
  await page.$eval('input[type=password]', (e) => { e.value = ''; }); await (await page.$('input[type=password]')).type(PASS); await clickText('Unlock'); await waitText('Recent matches');
  assert.match(await text(), /Maya/);
});

await step('a second account on the same device sees none of the first account’s data', async () => {
  await page.evaluate(() => { location.hash = '#settings'; }); await waitText('Account and security'); await clickText('Lock now'); await waitText('Welcome back'); await clickText('New account');
  await type('input[autocomplete=nickname]', 'Sam'); const pw = await page.$$('input[type=password]'); await pw[0].type('second-passphrase'); await pw[1].type('second-passphrase'); await clickText('Create account');
  await waitText('Save your recovery key'); await page.click('.auth-card input[type=checkbox]'); await clickText('Continue'); await waitText('No matches yet');
  const leak = await page.evaluate(async (id) => { const s = await import('./js/store.js'); return { matches: s.all('match').length, direct: s.get('match', id), recs: s.all('rec').length }; }, mayaId);
  assert.deepEqual(leak, { matches: 0, direct: null, recs: 0 });
  await page.evaluate((id) => { location.hash = `#match/${id}/compose`; }, mayaId); await waitText('That match no longer exists');   // direct navigation
  const raw = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('cadence'); r.onsuccess = () => { const q = r.result.transaction('records').objectStore('records').getAll(); q.onsuccess = () => res(q.result.map((x) => new TextDecoder('latin1').decode(x.ct)).join('|')); }; }));
  assert.ok(!/Maya|radio|attorney|marathon/i.test(raw), 'database must hold only ciphertext');
});

await step('no request left this site during the whole session', async () => {
  assert.deepEqual([...requests], [new URL(BASE).origin]);
});

await step('dark theme and desktop layout render', async () => {
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.device.set('theme', 'dark'); const a = await import('./js/appearance.js'); await a.applyAppearance(); location.hash = '#settings'; });
  await sleep(500); await shot('12-settings-dark');
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 }); await page.reload({ waitUntil: 'networkidle0' }); await waitText('Welcome back');
  await page.select('.auth-card select', await page.$eval('.auth-card select option:first-child', (o) => o.value)); await sleep(200);
  await (await page.$('input[type=password]')).type(PASS); await clickText('Unlock'); await waitText('Account and security'); await page.evaluate(() => { location.hash = '#home'; }); await waitText('Recent matches'); await shot('13-desktop-home-dark');
  await page.evaluate((id) => { location.hash = `#match/${id}/history`; }, mayaId); await sleep(500); await shot('14-desktop-history-dark');
});

await step('service worker caches the app shell so it opens offline', async () => {
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, { timeout: 15000 }).catch(() => page.reload({ waitUntil: 'networkidle0' }));
  await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 15000 });
  await page.setOfflineMode(true); await page.reload({ waitUntil: 'domcontentloaded' }); await waitText('Welcome back'); await page.setOfflineMode(false);
});

console.log(`\n${n} passed, ${failed.length} failed`);
if (problems.length) console.log('Browser problems:\n' + [...new Set(problems)].join('\n'));
await browser.close();
process.exit(failed.length || problems.length ? 1 : 0);
