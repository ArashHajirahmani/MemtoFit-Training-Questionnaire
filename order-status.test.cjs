// Program order status: the "Your program is on its way." steps and the shared pending check.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'order-status.js'), 'utf8');
function load(slot) {
  const context = {window: {memtofitSlot: slot}, Promise};
  vm.runInNewContext(source, context);
  return context.window.memtofitOrderStatus;
}
const states = list => list.map(s => s.key + ':' + s.state).join(' ');

const o = load(null);

assert.equal(o.steps({pending: false}), null, 'nothing pending: no tracker');
assert.equal(o.steps(null), null);

// Trainer student: six steps.
assert.equal(states(o.steps({pending: true, trainer: true, stage: 'review', questions: 'none'})),
  'submitted:done review:now questions:next preparation:next approval:next ready:next');
assert.equal(states(o.steps({pending: true, trainer: true, stage: 'preparation', questions: 'none'})),
  'submitted:done review:done questions:skip preparation:now approval:next ready:next',
  'no questions asked: crossed out once preparation starts');
assert.equal(states(o.steps({pending: true, trainer: true, stage: 'preparation', questions: 'answered'})),
  'submitted:done review:done questions:done preparation:now approval:next ready:next');
assert.equal(states(o.steps({pending: true, trainer: true, stage: 'approval', questions: 'none'})),
  'submitted:done review:done questions:skip preparation:done approval:now ready:next');
assert.equal(states(o.steps({pending: true, trainer: true, stage: 'ready', questions: 'answered'})),
  'submitted:done review:done questions:done preparation:done approval:done ready:now');
assert.equal(states(o.steps({pending: true, trainer: true, stage: 'review', questions: 'none'}, true)),
  'submitted:done review:done questions:now preparation:next approval:next ready:next',
  'open questions are the current step');

// New stages (intake screening and questions waiting for approval).
assert.equal(states(o.steps({pending: true, trainer: true, stage: 'screening', questions: 'none'})),
  'submitted:now review:next questions:next preparation:next approval:next ready:next',
  'screening: the request itself is being checked');
assert.equal(states(o.steps({pending: true, trainer: false, stage: 'screening'})),
  'submitted:now review:skip questions:next preparation:next approval:skip ready:next');
assert.equal(states(o.steps({pending: true, trainer: true, stage: 'questions', questions: 'none'})),
  'submitted:done review:done questions:now preparation:next approval:next ready:next',
  'questions waiting for approval');

// Student without a trainer: the same six steps, trainer steps crossed out.
assert.equal(states(o.steps({pending: true, trainer: false, stage: 'preparation', questions: 'none'})),
  'submitted:done review:skip questions:skip preparation:now approval:skip ready:next');
assert.equal(states(o.steps({pending: true, trainer: false, stage: 'review'})),
  'submitted:done review:skip questions:skip preparation:now approval:skip ready:next');
assert.equal(states(o.steps({pending: true, trainer: false, stage: 'preparation'}, true)),
  'submitted:done review:skip questions:now preparation:next approval:skip ready:next');
{
  const list = o.steps({pending: true, trainer: false, stage: 'preparation'});
  assert.equal(list.find(s => s.key === 'review').ahead, false, 'passed: line drawn green');
  assert.equal(list.find(s => s.key === 'approval').ahead, true, 'not reached yet: grey');
}
assert.equal(o.steps({pending: true, trainer: true, stage: 'review'}).length, 6);
assert.equal(o.steps({pending: true, trainer: false, stage: 'preparation'}).length, 6, 'always six steps');

const q = o.steps({pending: true, trainer: true, stage: 'review'}).find(s => s.key === 'questions');
assert.equal(q.label + ' ' + q.sub, 'Additional questions (if needed)');

// get(): one call per link, and any failure means "not pending" (the home page relies on that).
(async () => {
  let calls = 0;
  const ok = load({orderStatus: () => { calls++; return Promise.resolve({pending: true, stage: 'review', trainer: true}); }});
  const session = {id: '00000000-0000-4000-8000-000000000001', token: 'x'};
  assert.equal((await ok.get(session)).pending, true);
  assert.equal((await ok.get(session)).stage, 'review');
  assert.equal(calls, 1, 'cached for the page');

  assert.equal((await load({orderStatus: () => Promise.reject(new Error('404'))}).get(session)).pending, false, 'missing RPC');
  assert.equal((await load({orderStatus: () => { throw new Error('boom'); }}).get(session)).pending, false, 'throws');
  assert.equal((await load({orderStatus: () => Promise.resolve({message: 'not allowed'})}).get(session)).pending, false, 'refused');
  assert.equal((await load({}).get(session)).pending, false, 'older slot.js without the call');
  assert.equal((await load(null).get(null)).pending, false, 'no session');
  console.log('order-status ok');
})().catch(err => { console.error(err); process.exit(1); });
