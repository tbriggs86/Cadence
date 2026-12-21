// Logic tests (Node): text analysis, conversation parsing, encryption/storage, and the
// generation pipeline driven by a scripted stand-in for the model.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import * as T from '../js/text.js';
import * as V from '../js/convo.js';
import * as C from '../js/crypto.js';
import * as store from '../js/store.js';
import * as llm from '../js/llm.js';
import * as G from '../js/generate.js';
import * as X from '../js/context.js';
import { emptyProfile } from '../js/onboarding.js';

let passed = 0; const fails = [];
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { fails.push(name); console.log('FAIL  ' + name + '\n      ' + (e.stack || e).split('\n').slice(0, 4).join('\n      ')); } };
store.settings.iterations = 1000; // fast key derivation for tests only

// ---------- repetition ----------
await test('the three travel questions are recognised as the same question', () => {
  const a = 'What’s the most memorable place you’ve traveled?';
  const b = 'Which travel destination has stayed with you the longest?';
  const c = 'Of all your trips, which one do you remember most fondly?';
  assert.ok(T.similarity(a, b) >= T.SIMILAR_THRESHOLD, 'a~b ' + T.similarity(a, b));
  assert.ok(T.similarity(a, c) >= T.SIMILAR_THRESHOLD, 'a~c ' + T.similarity(a, c));
  assert.ok(T.similarity(b, c) >= T.SIMILAR_THRESHOLD, 'b~c ' + T.similarity(b, c));
});
await test('genuinely different messages are not flagged as repeats', () => {
  const a = 'Thirty-two countries and Italy still wins. I’m curious whether it was the country itself or a particular moment there.';
  const b = 'I appreciate that your solution to needing a change of scenery involved an international departure terminal.';
  const c = 'Between the jazz, vintage furniture and historic neighborhoods, where would I find you on a free evening?';
  assert.ok(T.similarity(a, b) < T.SIMILAR_THRESHOLD); assert.ok(T.similarity(a, c) < T.SIMILAR_THRESHOLD); assert.ok(T.similarity(b, c) < T.SIMILAR_THRESHOLD);
  assert.equal(T.findRepeat(a, [b, c]), null);
});
await test('swapping a few words does not make a message new', () => {
  assert.ok(T.findRepeat('So what got you into restoring old radios in the first place?', ['What first got you into restoring old radios?']));
});
await test('same opening phrase is flagged', () => {
  const r = T.findRepeat('I have to ask about the pottery wheel in your third photo.', ['I have to ask whether the marathon was your idea.']);
  assert.ok(r && /starts the same/.test(r.reason));
});

// ---------- generic / restrictions / sensitivity / attribution ----------
await test('stock questions from the brief are detected as generic', () => {
  for (const q of ['What do you like to do for fun?', 'What is your favorite place to travel?', 'How was your weekend?', 'What is your favorite movie?', 'What is your ideal first date?', 'What makes you happy?', 'What is your favorite food?', 'What are you looking for?', 'Tell me more about yourself.', 'What is something people don’t know about you?', 'What is your biggest passion?', 'What’s something you’re looking forward to?'])
    assert.ok(T.isGeneric(q), q);
  assert.ok(!T.isGeneric('Thirty-two countries and Italy still wins. Was it the country or a particular moment there?'));
});
await test('restrictions: emoji and exclamation limits are fixed, pet names and profanity are reported', () => {
  const r = T.enforceRestrictions('Wow!! That is great!!! 😀😀 Hey babe, damn.', ['emojis', 'exclaim', 'petnames', 'profanity']);
  assert.ok((r.text.match(/!/g) || []).length <= 1, r.text);
  assert.ok((r.text.match(/😀/g) || []).length <= 1);
  assert.ok(r.issues.some((i) => /pet name/.test(i))); assert.ok(r.issues.some((i) => /profanity/.test(i)));
});
await test('sensitive context is detected at two levels', () => {
  assert.equal(T.sensitivity('My dad passed away in March and it has been hard.'), 'heavy');
  assert.equal(T.sensitivity('Since my divorce I finally have weekends back.'), 'delicate');
  assert.equal(T.sensitivity('I just got back from a hike with my dog.'), 'none');
});
await test('claiming the match’s hobby as the user’s own is caught; observing it is not', () => {
  const matchOnly = T.stemSet('She restores antique radios and plays the cello'); const user = T.stemSet('I run and I cook Italian food');
  assert.ok(T.misattribution('I also love restoring antique radios, so we should compare notes.', matchOnly, user));
  assert.ok(T.misattribution('As a fellow cello player I approve.', matchOnly, user));
  assert.equal(T.misattribution('I find it interesting that someone so precise at work restores antique radios for fun.', matchOnly, user), null);
  assert.equal(T.misattribution('I cook a lot of Italian food, though I suspect your radio project takes more patience.', matchOnly, user), null);
});

