// Read marks on students' day notes: the trainer's Unread mark and the student's Seen photo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');

function grab(src, name) {
  const start = src.indexOf('  function ' + name + '(');
  assert.ok(start >= 0, name + ' not found');
  const end = src.indexOf('\n  }\n', start);
  return src.slice(start, end + 4);
}

// Trainer page: a note is new until this trainer has seen its latest text.
{
  const src = read('coach-student.js');
  const ctx = {noteReads: null};
  vm.runInNewContext(grab(src, 'noteAt') + grab(src, 'noteIsNew'), ctx);
  const note = {v: 'Knee felt off', at: '2026-12-10T10:00:00Z'};
  assert.equal(ctx.noteIsNew('0-1', note), false, 'older backend: no tags');
  ctx.noteReads = {};
  assert.equal(ctx.noteIsNew('0-1', note), true, 'never seen');
  ctx.noteReads = {'0-1': '2026-12-11T09:00:00Z'};
  assert.equal(ctx.noteIsNew('0-1', note), false, 'seen after it was written');
  assert.equal(ctx.noteIsNew('0-1', {v: 'Edited', at: '2026-12-12T09:00:00Z'}), true, 'edited after the read');
  assert.equal(ctx.noteIsNew('0-1', 'plain text note'), false, 'seen, no time on the note');
}

// Student page: "Seen by" only while the read covers the note's latest text.
{
  const src = read('program.js');
  const ctx = {
    state: {days: {
      '0-0': {v: 'Felt strong', at: '2026-12-01T10:00:00Z'},
      '0-1': {v: 'Changed later', at: '2026-12-09T10:00:00Z'},
      '0-2': {v: '', at: '2026-12-01T10:00:00Z'}
    }},
    dayReads: {
      '0-0': {at: '2026-12-02T10:00:00Z', by: 'Nima'},
      '0-1': {at: '2026-12-05T10:00:00Z', by: 'Nima'},
      '0-2': {at: '2026-12-05T10:00:00Z', by: 'Nima'},
      'gone': {at: '2026-12-05T10:00:00Z', by: 'Nima'}
    }
  };
  vm.runInNewContext(grab(src, 'seenNotes'), ctx);
  const seen = JSON.parse(JSON.stringify(ctx.seenNotes()));
  assert.deepEqual(Object.keys(seen), ['0-0']);
  assert.equal(seen['0-0'].by, 'Nima');
}

// The stored program gets the label script once.
{
  const src = read('program.js');
  assert.ok(src.includes('memtofit-note-seen') && src.includes('memtofit-seen-ready'));
  assert.ok(/indexOf\("mnr-seen\{"\) === -1/.test(src), 'injected once');
}

// The injected script parses on its own, as it will inside the stored program.
{
  const src = read('program.js');
  const fn = grab(src, 'seenUi');
  assert.doesNotThrow(() => new vm.Script('(' + fn.trim().replace(/^function seenUi\(\)/, 'function ()') + ')'));
  assert.ok(src.includes('SEEN_CSS'), 'styles injected with the script');
}

// Trainer list: dot before the name and "· n unread" after it, nothing when there are none.
{
  const src = read('coach.js');
  const ctx = {esc: s => String(s)};
  vm.runInNewContext(grab(src, 'unreadMark'), ctx);
  assert.equal(ctx.unreadMark({act: null}, true), '');
  assert.equal(ctx.unreadMark({act: {notes_new: 0}}, false), '');
  assert.ok(ctx.unreadMark({act: {notes_new: 2}}, true).includes('udot'));
  assert.ok(ctx.unreadMark({act: {notes_new: 2}}, false).includes('· 2 unread'));
}

console.log('Note read mark checks passed');
