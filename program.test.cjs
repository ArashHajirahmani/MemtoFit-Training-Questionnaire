const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
const entry = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(src => src.includes('memtofitGate'));

async function landing(plan, today, search) {
  const elements = {};
  const document = {getElementById(id) {
    if (!elements[id]) {
      const classes = new Set(id === 'program-link' ? ['is-disabled'] : []);
      elements[id] = {hidden: true, textContent: '', addEventListener() {}, setAttribute() {}, removeAttribute() {},
        classList: {add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x)}};
    }
    return elements[id];
  }};
  const row = {answers: '**Name:** Test', plan};
  let destination = '';
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [today.getTime()])); } }
  vm.runInNewContext(entry, {document, Date: Clock, location: {search: search || "", replace(url) {destination = url;}},
    memtofitGate: {start: async () => ({id: 'test-slot', name: 'test', row})},
    memtofitSlot: {load: async () => row}, memtofitCrypto: {decryptPlan: async (_, html) => html}});
  for (let i = 0; i < 8; i++) await Promise.resolve();
  return {destination, elements};
}

async function landingInstall(plan, today, mode) {
  const elements = {};
  const document = {getElementById(id) {
    if (!elements[id]) {
      const classes = new Set(id === 'program-link' ? ['is-disabled'] : []);
      elements[id] = {hidden: true, textContent: '', addEventListener() {}, setAttribute() {}, removeAttribute() {},
        classList: {add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x)}};
    }
    return elements[id];
  }};
  const row = {answers: '**Name:** Test', plan};
  let destination = '';
  let shown = false;
  let release;
  const paused = new Promise(resolve => { release = () => resolve(false); });
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [today.getTime()])); } }
  vm.runInNewContext(entry, {document, Date: Clock, location: {search: "", replace(url) {destination = url;}},
    memtofitGate: {start: async () => ({id: 'test-slot', name: 'test', row})},
    memtofitSlot: {load: async () => row}, memtofitCrypto: {decryptPlan: async (_, html) => html},
    memtofitInstall: {
      gate: async () => mode,
      showButton() { shown = true; },
      pause() { return paused; },
      whenInstalled() {}
    }});
  for (let i = 0; i < 12; i++) await Promise.resolve();
  return {
    get destination() { return destination; },
    shown,
    elements,
    async release() {
      release();
      for (let i = 0; i < 6; i++) await Promise.resolve();
    }
  };
}

