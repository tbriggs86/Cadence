// Cadence — the My Voice interview and the personal communication profile.
import * as store from '../store.js';
import * as llm from '../llm.js';
import * as G from '../generate.js';
import { SECTIONS, voiceParts, completeness } from '../onboarding.js';
import { allSamples } from '../context.js';
import { h, btn, icon, toast, textarea, chips, clear, confirmDialog, go, sheet, field } from '../ui.js';

let saveTimer = null;
function saver(profile) {
  return () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => G.saveProfile(profile).catch((e) => toast(e.message, 'error')), 350); };
}
const flush = async (profile) => { clearTimeout(saveTimer); await G.saveProfile(profile); };

function question(q, profile, save) {
  const a = (profile.answers[q.id] ||= {});
  if (q.type === 'multi' || q.type === 'single') {
    return h('div', { class: 'q-block' }, h('div', { class: 'label' }, q.label),
      chips(q.options, a.sel || [], { multi: q.type === 'multi', onChange: (v) => { a.sel = v; save(); } }));
  }
  if (q.type === 'scale') {
    const dots = h('div', { class: 'scale', role: 'radiogroup', 'aria-label': q.label });
    const draw = () => { clear(dots); for (let i = 1; i <= 5; i++) dots.append(h('button', { type: 'button', role: 'radio', 'aria-checked': String(a.value === i), 'aria-label': `${i} of 5`, class: 'dot' + (a.value === i ? ' on' : ''), onClick: () => { a.value = a.value === i ? 0 : i; save(); draw(); } })); };
    draw();
    return h('div', { class: 'q-block scale-q' }, h('div', { class: 'label' }, q.label), h('div', { class: 'scale-row' }, h('span', { class: 'end-label' }, q.low), dots, h('span', { class: 'end-label right' }, q.high)));
  }
  if (q.type === 'samples') {
    const list = h('div', { class: 'sample-list' });
    const ta = textarea({ placeholder: q.placeholder, rows: 2 });
    const draw = () => { clear(list); (profile.samples || []).filter((s) => s.source === 'pasted').forEach((s) => list.append(h('div', { class: 'sample' }, h('span', { class: 'grow' }, s.text), h('button', { class: 'icon-btn', 'aria-label': 'Remove sample', onClick: () => { profile.samples = profile.samples.filter((x) => x.id !== s.id); save(); draw(); } }, icon('trash', 16))))); };
    draw();
    return h('div', { class: 'q-block' }, h('div', { class: 'label' }, q.label), h('p', { class: 'muted small' }, 'Real messages you’ve sent to anyone: texts, dating-app replies, anything that sounds like you. Three to six is plenty.'), list,
      h('div', { class: 'row gap' }, ta, btn('Add', () => { const t = ta.value.trim(); if (!t) return; (profile.samples ||= []).push({ id: store.uid(), text: t, source: 'pasted', createdAt: Date.now() }); ta.value = ''; save(); draw(); }, { kind: 'primary', small: true })));
  }
  const ta = textarea({ placeholder: q.placeholder || (q.type === 'scenario' ? 'Type it the way you’d really send it.' : ''), rows: q.rows || 2 });
  ta.value = a.text || ''; ta.addEventListener('input', () => { a.text = ta.value; save(); });
  return h('label', { class: 'q-block' }, h('div', { class: 'label' }, q.label), ta);
}

function sectionForm(section, profile, save) {
  return h('div', { class: 'section-form' }, h('p', { class: 'muted' }, section.intro), section.questions.map((q) => question(q, profile, save)));
}