// ---------- conversation parsing ----------
await test('a borrowed experience in a sentence that never addresses them is caught', () => {
  const matchOnly = T.stemSet('I have been to 32 countries and Italy is my favorite'); const user = T.stemSet('I run half marathons and cook Italian food');
  assert.ok(T.misattribution('I’ve been to some amazing destinations, and Italy takes the top spot.', matchOnly, user));
  assert.equal(T.misattribution('I’ve been running a lot lately, but your 32 countries put my travel to shame.', matchOnly, user), null);
  const mo2 = T.stemSet('I make exceptional margaritas'); 
  assert.ok(T.misattribution('I made an exceptional margarita the other night and wondered how your mind works.', mo2, user));
});
await test('an opening message that asks them out is flagged', () => {
  assert.ok(T.asksOutEarly('I’d love to get to know you better over coffee.'));
  assert.ok(!T.asksOutEarly('Thirty-two countries and Italy still wins. Was it the food or one afternoon?'));
});
await test('pasted conversation with speaker labels is parsed and attributed', () => {
  const m = V.parsePasted('Maya: I finally got the radio working!\nit picked up a jazz station\nMe: That is fantastic.\nYou: What station?\nDelivered\nMaya: KJZZ I think', 'Maya');
  assert.deepEqual(m.map((x) => x.who), ['them', 'me', 'me', 'them']);
  assert.match(m[0].text, /radio working!\nit picked up/);
});
await test('unlabelled paste alternates and is marked as a guess for review', () => {
  const m = V.parsePasted('hey, saw you like climbing\nyes! mostly bouldering\nindoor or outdoor?', 'Maya', 'me');
  assert.deepEqual(m.map((x) => x.who), ['me', 'them', 'me']); assert.ok(m.every((x) => x.guessed));
});
await test('overlapping screenshots do not duplicate messages', () => {
  const existing = [{ who: 'them', text: 'I finally got the radio working!' }, { who: 'me', text: 'That is fantastic.' }];
  const r = V.dropOverlap([{ who: 'me', text: 'That is fantastic.' }, { who: 'them', text: 'It picked up a jazz station' }], existing);
  assert.equal(r.skipped, 1); assert.equal(r.fresh.length, 1);
});
await test('OCR lines are grouped into left/right chat bubbles', () => {
  const b = V.bubblesFromOcr([
    { text: 'Hey, how was the hike? I heard', x0: 60, x1: 700, y0: 100, y1: 130 }, { text: 'it rained all morning', x0: 60, x1: 480, y0: 138, y1: 168 },
    { text: 'Muddy but worth it', x0: 620, x1: 1020, y0: 260, y1: 290 }, { text: 'Delivered', x0: 900, x1: 1040, y0: 300, y1: 318 },
    { text: 'Photos or it did not happen', x0: 60, x1: 560, y0: 420, y1: 450 }], 1080);
  assert.deepEqual(b.map((x) => x.who), ['them', 'me', 'them']);
  assert.equal(b[0].text, 'Hey, how was the hike? I heard it rained all morning');
});
await test('timing advice: unanswered messages, a clear “no”, and painful news', () => {
  const m = { name: 'Maya', messages: [{ who: 'them', text: 'haha yes' }, { who: 'me', text: 'So how was it?' }, { who: 'me', text: 'Hope the week is going well' }] };
  assert.match(V.advise('reengage', m, { gap: '3–6 days' }).block, /unanswered/);
  const n = { name: 'Maya', messages: [{ who: 'me', text: 'Dinner Friday?' }, { who: 'them', text: 'You seem great but I’m not feeling a connection. Wish you the best!' }] };
  assert.match(V.advise('reengage', n, {}).block, /clear “no”/);
  assert.match(V.advise('flirt', { name: 'Maya', messages: [{ who: 'them', text: 'My mom passed away last week.' }] }, {}, 'heavy').block, /painful/);
});

