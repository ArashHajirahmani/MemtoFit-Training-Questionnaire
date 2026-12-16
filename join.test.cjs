const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'join.js'), 'utf8');
const TOKEN = 'abcdefghijklmnopqrstuvwx';

/* Runs join.js against fake page parts; resolves with where it sent the browser. */
function run({hash = '#' + TOKEN, loggedIn = false, session = {}, info = {state: 'open', name: 'Sam', trainer: {display_name: 'Roya'}}, accept = {slot: 's-1', name: 'sam'}, click = false}) {
  const els = {};
  const el = id => els[id] || (els[id] = {id, hidden: false, textContent: '', disabled: false, classList: {toggle() {}}, listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; }});
  const store = () => { const m = new Map(); return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m}; };
  const sessionStorage = store();
  for (const [k, v] of Object.entries(session)) sessionStorage.setItem(k, v);
  const calls = [];
  return new Promise(resolve => {
    const location = {hash, replace: u => resolve({to: u, calls, sessionStorage}), reload() {}};
    Object.defineProperty(location, 'href', {set: u => resolve({to: u, calls, sessionStorage})});
    const A = {
      has: () => loggedIn, email: () => 'sam@example.com', forget() {}, signOut: () => Promise.resolve(),
      rpc(aud, fn, args) { calls.push(fn); return Promise.resolve(fn.endsWith('_info') ? info : accept); }
    };
    const context = {window: {memtofitAuth: A}, document: {getElementById: el}, location, localStorage: store(), sessionStorage, decodeURIComponent};
    vm.runInNewContext(source, context);
    setTimeout(() => {
      if (click) els.go.listeners.click();
      setTimeout(() => resolve({to: null, calls, sessionStorage}), 20);
    }, 20);
  });
}

(async () => {
  let r = await run({click: true});
  assert.equal(r.to, 'account.html?for=student&step=signup&next=' + encodeURIComponent('/join.html#' + TOKEN), 'no login: sign-up first');
  assert.equal(r.sessionStorage.getItem('memtofit-join-go-' + TOKEN.slice(0, 12)), '1', 'Accept tap is remembered');

  r = await run({loggedIn: true, session: {['memtofit-join-go-' + TOKEN.slice(0, 12)]: '1'}});
  assert.deepEqual(r.calls, ['invite_info', 'invite_accept'], 'back from sign-up: accepted without a second tap');
  assert.equal(r.to, 'questionnaire.html?s=s-1', 'accepted invite opens the intake form');

  r = await run({loggedIn: true});
  assert.equal(r.to, null, 'logged in, no Accept tap yet: waits for the tap');
  assert.deepEqual(r.calls, ['invite_info']);

  r = await run({loggedIn: true, click: true, hash: '#f.' + TOKEN, accept: {slot: 's-2', name: 'sam'}});
  assert.deepEqual(r.calls, ['friend_invite_info', 'friend_invite_accept']);
  assert.equal(r.to, 'questionnaire.html?s=s-2', 'friend invite opens the intake form too');

  r = await run({loggedIn: true, info: {state: 'accepted', name: 'Sam', slot: 's-3'}});
  assert.equal(r.to, './?s=s-3', 'an invite accepted earlier opens their home');
  console.log('join tests passed');
})().catch(e => { console.error(e); process.exit(1); });