function interview(root, profile, startAt = 0) {
  let i = startAt;
  const save = saver(profile);
  const draw = () => {
    clear(root);
    const s = SECTIONS[i];
    root.append(h('header', { class: 'page-head' }, h('p', { class: 'eyebrow' }, `My Voice · ${i + 1} of ${SECTIONS.length}`), h('h1', null, s.title),
      h('div', { class: 'bar' }, h('i', { style: { width: `${((i + 1) / SECTIONS.length) * 100}%` } }))),
      sectionForm(s, profile, save),
      h('div', { class: 'row between gap sticky-foot' },
        i > 0 ? btn('Back', async () => { await flush(profile); i--; draw(); window.scrollTo(0, 0); }) : btn('Finish later', async () => { await flush(profile); go('#home'); }),
        btn(i === SECTIONS.length - 1 ? 'Finish' : 'Next', async () => {
          await flush(profile);
          if (i < SECTIONS.length - 1) { i++; draw(); window.scrollTo(0, 0); }
          else { profile.onboarded = true; await G.saveProfile(profile); toast('My Voice saved'); clear(root); render(root); window.scrollTo(0, 0); }
        }, { kind: 'primary' })));
  };
  draw();
}

function editSection(sectionId, onDone) {
  const profile = G.getProfile();
  const s = SECTIONS.find((x) => x.id === sectionId);
  const close = sheet({ title: s.title, wide: true, onClose: async () => { await flush(profile); onDone(); },
    body: h('div', null, sectionForm(s, profile, saver(profile)), h('div', { class: 'row end top' }, btn('Done', () => close(), { kind: 'primary' }))) });
}

