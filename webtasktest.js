'use strict';

// Run the real userscript in isolated tabs. All timers, DOM controls, menu
// choices and transport are local fakes. No browser, connection or token needed.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { createSessions, eventOf } = require('./src/sessions');
const script = readFileSync(require.resolve('./hooks/pet-userscript.user.js'), 'utf8');
const token = 'unit-test-secret';
const a = '12345678-abcd-4234-abcd-11110000aaaa';
const b = '12345678-abcd-4234-abcd-11110000bbbb';
const aliases = new Map();
let tabs = 0;
function tab(hostname, pathname, { zh = false, configured = true, delayed = false } = {}) {
  const source = script.replace('const PORT = 7337;', 'const PORT = 15467;')
    .replace("const TOKEN = '';", "const TOKEN = '" + (configured ? token : '') + "';");
  const location = { hostname, pathname, protocol: 'https:' };
  const window = { addEventListener: (name, cb) => { window[name] = cb; } };
  window.top = window;
  const messages = [], timers = new Map(), warnings = [], requests = [];
  let clock = 0, next = 0, check, control, setAlias, nickname, menuLabel;
  const forbidden = () => assert.fail('Page content or full URLs must never be read');
  for (const key of ['href', 'search', 'hash']) Object.defineProperty(location, key, {get: forbidden});
  const document = {
    body: {}, get title() { forbidden(); },
    querySelectorAll(selector) {
      assert.match(selector, /停止生成/);
      assert.match(selector, /Stop response/);
      return control ? [newButton(false), control] : [];
    }
  };
  function newButton(visible = true) {
    return { closest: () => null, getClientRects: () => visible ? [{}] : [] };
  }
  vm.runInNewContext(source, {
    window, document, location, navigator: {language: zh ? 'zh-CN' : 'en-US'},
    crypto: {randomUUID: () => String(++tabs).padStart(12, '0')},
    Date: {now: () => clock}, console: {warn: line => warnings.push(line)},
    MutationObserver: class { observe() {} },
    setInterval(fn) { check = fn; },
    setTimeout(fn, ms) { timers.set(++next, [clock + ms, fn]); return next; },
    clearTimeout(id) { timers.delete(id); },
    GM_registerMenuCommand(label, fn) { menuLabel = label; setAlias = fn; },
    GM_getValue: (key, fallback) => aliases.get(key) || fallback,
    GM_setValue: (key, value) => aliases.set(key, value),
    GM_deleteValue: key => aliases.delete(key),
    prompt: () => nickname, alert: () => {},
    GM_xmlhttpRequest(req) {
      requests.push(req);
      messages.push(JSON.parse(req.data));
      if (!delayed) req.onload({status: 200});
    }
  });
  function advance(ms) {
    clock += ms;
    for (const [id, [at, fn]] of timers) if (clock >= at) { timers.delete(id); fn(); }
    check?.();
  }
  return {
    messages, requests, warnings, window, menuLabel, advance,
    last: () => messages.at(-1),
    start() { control = newButton(); check?.(); },
    stop() { control = null; check?.(); },
    navigate(path) { location.pathname = path; check?.(); },
    name(value) { nickname = value; setAlias(); }
  };
}