// ---------- encryption and account isolation ----------
let recoveryA;
await test('accounts are created, locked and unlocked; wrong passphrase is rejected', async () => {
  const a = await store.createAccount('Tom', 'correct horse battery'); recoveryA = a.recoveryKey;
  await store.put('match', { id: 'm1', name: 'Maya', notes: 'secret note about Maya' });
  store.lock();
  assert.throws(() => store.all('match'), /locked/i);
  const accounts = await store.listAccounts();
  await assert.rejects(store.unlock(accounts[0].id, 'wrong passphrase'), /not correct/);
  await store.unlock(accounts[0].id, 'correct horse battery');
  assert.equal(store.get('match', 'm1').notes, 'secret note about Maya');
});
await test('stored records are ciphertext: no plaintext in the database', async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('cadence'); r.onsuccess = () => res(r.result); });
  const rows = await new Promise((res) => { const r = db.transaction('records').objectStore('records').getAll(); r.onsuccess = () => res(r.result); });
  assert.ok(rows.length >= 1);
  const dump = rows.map((r) => Buffer.from(r.ct).toString('latin1') + JSON.stringify({ ...r, ct: 0, iv: 0 })).join('|');
  assert.ok(!dump.includes('Maya') && !dump.includes('secret note'));
  const accts = await new Promise((res) => { const r = db.transaction('accounts').objectStore('accounts').getAll(); r.onsuccess = () => res(r.result); });
  assert.ok(!JSON.stringify(accts).includes('correct horse'));
});
await test('a second account cannot read the first account’s data, even by moving records', async () => {
  const first = store.currentAccount().id;
  store.lock();
  await store.createAccount('Sam', 'another passphrase');
  const second = store.currentAccount().id;
  assert.deepEqual(store.all('match'), []);
  assert.equal(store.get('match', 'm1'), null);
  // Attack: copy the first account's encrypted record into the second account's key space.
  const db = await new Promise((res) => { const r = indexedDB.open('cadence'); r.onsuccess = () => res(r.result); });
  const row = await new Promise((res) => { const r = db.transaction('records').objectStore('records').get(`${first}:match:m1`); r.onsuccess = () => res(r.result); });
  await new Promise((res) => { const t = db.transaction('records', 'readwrite'); t.objectStore('records').put({ ...row, k: `${second}:match:m1`, a: second }); t.oncomplete = res; });
  store.lock();
  await assert.rejects(store.unlock(second, 'another passphrase')); // tampered record fails authentication
  await new Promise((res) => { const t = db.transaction('records', 'readwrite'); t.objectStore('records').delete(`${second}:match:m1`); t.oncomplete = res; });
  await store.unlock(second, 'another passphrase');
  assert.deepEqual(store.all('match'), []);
  await store.deleteAccount(second);
  assert.equal((await store.listAccounts()).length, 1);
});
await test('recovery key resets the passphrase and is rotated; old passphrase stops working', async () => {
  const id = (await store.listAccounts())[0].id;
  await assert.rejects(store.unlockWithRecovery(id, 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF', 'new passphrase 1'), /recovery key is not correct/);
  const r = await store.unlockWithRecovery(id, recoveryA.toLowerCase(), 'new passphrase 1');
  assert.notEqual(r.recoveryKey, recoveryA);
  assert.equal(store.get('match', 'm1').name, 'Maya');
  store.lock();
  await assert.rejects(store.unlock(id, 'correct horse battery'));
  await store.unlock(id, 'new passphrase 1');
});
await test('encrypted backup round-trips and rejects a wrong passphrase', async () => {
  const file = await store.exportEncrypted('backup pass');
  assert.ok(!JSON.stringify(file).includes('Maya'));
  await assert.rejects(C.openBackup('nope', file));
  const data = await C.openBackup('backup pass', file);
  assert.equal(data.data.match[0].name, 'Maya');
});

// ---------- generation pipeline with a scripted model ----------
const profile = emptyProfile();
profile.answers = {
  traits: { sel: ['Witty', 'Thoughtful', 'Reserved'] }, len: { value: 3 }, humor: { value: 4 }, emoji: { value: 1 },
  hobbies: { text: 'I run half marathons and cook a lot of Italian food.' }, work: { text: 'I am a structural engineer.' },
  restrictions: { sel: ['Excessive emojis', 'Pet names', 'Excessive exclamation points'] },
};
profile.samples = [{ id: 's1', text: 'Honestly I think the best part of a long run is the sandwich afterwards.', source: 'pasted', createdAt: 1 }];
await G.saveProfile(profile);
await store.put('match', { id: 'maya', name: 'Maya', platform: 'Hinge', facts: [], sources: [], messages: [] });
await G.addSource('maya', { text: 'Corporate attorney.\nI restore antique radios.\nI have been to 32 countries and Italy is my favorite.\nI make exceptional margaritas and I am ruthless at board games.\nI play the cello badly.' });

const script = []; const prompts = [];
llm.setTestEngine(async (messages) => { prompts.push(messages[0].content); const next = script.shift(); if (next === undefined) throw new Error('scripted model ran out of replies'); return typeof next === 'function' ? next(messages[0].content) : next; });

await test('scenario 2: a minimal profile asks for more context instead of inventing', async () => {
  await store.put('match', { id: 'thin', name: 'Jo', facts: [], sources: [], messages: [] });
  const out = await G.generateBatch({ matchId: 'thin', mode: 'start' });
  assert.equal(out.recs.length, 0); assert.match(out.explanation, /knows nothing about Jo/); assert.equal(prompts.length, 0);
});

await test('scenario 1: drafts are specific, distinct in approach, and generic drafts are rejected and rewritten', async () => {
  const p = G.getProfile(); p.options.judge = false; await G.saveProfile(p);
  script.push(
    'MESSAGE: What do you like to do for fun?\nWHY: opener',                                                    // generic -> rejected
    'MESSAGE: Thirty-two countries and Italy still gets the top spot. Was that the food or one particular afternoon?\nWHY: Uses the Italy detail and invites a story.',
    'MESSAGE: Hey babe!!! Love the radios 😀😀\nWHY: x',                                                         // pet name -> rejected
    'MESSAGE: I’m trying to work out whether restoring antique radios is patience or stubbornness. Possibly both.\nWHY: Playful read on the radio hobby.',
    'MESSAGE: A corporate attorney who restores antique radios. I suspect one of those is where you get to break things on purpose.\nWHY: Connects career and hobby.',
    'MESSAGE: I also play the cello badly, so we could start the worst duo in town.\nWHY: shared hobby',          // misattribution -> rejected
    'MESSAGE: Playing the cello badly takes a certain confidence. I respect anyone who commits to that in writing.\nWHY: Warm note on the cello line.',
  );
  const events = [];
  const out = await G.generateBatch({ matchId: 'maya', mode: 'start', count: 4, onEvent: (e) => events.push(e) });
  assert.equal(out.recs.length, 4, JSON.stringify(out.discarded, null, 1));
  assert.equal(new Set(out.recs.map((r) => r.angle)).size, 4);
  for (const r of out.recs) assert.ok(T.specificity(r.text, X.matchKnowledge(store.get('match', 'maya'))) >= 1);
  assert.ok(!out.recs.some((r) => /babe|for fun|I also play/.test(r.text)));
  assert.ok(prompts.some((q) => /PREVIOUS DRAFT WAS REJECTED[\s\S]*generic stock question/.test(q)));
  assert.ok(prompts.some((q) => /REJECTED[\s\S]*pet name/.test(q)));
  assert.ok(prompts.some((q) => /REJECTED[\s\S]*claimed something of Maya’s as my own/.test(q)));
  assert.ok(store.get('match', 'maya').facts.some((f) => f.uses > 0));
  assert.equal(store.get('match', 'maya').messages.length, 0, 'suggestions must not be treated as sent');
});

await test('scenario 7: the prompt keeps the two people’s facts apart', () => {
  const q = prompts[prompts.length - 1];
  const me = q.slice(q.indexOf('ABOUT ME'), q.indexOf('ABOUT MAYA'));
  const her = q.slice(q.indexOf('ABOUT MAYA'), q.indexOf('TASK'));
  assert.match(me, /structural engineer/); assert.ok(!/radio|cello|attorney/.test(me));
  assert.match(her, /antique radios/); assert.ok(!/structural engineer|half marathon/.test(her));
  assert.match(q, /belong to Maya, never to me/);
});

await test('scenario 5: a second round must differ; repeats of earlier suggestions are rejected', async () => {
  const before = store.all('rec').filter((r) => r.matchId === 'maya').map((r) => r.text);
  script.push(
    'MESSAGE: Thirty-two countries and Italy still gets the top spot. Was it the food or one particular afternoon?\nWHY: same',   // repeat -> rejected
    'MESSAGE: Ruthless at board games and exceptional at margaritas sounds like a strategy: serve first, then win.\nWHY: New detail.',
    'MESSAGE: Between the cello and the antique radios, your apartment must sound like a different decade most evenings.\nWHY: Connects two details.',
  );
  const out = await G.generateBatch({ matchId: 'maya', mode: 'start', count: 2 });
  assert.equal(out.recs.length, 2);
  for (const r of out.recs) for (const b of before) assert.ok(T.similarity(r.text, b) < T.SIMILAR_THRESHOLD);
  assert.ok(prompts.some((q) => /REJECTED[\s\S]*too similar to an earlier message/.test(q)));
  assert.match(prompts[prompts.length - 1], /Already used with this person/);
});

await test('scenario 4: enhancing the second suggestion changes only that one and can be undone', async () => {
  const batch = store.all('rec').filter((r) => r.matchId === 'maya' && !r.hidden).sort((a, b) => a.createdAt - b.createdAt).slice(0, 4);
  const snapshot = batch.map((r) => r.text);
  const m = store.get('match', 'maya'); m.facts.push({ id: 'arch', cat: 'Interests', text: 'She loves brutalist architecture.', status: 'confirmed', uses: 0 }); await store.put('match', m);
  script.push(
    'MESSAGE: Restoring antique radios and loving brutalist architecture. Do you just like things built to last?\nWHY: kept a question',   // still a question -> rejected
    'MESSAGE: Restoring antique radios and loving brutalist architecture. You clearly have a thing for what’s built to last, which I find rather attractive.\nWHY: Added architecture, a little flirtation, no question.',
  );
  const out = await G.enhance(batch[1].id, { text: 'Make this slightly more flirtatious, incorporate her interest in architecture, and remove the final question.' });
  assert.ok(out.rec, out.explanation);
  assert.match(out.rec.text, /architecture/); assert.ok(!out.rec.text.includes('?'));
  const after = batch.map((r) => store.get('rec', r.id).text);
  assert.deepEqual([after[0], after[2], after[3]], [snapshot[0], snapshot[2], snapshot[3]]);
  assert.equal(out.rec.versions.length, 2); assert.equal(out.rec.versions[0].text, snapshot[1]);
  const restored = await G.setVersion(batch[1].id, 0);
  assert.equal(restored.text, snapshot[1]);
  assert.match(prompts[prompts.length - 1], /OTHER SUGGESTIONS ON MY SCREEN/);
});

await test('scenario 8: painful news gets empathy; a joking draft is rejected', async () => {
  const m = store.get('match', 'maya');
  m.messages = [{ id: 'a', who: 'me', text: 'How did the radio turn out?' }, { id: 'b', who: 'them', text: 'Honestly a rough week. My grandmother passed away on Tuesday, the radio was hers.' }];
  await store.put('match', m);
  assert.match(G.preflight({ matchId: 'maya', mode: 'flirt' }).block, /painful/);
  script.push(
    'MESSAGE: Haha well at least the radio still works, lol. Drinks to cheer you up, gorgeous?\nWHY: x',
    'MESSAGE: I’m so sorry about your grandmother. It means something that the radio you brought back to life was hers.\nWHY: Acknowledges the loss and the radio.',
    'MESSAGE: That is a lot to carry in one week. No need to reply, I just wanted you to know I’m thinking of you and of your grandmother’s radio.\nWHY: Low-pressure support.',
  );
  const out = await G.generateBatch({ matchId: 'maya', mode: 'continue', count: 2 });
  assert.equal(out.recs.length, 2);
  assert.ok(out.recs.every((r) => !T.hasLevity(r.text) && !T.hasFlirt(r.text)));
  assert.ok(out.recs.every((r) => ['natural', 'warm', 'thoughtful', 'statement', 'meaningful'].includes(r.angle)));
  assert.ok(prompts.some((q) => /shared something painful[\s\S]*No jokes, no flirting/.test(q)));
});

await test('“I sent this” is the only way a suggestion enters the conversation, and it becomes a voice sample', async () => {
  const rec = store.all('rec').filter((r) => r.matchId === 'maya' && r.mode === 'continue')[0];
  const n = store.get('match', 'maya').messages.length;
  await G.markSent(rec.id);
  const m = store.get('match', 'maya');
  assert.equal(m.messages.length, n + 1); assert.equal(m.messages[n].who, 'me'); assert.equal(m.messages[n].text, rec.text);
  assert.ok(G.getProfile().samples.some((s) => s.text === rec.text && s.source === 'sent'));
});

await test('scenario 12: feedback becomes editable preferences that appear in later prompts', async () => {
  const rec = store.all('rec').filter((r) => r.matchId === 'maya' && !r.sent)[0];
  await G.giveFeedback(rec.id, ['formal', 'never'], 'Never mention her job in an opener.');
  const p = G.getProfile();
  assert.ok(p.prefs.some((x) => /casual/.test(x.text))); assert.ok(p.prefs.some((x) => /Never mention her job/.test(x.text))); assert.ok(p.never.includes(rec.text));
  script.push('MESSAGE: Your grandmother’s radio picking up jazz again feels like the right ending for that project.\nWHY: radio');
  await G.generateBatch({ matchId: 'maya', mode: 'deeper', count: 1 });
  assert.match(prompts[prompts.length - 1], /WHAT I HAVE TOLD YOU ABOUT PAST SUGGESTIONS[\s\S]*casual[\s\S]*Never mention her job/);
});

await test('scenario 6: different user profiles produce different instructions for the same match', async () => {
  const base = { match: store.get('match', 'maya'), mode: 'start', angle: 'playful', anchors: [{ text: 'I restore antique radios.' }], tier: 'computer', sens: 'none' };
  const a = emptyProfile(); a.answers = { traits: { sel: ['Sarcastic', 'Witty'] }, len: { value: 1 }, formal: { value: 1 }, caps: { sel: ['Mostly lowercase'] } }; a.samples = [{ id: '1', text: 'ok that is objectively the best taco take i have heard', source: 'pasted' }];
  const b = emptyProfile(); b.answers = { traits: { sel: ['Romantic', 'Philosophical'] }, len: { value: 5 }, formal: { value: 4 }, vocab: { value: 5 } }; b.samples = [{ id: '1', text: 'I have always believed the best conversations wander somewhere neither person expected.', source: 'pasted' }];
  const pa = X.draftPrompt({ ...base, profile: a }), pb = X.draftPrompt({ ...base, profile: b });
  assert.match(pa, /Sarcastic[\s\S]*keeps messages short[\s\S]*mostly in lowercase/); assert.match(pa, /At most 160 characters/);
  assert.match(pb, /Romantic[\s\S]*fuller, more detailed[\s\S]*sophisticated vocabulary/); assert.match(pb, /At most 480 characters/);
  assert.match(pa, /best taco take/); assert.match(pb, /wander somewhere/);
});

await test('scenario 3: long conversations are summarised and the notes travel with later prompts', async () => {
  const m = store.get('match', 'maya');
  m.messages = Array.from({ length: 26 }, (_, i) => ({ id: 'x' + i, who: i % 2 ? 'them' : 'me', text: i === 3 ? 'My sister and I once got lost in Lisbon for nine hours and it was the best day of the trip.' : `Message number ${i} about the pottery class and the allotment.` }));
  m.messages.push({ id: 'last', who: 'them', text: 'Anyway, the allotment finally has tomatoes.' });
  m.memory = null; await store.put('match', m);
  script.push('TOPICS COVERED: pottery class, allotment, Lisbon trip\nMAYA TOLD ME: got lost in Lisbon for nine hours with her sister\nTHREADS WORTH RETURNING TO: Lisbon story',
    'MESSAGE: Tomatoes at last. After getting lost in Lisbon for nine hours, an allotment that stays put must feel restful.\nWHY: Calls back to Lisbon.');
  const out = await G.generateBatch({ matchId: 'maya', mode: 'continue', count: 1 });
  assert.equal(out.recs.length, 1);
  assert.equal(store.get('match', 'maya').memory.upto, 15);
  const q = prompts[prompts.length - 1];
  assert.match(q, /Earlier in our conversation \(notes\)[\s\S]*Lisbon/); assert.match(q, /MAYA: Anyway, the allotment finally has tomatoes/);
  assert.ok(q.length < 9000, 'prompt stays within budget: ' + q.length);
});

await test('organising facts drops anything the profile text does not support', async () => {
  script.push('Career | Maya is a corporate attorney.\nHobbies | Maya restores antique radios.\nTravel | Maya has been to 32 countries and Italy is her favorite.\nPets | Maya has two golden retrievers.\nHumor | (possibly) Maya is competitive about board games.');
  const facts = await G.organiseFacts('maya');
  assert.ok(facts.some((f) => /attorney/.test(f.text) && f.cat === 'Career'));
  assert.ok(!facts.some((f) => /retriever/.test(f.text)), 'invented pet must be dropped');
  assert.ok(facts.some((f) => f.status === 'possible' && /board games/.test(f.text)));
});

await test('second-opinion review: a draft judged generic is rewritten', async () => {
  const p = G.getProfile(); p.options.judge = true; await G.saveProfile(p);
  await store.put('match', { id: 'ana', name: 'Ana', facts: [], sources: [], messages: [] });
  await G.addSource('ana', { text: 'I keep bees on my roof.\nI teach high school physics.\nI am learning Portuguese for a trip to Lisbon.' });
  const reply = (q) => {
    if (/strict reviewer/.test(q)) { const n = (q.match(/^\d+\. /gm) || []).length; return Array.from({ length: n }, (_, i) => `${i + 1}: SPECIFIC=${/Teaching (high school )?physics all day/.test(q.split('\n').find((l) => l.startsWith(`${i + 1}. `)) || '') ? 'no' : 'yes'} NATURAL=yes`).join('\n'); }
    const anchor = (q.match(/Build the message around[^“]*“([^”]*)”/) || [])[1] || '';
    if (/REJECTED/.test(q)) return 'MESSAGE: Teaching high school physics means explaining gravity to people actively testing it. I’d like to hear the best excuse you’ve been given.\nWHY: physics, invites a story';
    if (/bees/.test(anchor)) return 'MESSAGE: Keeping bees on your roof feels like a commitment the neighbours also signed up for.\nWHY: bees';
    if (/physics/.test(anchor)) return 'MESSAGE: Teaching physics all day sounds like a lot of energy.\nWHY: physics';
    return 'MESSAGE: Learning Portuguese for a Lisbon trip is the kind of preparation I admire and rarely manage.\nWHY: Portuguese';
  };
  script.push(reply, reply, reply, reply, reply, reply);
  const out = await G.generateBatch({ matchId: 'ana', mode: 'start', count: 2 });
  script.length = 0;
  assert.equal(out.recs.length, 2); assert.ok(out.recs.some((r) => /best excuse/.test(r.text) && r.review && r.review.rewritten), JSON.stringify(out.recs.map((r) => [r.text, r.review])));
});

await test('output parser handles stray formatting from small models', () => {
  assert.equal(G.parseDraft('Sure, here is the message:\nMESSAGE: "Hello there, radio person."\nWHY: because').text, 'Hello there, radio person.');
  assert.equal(G.parseDraft('**MESSAGE:** Rooftop bees, really? WHY: it uses bees').text, 'Rooftop bees, really?');
  assert.equal(G.parseDraft('Rooftop bees, really?\n\n(Note: this message is playful)').text, 'Rooftop bees, really?');
});

await test('every listed model exists in the vendored runtime with the pinned runtime file', async () => {
  const { MODELS } = await import('../js/models.js');
  const lib = await import('../vendor/web-llm/index.js');
  for (const m of MODELS) for (const v of Object.values(m.variants)) {
    const rec = lib.prebuiltAppConfig.model_list.find((r) => r.model_id === v.id);
    assert.ok(rec, v.id); assert.equal(rec.model_lib, v.lib); assert.ok(lib.isValidSRI(v.sri));
    assert.ok(Math.abs(rec.vram_required_MB - v.vramMB) < 2);
  }
});

await test('a model discarded by the GPU is reloaded once and the request still succeeds', async () => {
  let calls = 0;
  llm.setTestEngine(async () => { calls++; if (calls === 1) throw new Error('The current Object has already been disposed'); return 'recovered'; });
  assert.equal(await llm.complete('hello'), 'recovered'); assert.equal(calls, 2);
  calls = 0;
  llm.setTestEngine(async () => { calls++; throw new Error('Device was lost'); });
  await assert.rejects(llm.complete('hello'), /stopped working twice[\s\S]*Details for support[\s\S]*Device was lost/); assert.equal(calls, 2);
  llm.setTestEngine(async () => { throw new Error('something else'); });
  await assert.rejects(llm.complete('hello'), /something else/);
});

await test('Groq: key format, streaming, per-minute wait, daily limit, and keys stay out of exports', async () => {
  const cloud = await import('../js/cloud.js');
  await assert.rejects(cloud.setKey('sk-not-groq'), /start with “gsk_”/);
  await cloud.setKey('gsk_' + 'a'.repeat(40));
  assert.ok(cloud.hasKey());
  assert.ok(!JSON.stringify(store.exportData()).includes('gsk_'), 'API key must not be exported');
  const sse = (parts) => new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } }), { status: 200 });
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    if (calls.length === 1) return new Response(JSON.stringify({ error: { message: 'Rate limit reached ... tokens per minute (TPM). Please try again in 0.2s.' } }), { status: 429 });
    if (calls.length === 2) return new Response(JSON.stringify({ error: { message: 'include_reasoning is not supported' } }), { status: 400 });
    return sse(['data: {"choices":[{"delta":{"content":"MESSAGE: Hel"}}]}\n', 'data: {"choices":[{"delta":{"content":"lo there"}}]}\n\ndata: [DONE]\n']);
  };
  const waits = [];
  try {
    const out = await cloud.chat('prompt', { max_tokens: 100, onWait: (s) => waits.push(s) });
    assert.equal(out, 'MESSAGE: Hello there');
    assert.equal(waits.length, 1);
    assert.equal(calls[0].model, 'openai/gpt-oss-120b'); assert.equal(calls[0].reasoning_effort, 'low');
    assert.equal(calls[2].reasoning_effort, undefined, 'optional reasoning parameters dropped after a 400 about them');
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Rate limit reached for model in organization on tokens per day (TPD): Limit 200000' } }), { status: 429 });
    await assert.rejects(cloud.chat('p'), /today’s free Groq allowance/);
    globalThis.fetch = async () => new Response('{"error":{"message":"Invalid API Key"}}', { status: 401 });
    await assert.rejects(cloud.chat('p'), /rejected your API key/);
  } finally { globalThis.fetch = realFetch; await cloud.setKey(''); }
  assert.ok(!cloud.hasKey());
});