(async () => {
  const html = '<h1>Test’s Gym</h1><p data-start="2026-10-26" data-weeks="12"></p>';
  for (const today of [new Date(2026, 9, 20), new Date(2026, 9, 26), new Date(2026, 11, 28)]) {
    assert.equal((await landing(html, today)).destination, 'program.html?s=test-slot', 'pre-start and weeks 1–10 open program');
  }
  for (const today of [new Date(2027, 0, 4), new Date(2027, 0, 11)]) {
    const result = await landing(html, today);
    assert.equal(result.destination, '', 'weeks 11–12 show choices');
    assert.match(result.elements.guide.textContent, /nearly finished/);
    assert.equal(result.elements['program-link'].classList.contains('is-disabled'), false);
  }
  const done = await landing(html, new Date(2027, 0, 18));
  assert.match(done.elements.guide.textContent, /program is finished/);
  const empty = await landing('', new Date(2026, 9, 20));
    assert.match(empty.elements.guide.textContent, /Start with your training profile/);
  assert.equal(empty.elements['program-link'].classList.contains('is-disabled'), true);
  const legacy = await landing(html.replace('data-weeks="12"', 'data-weeks=""'), new Date(2026, 9, 20));
  assert.equal(legacy.destination, '', 'unknown legacy dates retain accessible choices');

  const mid = new Date(2026, 9, 26);
  for (const mode of ['skip', 'installed']) {
    const straight = await landingInstall(html, mid, mode);
    assert.equal(straight.destination, 'program.html?s=test-slot', mode + ' still opens the program immediately');
    assert.equal(straight.shown, false, mode + ' does not offer install');
  }
  const menu = await landing(html, mid, '?s=test-slot&home=1');
  assert.equal(menu.destination, '', 'opening the title stays on the main page');
  assert.equal(menu.elements.choices.hidden, false);
  assert.equal(menu.elements.guide.textContent, '');
  assert.equal(menu.elements.guide.hidden, true);
  const offered = await landingInstall(html, mid, 'offer');
  assert.equal(offered.destination, 'program.html?s=test-slot', 'an install offer does not delay the program');
  assert.equal(offered.shown, false, 'the redirect does not stop on the install button');
  const installSrc = read('install.js');
  const swSrc = read('sw.js');
  const page = read('index.html');
  assert.equal(page.includes("Taking you to today's workout…"), true);
  assert.equal(page.includes('Install MemtoFit'), true);
  assert.equal(page.includes("Add MemtoFit to your phone's home screen for quick access to your workout program."), true);
  assert.equal(installSrc.includes('15966fb1'), false, 'the slot id stays out of the install script');
  assert.equal(swSrc.includes('15966fb1'), false, 'the slot id stays out of the worker');

  // Execute the actual hydration listener: only saved user notes are shown; unsaved fields stay blank.
  const template = read('plan-template.html');
  const hydration = template.slice(template.indexOf('  window.addEventListener("message",'), template.indexOf('  tell({ type: "memtofit-ready" });'));
  const parent = {};
  const notes = [{dataset: {day: '0-0'}, defaultValue: 'Setup comfort:', value: ''},
    {dataset: {day: '0-1'}, defaultValue: 'Hip response:', value: ''},
    {dataset: {day: '0-2'}, defaultValue: 'Skipped at cap:', value: ''}];
  let handle;
  vm.runInNewContext(hydration, {window: {parent, addEventListener: (_, fn) => {handle = fn;}},
    document: {querySelectorAll: selector => selector === '.day-note' ? notes : []},
    applyUnit() {}, applyLoad() {}, applyPlace() {}, applyMode() {},
    readLocalActive() { return null; }, writeLocalActive() {},
    maybeAutoAdvance() { return false; }, placeFromActive() { return null; },
    normalizeActive(value) { return value || null; },
    preferActive(server, local) { return local || server || null; }});
  handle({source: parent, data: {type: 'memtofit-hydrate', data: {days: {'0-1': {v: 'My existing feedback'}, '0-2': {v: ''}}}}});
  assert.deepEqual(notes.map(n => n.value), ['', 'My existing feedback', '']);
  handle({source: {}, data: {type: 'memtofit-hydrate', data: {days: {}}}});
  assert.equal(notes[1].value, 'My existing feedback', 'ignore messages from other sources');

  // Load-key alias: DB ↔ Dumbbell spellings must fold to one series (matches build_plan.slug).
  const programSrc = read('program.js');
  const loadFns = vm.runInNewContext(
    programSrc.match(/function aliasLoadKey\(key\) \{[\s\S]*?\n  \}/)[0] + '\n' +
    programSrc.match(/function canonicalKey\(key\) \{[\s\S]*?\n  \}/)[0] + '\n' +
    '({ aliasLoadKey, canonicalKey })'
  );
  assert.equal(loadFns.aliasLoadKey('db-lateral-raise'), 'dumbbell-lateral-raise');
  assert.equal(loadFns.aliasLoadKey('dumbbell-lateral-raise'), 'dumbbell-lateral-raise');
  assert.equal(loadFns.aliasLoadKey('incline-db-press'), 'incline-dumbbell-press');
  assert.equal(loadFns.canonicalKey('db-lateral-raise'), 'dumbbell-lateral-raise');
  assert.equal(loadFns.canonicalKey('3:incline-db-press'), 'incline-dumbbell-press');
  assert.equal(loadFns.canonicalKey('flat-dumbbell-press'), 'flat-dumbbell-press');

  console.log('Entry-page policy, empty-note hydration, and load-key alias checks passed');
})().catch(error => {console.error(error); process.exitCode = 1;});