const first = tab('chatgpt.com', '/');
first.start();
const draft = first.last();
assert.equal(draft.event, 'busy');
assert.equal(draft.link, undefined);
first.navigate('/g/g-p-abcdef-personal-project/c/' + a);
const saved = first.last();
assert.equal(saved.session, draft.session);
assert.equal(saved.link, 'https://chatgpt.com/c/' + a);
assert.equal(saved.project, 'Chat 0000aaaa');
assert.equal(saved.linkText, 'Open chat');
assert.equal(eventOf(saved), 'busy');
assert.equal(saved.mood, 'working');
assert.doesNotMatch(JSON.stringify(first.messages), /personal-project|unit-test-secret/);
const req = first.requests[0];
assert.equal(req.url, 'http://127.0.0.1:15467/state');
assert.equal(req.headers['X-Pet-Token'], token);
assert.equal(req.anonymous, true);
assert.equal(req.redirect, 'error');
first.advance(8000);
assert.equal(first.messages.length, 3);
assert.equal(first.last().session, draft.session);
assert.ok(first.last().ttl > 8000);
first.name('小镇 UI');
assert.equal(first.last().project, '小镇 UI');
first.name('https://secret.example/?key=abc');
first.name(token);
assert.equal(first.last().project, '小镇 UI');
const second = tab('chatgpt.com', '/c/' + a, {zh: true});
second.start();
assert.notEqual(second.last().session, first.last().session);
assert.equal(second.last().project, '小镇 UI');
assert.match(second.menuLabel, /别名/);
assert.equal(second.last().linkText, '返回对话');
const tracker = createSessions(() => {}, () => 0);
tracker.accept(first.last());
tracker.accept(second.last());
first.stop();
first.advance(250);
first.start();
assert.equal(first.last().event, 'busy', 'brief control replacement is not a completion');
first.stop();
first.advance(1000);
assert.equal(eventOf(first.last()), 'done');
assert.equal(first.last().link, saved.link);
tracker.accept(first.last());
first.advance(14000);
assert.equal(first.last().event, 'done');
first.advance(1000);
assert.deepEqual(first.last(), {source: 'chatgpt', session: saved.session, event: 'idle', mood: 'idle'});
tracker.accept(first.last());
assert.deepEqual(tracker.list().map(s => s.session), [second.last().session]);
second.name('');
assert.equal(second.last().project, '对话 0000aaaa');

const spa = tab('claude.ai', '/chat/' + a);
spa.start();
const old = spa.last();
assert.equal(old.source, 'claude');
spa.navigate('/chat/' + b);
spa.advance(1000);
assert.equal(spa.last().event, 'idle');
assert.equal(spa.last().session, old.session);
assert.equal(spa.messages.length, 2, 'an old stop button must not trigger the next chat');
spa.start();
assert.equal(spa.last().link, 'https://claude.ai/chat/' + b);
assert.notEqual(spa.last().session, old.session);
spa.stop();
spa.advance(800);
assert.equal(spa.last().event, 'done');
spa.start();
spa.advance(16000);
assert.equal(spa.last().event, 'busy', 'the previous completion timer cannot clear new work');
spa.window.pagehide();
const count = spa.messages.length;
spa.advance(16000);
assert.equal(spa.messages.length, count);
assert.equal(spa.last().event, 'idle');
spa.window.pageshow();
assert.equal(spa.last().event, 'busy');

for (const [host, route, source] of [
  ['gemini.google.com', '/app/0123456789abcdef', 'gemini'],
  ['gemini.google.com', '/u/2/app/0123456789abcdef', 'gemini'],
  ['chat.openai.com', '/c/' + b, 'chatgpt']
]) {
  const t = tab(host, route);
  t.start();
  assert.equal(t.last().source, source);
  assert.equal(t.last().link, 'https://' + host + route);
}
for (const [host, path] of [
  ['chatgpt.com', '/share/' + a], ['chatgpt.com', '/c/not-a-conversation'],
  ['claude.ai', '/settings'], ['gemini.google.com', '/app/secret?auth=bad'],
  ['chatgpt.com.example.org', '/c/' + a]
]) {
  const t = tab(host, path);
  t.start();
  assert.equal(t.messages.length, 0);
}
const empty = tab('claude.ai', '/new', {configured: false});
empty.start();
empty.advance(9000);
assert.equal(empty.requests.length, 0);
assert.equal(empty.warnings.length, 1);
const delayed = tab('claude.ai', '/chat/' + b, {delayed: true});
delayed.start();
delayed.stop();
delayed.advance(1000);
assert.equal(delayed.requests.length, 1);
delayed.requests[0].onload({status: 200});
assert.equal(delayed.last().event, 'done');
console.log('Web task tests passed (offline simulated pages and local session tracker).');