await test('Export for Claude: readable, attributed documents with no secrets', async () => {
  const { claudeExport } = await import('../js/export-md.js');
  const cloud = await import('../js/cloud.js');
  await cloud.setKey('gsk_' + 'b'.repeat(40));
  const files = claudeExport({ profile: G.getProfile(), matches: store.all('match'), recs: store.all('rec'), accountName: 'Tom' });
  const voice = files[0].text, mayas = files.filter((f) => /maya/.test(f.name)), maya = mayas.map((f) => f.text).find((t) => /Hinge/.test(t));
  assert.equal(mayas.length, 2); assert.ok(mayas.some((f) => f.name === 'cadence-match-maya-2.md'), 'two matches with the same name get distinct files');
  assert.equal(files[0].name, 'cadence-my-voice.md');
  assert.match(voice, /# My Voice — Tom/); assert.match(voice, /Witty, Thoughtful, Reserved/); assert.match(voice, /structural engineer/i); assert.match(voice, /Writing samples/);
  assert.match(voice, /Message length:\*\* In the middle|Message length:\*\* \d\/5/);
  assert.match(maya, /# Match — Maya/); assert.match(maya, /belong to Maya, never to me/); assert.match(maya, /antique radios/i); assert.match(maya, /\*\*Maya:\*\*/);
  for (const f of files) { assert.ok(!f.text.includes('gsk_'), 'no API key'); assert.ok(!/undefined|\[object Object\]/.test(f.text), f.name + ' has no rendering glitches'); }
  assert.ok(!/radio|cello|attorney/i.test(voice.split('## Writing samples')[0]), 'the match’s details never appear in the description of me');
  assert.match(voice, /Copy the style, never the facts/);
  await cloud.setKey('');
});

await test('deleting the account removes every record', async () => {
  const id = store.currentAccount().id;
  await store.deleteAccount(id);
  const db = await new Promise((res) => { const r = indexedDB.open('cadence'); r.onsuccess = () => res(r.result); });
  const n = await new Promise((res) => { const r = db.transaction('records').objectStore('records').count(); r.onsuccess = () => res(r.result); });
  assert.equal(n, 0); assert.equal(store.isUnlocked(), false);
});

console.log(`\n${passed} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
