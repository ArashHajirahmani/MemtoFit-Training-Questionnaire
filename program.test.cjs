const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
const planExtend = require('./plan-extend.js');
const entry = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(src => src.includes('memtofitGate'));

async function landing(plan, today, search, opts) {
  opts = opts || {};
  const elements = {};
  const document = {getElementById(id) {
    if (!elements[id]) {
      const classes = new Set(id === 'program-link' ? ['is-disabled'] : []);
      const listeners = {};
      elements[id] = {hidden: true, textContent: '', listeners, addEventListener(type, fn) { listeners[type] = fn; }, setAttribute() {}, removeAttribute() {},
        classList: {add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x)}};
    }
    return elements[id];
  }};
  const row = {answers: '**Name:** Test', plan, followup: opts.questions ? 'open' : ''};
  let destination = '';
  const extended = [];
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [today.getTime()])); } }
  const window = {};
  vm.runInNewContext(read('plan-extend.js'), {window, Date: Clock});
  if (opts.pending !== undefined) window.memtofitOrderStatus = {get: async () => ({pending: opts.pending}), render() {}};
  if (opts.questions) window.MEMTOFIT_FOLLOWUPS = {waiting: () => true};
  vm.runInNewContext(entry, {document, Date: Clock, window, location: {search: search || "", replace(url) {destination = url;}},
    memtofitGate: {start: async () => ({id: 'test-slot', name: 'test', row})},
    memtofitSlot: {load: async () => row, planExtension: async () => opts.ext || {start: null, taps: 0},
      planExtend: async (_, start) => { extended.push(start); return {start, taps: 1}; }},
    memtofitCrypto: {decryptPlan: async (_, html) => html}});
  for (let i = 0; i < 16; i++) await Promise.resolve();
  return {get destination() { return destination; }, elements, extended};
}
const on = (r, id) => !r.elements[id].classList.contains('is-disabled');
const glows = (r, id) => r.elements[id].classList.contains('glow');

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
  vm.runInNewContext(entry, {document, Date: Clock, window: (() => { const w = {}; vm.runInNewContext(read('plan-extend.js'), {window: w, Date: Clock}); return w; })(), location: {search: "", replace(url) {destination = url;}},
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
  // Home routing (plan-extend.js): 12 weeks from Mon Oct 26 2026, last day Sun Jan 17 2027.
  const html = '<h1>Test’s Gym</h1><p data-start="2026-10-26" data-weeks="12"></p>';
  for (const today of [new Date(2026, 9, 20), new Date(2026, 9, 26), new Date(2026, 11, 28), new Date(2027, 0, 10)]) {
    assert.equal((await landing(html, today)).destination, 'program.html?s=test-slot', 'pre-start and all but the last 7 days open the workout');
  }
  const lastWeek = await landing(html, new Date(2027, 0, 11));
  assert.equal(lastWeek.destination, '', 'the last 7 days stay on the home page');
  assert.match(lastWeek.elements.guide.textContent, /ends on Sunday, January 17\. Request your next program/);
  assert.equal(on(lastWeek, 'questionnaire-link') && glows(lastWeek, 'questionnaire-link'), true, 'Request a new program is active and glows');
  assert.equal(on(lastWeek, 'profile-link'), false, 'Training profile is off while Request is on');
  assert.equal(on(lastWeek, 'program-link'), true);
  assert.equal(lastWeek.elements['program-link'].classList.contains('calm'), true, 'Gym program goes plain green while Request glows');
  assert.equal(lastWeek.elements.continue.hidden, true, 'no Continue before the first end');
  const ended = await landing(html, new Date(2027, 0, 18));
  assert.match(ended.elements.guide.textContent, /has finished\. Request a new program, or continue/);
  assert.equal(ended.elements.continue.hidden, false, 'Continue after the end');
  await ended.elements.continue.listeners.click();
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(ended.extended, ['2026-10-26'], 'Continue sends the program start');
  assert.equal(ended.destination, 'program.html?s=test-slot', 'Continue opens the workout');
  const once = {start: '2026-10-26', taps: 1};
  assert.equal((await landing(html, new Date(2027, 0, 18), '', {ext: once})).destination, 'program.html?s=test-slot', 'one Continue: two more weeks of workouts');
  const onceLast = await landing(html, new Date(2027, 0, 26), '', {ext: once});
  assert.match(onceLast.elements.guide.textContent, /ends on Sunday, January 31/);
  assert.equal(onceLast.elements.continue.hidden, false, 'after a Continue, it is offered again in the last week');
  const used = await landing(html, new Date(2027, 2, 16), '', {ext: {start: '2026-10-26', taps: 4}});
  assert.match(used.elements.guide.textContent, /^Your program has finished\. Request a new program\.$/);
  assert.equal(used.elements.continue.hidden, true, 'at most 4 Continues');
  const stale = await landing(html, new Date(2027, 0, 18), '', {ext: {start: '2026-01-05', taps: 3}});
  assert.equal(stale.elements.continue.hidden, false, 'Continues of an older program do not count');
  assert.equal(stale.destination, '');
  assert.equal((await landing(html, new Date(2027, 0, 11), '', {pending: true})).destination, 'program.html?s=test-slot', 'last week with a request sent opens the workout');
  const waiting = await landing(html, new Date(2027, 0, 20), '', {pending: true});
  assert.equal(waiting.destination, '', 'after the end with a request sent, home');
  assert.match(waiting.elements.guide.textContent, /request is in/);
  assert.equal(glows(waiting, 'questionnaire-link'), false, 'no glow once requested');
  assert.equal(waiting.elements.continue.hidden, true);
  const empty = await landing('', new Date(2026, 9, 20));
  assert.match(empty.elements.guide.textContent, /Tap Request a new program/);
  assert.equal(on(empty, 'program-link'), false);
  assert.equal(on(empty, 'questionnaire-link') && glows(empty, 'questionnaire-link'), true);
  const legacy = await landing(html.replace('data-weeks="12"', 'data-weeks=""'), new Date(2026, 9, 20));
  assert.equal(legacy.destination, 'program.html?s=test-slot', 'a program without dates opens directly');
  const asked = await landing(html, new Date(2026, 9, 28), '', {questions: true});
  assert.equal(asked.destination, '', 'trainer questions keep the home page');
  assert.equal(glows(asked, 'check-in'), true, 'Additional questions glows');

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
  assert.equal(on(menu, 'profile-link'), true, 'mid-program Home: Training profile is on');
  assert.equal(menu.elements['program-link'].classList.contains('calm'), false, 'nothing glows: Gym program keeps its orange border');
  assert.equal(on(menu, 'questionnaire-link'), false, 'and Request a new program is off');
  assert.equal(menu.elements['profile-link'].href, 'questionnaire.html?s=test-slot&view=1');

  // The program page shows the moved dates and a red week counter while extended.
  const plan = '<style>a{}</style><p class="week-dots" data-start="2026-10-26" data-weeks="12"></p>';
  assert.equal(planExtend.shiftHtml(plan, null), plan);
  assert.equal(planExtend.shiftHtml(plan, {start: '2026-10-26', taps: 0}), plan);
  const moved = planExtend.shiftHtml(plan, {start: '2026-10-26', taps: 2});
  assert.match(moved, /data-start="2026-11-23"/);
  assert.match(moved, /\.week-count\{color:#ff6b6b/);
  assert.equal(planExtend.shiftHtml(plan, {start: '2026-01-05', taps: 2}), plan, 'an older program’s taps do not move this one');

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