export function render(root, params = []) {
  const profile = G.getProfile();
  if (!profile.onboarded && params[0] !== 'review') { interview(root, profile, Math.max(0, SECTIONS.findIndex((s) => s.questions.some((q) => { const a = profile.answers[q.id]; return !(a && ((a.sel && a.sel.length) || a.text || a.value)); })))); return; }
  const rerender = () => { clear(root); render(root, params); };
  const v = voiceParts(profile);
  const comp = completeness(profile);
  root.append(h('header', { class: 'page-head' }, h('h1', null, 'My Voice'), h('p', { class: 'muted' }, `How Cadence understands you. Everything here is editable, and ${Math.round(comp.ratio * 100)}% of the interview is filled in.`)));

  // Summary
  const sum = profile.summary;
  const sumCard = h('div', { class: 'card voice-summary' }, h('h2', null, 'Your communication profile'));
  if (sum && sum.text) {
    sumCard.append(h('div', { class: 'summary-text' }, sum.text.split(/\n+/).map((p) => h('p', null, p))),
      sum.confirmed === null || sum.confirmed === undefined ? h('div', { class: 'confirm' }, h('span', null, 'Is this accurate?'), btn('Yes, that’s me', async () => { const p = G.getProfile(); p.summary.confirmed = true; await G.saveProfile(p); rerender(); toast('Cadence will write from this profile'); }, { small: true, kind: 'primary' }), btn('Not quite', () => editSummary(), { small: true })) :
        h('p', { class: 'muted small' }, sum.confirmed ? 'You confirmed this is accurate. It’s included when Cadence writes.' : 'You said this isn’t accurate, so Cadence ignores it and relies on your answers and samples.'));
  } else sumCard.append(h('p', { class: 'muted' }, llm.hasModel() ? 'Cadence can write a short summary of how you communicate, for you to check and correct.' : 'Once the AI model is installed, Cadence can write a short summary of how you communicate for you to check. Your answers and samples are already used either way.'));
  const live = h('div', { class: 'summary-text live' });
  sumCard.append(live, h('div', { class: 'row gap wrap' },
    btn(sum && sum.text ? 'Recalibrate My Voice' : 'Write my profile', async () => {
      if (!llm.hasModel()) return toast('Install the AI model in Settings first', 'error');
      live.textContent = 'Writing on this device…';
      try { await G.writeVoiceSummary((t) => { live.textContent = t; }); rerender(); } catch (e) { live.textContent = ''; if (!(e instanceof llm.CancelledError)) toast(e.message, 'error'); }
    }, { small: true, icon: 'refresh', kind: sum && sum.text ? '' : 'primary' }),
    sum && sum.text ? btn('Edit My Voice', () => editSummary(), { small: true, icon: 'edit' }) : null));
  root.append(sumCard);

  function editSummary() {
    const ta = textarea({ rows: 10 }); ta.value = (profile.summary && profile.summary.text) || '';
    const close = sheet({ title: 'Edit My Voice', wide: true, body: h('div', null, h('p', { class: 'muted' }, 'Correct anything that’s wrong. Your edited version is treated as confirmed.'), ta,
      h('div', { class: 'row between gap top' }, btn('This isn’t accurate — ignore it', async () => { const p = G.getProfile(); p.summary = { ...(p.summary || {}), confirmed: false }; await G.saveProfile(p); close(); rerender(); }, { small: true }),
        btn('Save', async () => { const p = G.getProfile(); p.summary = { text: ta.value.trim(), at: Date.now(), confirmed: true, edited: true }; await G.saveProfile(p); close(); rerender(); }, { kind: 'primary', small: true }))) });
  }

  // Interview sections
  root.append(h('h2', { class: 'section-title' }, 'Your answers'));
  const preview = {
    goals: v.goals.join(', '), traits: [v.traits.join(', '), v.traitsText].filter(Boolean).join(' — '), style: [v.style, v.styleText].filter(Boolean).join(' — '),
    humor: [v.humor.join(', '), v.flirtWhen, v.humorText].filter(Boolean).join(' — '), life: v.life.map(([l, t]) => `${l}: ${t}`).join(' · '), values: v.values.map(([l, t]) => `${l}: ${t}`).join(' · '),
    samples: `${allSamples(profile).length} sample${allSamples(profile).length === 1 ? '' : 's'}`, avoid: [v.restrictions.join(', '), v.restrictionsText].filter(Boolean).join(' — '),
  };
  const titles = { goals: 'Update Dating Goals', traits: 'Personality', style: 'Communication Preferences', humor: 'Humor and Flirtation', life: 'Add Personal Information', values: 'Values and Boundaries', samples: 'Add Writing Samples', avoid: 'Communication Restrictions' };
  root.append(h('div', { class: 'list' }, SECTIONS.map((s) => h('button', { class: 'row-btn', onClick: () => editSection(s.id, rerender) }, h('div', { class: 'grow' }, h('strong', null, titles[s.id]), h('div', { class: 'muted small clamp2' }, preview[s.id] || 'Not answered yet')), icon('right', 18)))));

  // Samples
  const samples = (profile.samples || []);
  const label = { pasted: 'You pasted this', sent: 'You sent this', edited: 'Your edit of a suggestion', liked: 'You said this sounds like you' };
  root.append(h('h2', { class: 'section-title' }, 'Writing samples'), h('p', { class: 'muted small' }, 'Cadence imitates these more than anything else. Messages you confirm as sent are added automatically (the most recent 14 learned samples are kept).'));
  if (!samples.length) root.append(h('p', { class: 'muted' }, 'No samples yet.'));
  else root.append(h('ul', { class: 'prefs' }, [...samples].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((s) => h('li', null, h('div', { class: 'grow' }, h('div', null, s.text), h('span', { class: 'muted small' }, label[s.source] || s.source)),
    h('button', { class: 'icon-btn', 'aria-label': 'Remove sample', onClick: async () => { const p = G.getProfile(); p.samples = p.samples.filter((x) => x.id !== s.id); await G.saveProfile(p); rerender(); } }, icon('trash', 16))))));
  root.append(btn('Add Writing Samples', () => editSection('samples', rerender), { small: true, icon: 'plus' }));

  // Learned preferences
  const prefs = profile.prefs || [];
  root.append(h('h2', { class: 'section-title' }, 'Review Learned Preferences'), h('p', { class: 'muted small' }, 'Built from your feedback, edits and repeated requests. Each line is passed to the model when it writes. Switch one off, reword it or delete it.'));
  const prefList = h('ul', { class: 'prefs' });
  prefs.forEach((p) => {
    const toggle = h('input', { type: 'checkbox', checked: !p.off, 'aria-label': 'Use this preference', onChange: async (e) => { const pr = G.getProfile(); pr.prefs.find((x) => x.id === p.id).off = !e.target.checked; await G.saveProfile(pr); } });
    prefList.append(h('li', null, toggle, h('div', { class: 'grow' }, h('div', null, p.text), h('span', { class: 'muted small' }, p.source || '')),
      h('button', { class: 'icon-btn', 'aria-label': 'Edit', onClick: () => prefSheet(p) }, icon('edit', 16)),
      h('button', { class: 'icon-btn', 'aria-label': 'Delete', onClick: async () => { const pr = G.getProfile(); pr.prefs = pr.prefs.filter((x) => x.id !== p.id); await G.saveProfile(pr); rerender(); } }, icon('trash', 16))));
  });
  (profile.never || []).forEach((n, i) => prefList.append(h('li', null, h('div', { class: 'grow' }, h('div', null, 'Never suggest anything like: “' + n + '”'), h('span', { class: 'muted small' }, 'From your feedback')),
    h('button', { class: 'icon-btn', 'aria-label': 'Delete', onClick: async () => { const pr = G.getProfile(); pr.never.splice(i, 1); await G.saveProfile(pr); rerender(); } }, icon('trash', 16)))));
  if (!prefs.length && !(profile.never || []).length) root.append(h('p', { class: 'muted' }, 'Nothing learned yet. Use Like, Dislike and Enhance on suggestions and Cadence will adapt.'));
  root.append(prefList, btn('Add a preference', () => prefSheet(null), { small: true, icon: 'plus' }));

  function prefSheet(p) {
    const ta = textarea({ rows: 2, placeholder: 'For example: “I never open with a compliment.”' }); ta.value = p ? p.text : '';
    const close = sheet({ title: p ? 'Edit preference' : 'Add a preference', body: h('div', null, ta, h('div', { class: 'row end top' }, btn('Save', async () => {
      const t = ta.value.trim(); if (!t) return;
      const pr = G.getProfile(); pr.prefs = pr.prefs || [];
      if (p) pr.prefs.find((x) => x.id === p.id).text = t; else pr.prefs.push({ id: store.uid(), text: t, source: 'You added this', at: Date.now() });
      await G.saveProfile(pr); close(); rerender();
    }, { kind: 'primary' }))) });
  }

  root.append(h('h2', { class: 'section-title' }, 'Start over'), h('div', { class: 'row gap wrap' },
    btn('Retake the interview', async () => { const p = G.getProfile(); p.onboarded = false; await G.saveProfile(p); clear(root); interview(root, p, 0); window.scrollTo(0, 0); }, { small: true }),
    btn('Clear learned preferences', async () => {
      if (!(await confirmDialog('Clear everything Cadence has learned?', { danger: true, confirmLabel: 'Clear', detail: 'Removes learned preferences, “never suggest” entries and samples learned from sent or liked messages. Your interview answers and pasted samples stay.' }))) return;
      const p = G.getProfile(); p.prefs = []; p.never = []; p.requestLog = {}; p.samples = (p.samples || []).filter((s) => s.source === 'pasted'); await G.saveProfile(p); rerender(); toast('Learned preferences cleared');
    }, { small: true, kind: 'danger' }),
    btn('Reset Personalization', async () => {
      if (!(await confirmDialog('Reset My Voice completely?', { danger: true, confirmLabel: 'Reset', detail: 'Erases your interview answers, samples, summary and learned preferences. Matches and conversations are not affected.' }))) return;
      const { emptyProfile } = await import('../onboarding.js'); await G.saveProfile(emptyProfile()); rerender();
    }, { small: true, kind: 'danger' })));
}
