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
const allowed = ['chatgpt.com', 'chat.openai.com', 'claude.ai', 'gemini.google.com', 'grok.com', 'chat.deepseek.com'];
assert.deepEqual([...script.matchAll(/^\/\/ @match\s+(\S+)/gm)].map(m => m[1]).sort(),
  allowed.map(host => 'https://' + host + '/*').sort());
assert.deepEqual([...script.matchAll(/^\/\/ @connect\s+(\S+)/gm)].map(m => m[1]), ['127.0.0.1']);
let tabs = 0;
function tab(hostname, pathname, {
  zh = false, configured = true, delayed = false, protocol = 'https:', port = '', framed = false
} = {}) {
  const source = script.replace('const PORT = 7337;', 'const PORT = 15467;')
    .replace("const TOKEN = '';", "const TOKEN = '" + (configured ? token : '') + "';");
  const location = { hostname, pathname, protocol, port };
  const window = { addEventListener: (name, cb) => { window[name] = cb; } };
  window.top = framed ? {} : window;
  const messages = [], timers = new Map(), warnings = [], requests = [];
  const menu = new Map();
  let clock = 0, next = 0, check, control, nickname, scans = 0, projectScans = 0;
  let fields = [];
  const forbidden = () => assert.fail('Page content or full URLs must never be read');
  for (const key of ['href', 'search', 'hash']) Object.defineProperty(location, key, {get: forbidden});
  const document = {
    body: {get innerText() { forbidden(); }, get textContent() { forbidden(); }, get innerHTML() { forbidden(); }},
    get title() { forbidden(); },
    querySelectorAll(selector) {
      if (selector.includes('project-name')) {
        projectScans++;
        return fields.filter(node => selector.split(',').includes(node.selector));
      }
      scans++;
      assert.match(selector, /停止生成/);
      assert.match(selector, /Stop response/);
      if (!control || (control.marker && !selector.split(',').includes(control.marker))) return [];
      return [newButton({visible: false}), control];
    }
  };
  function newButton({visible = true, marker, disabled = false} = {}) {
    return {
      marker, get textContent() { forbidden(); }, get title() { forbidden(); },
      get isConnected() { return this === control; },
      matches(selector) { return !this.marker || selector.split(',').includes(this.marker); },
      closest: selector => disabled && selector.includes('[disabled]') ? {} : null,
      getClientRects: () => visible ? [{}] : []
    };
  }
  function field(name, { selector = 'header [data-testid="project-name"]', visible = true,
    excluded = false, href, chatId, explicit = false } = {}) {
    return {
      selector, name, get textContent() { if (excluded || explicit || !visible) forbidden(); return this.name; },
      getAttribute(attr) {
        if (attr === 'data-project-name' && explicit) return this.name;
        return ({ href, 'data-chat-id': chatId })[attr] || null;
      },
      closest(check) {
        if (excluded && check.includes('article')) return this;
        if (href && check === 'a[href]') return this;
        if (chatId && check.includes('data-chat-id')) return this;
        return null;
      },
      getClientRects: () => visible ? [{}] : []
    };
  }
  vm.runInNewContext(source, {
    window, document, location, navigator: {language: zh ? 'zh-CN' : 'en-US'},
    crypto: {randomUUID: () => String(++tabs).padStart(12, '0')},
    Date: {now: () => clock}, console: {warn: line => warnings.push(line)},
    MutationObserver: class {
      observe(_body, options) { assert.ok(options.attributeFilter.includes('href')); }
    },
    setInterval(fn) { check = fn; },
    setTimeout(fn, ms) { timers.set(++next, [clock + ms, fn]); return next; },
    clearTimeout(id) { timers.delete(id); },
    GM_registerMenuCommand(label, fn) {
      assert.equal(typeof fn, 'function');
      assert(!menu.has(label), 'menu command registered twice');
      menu.set(label, fn);
    },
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
    messages, requests, warnings, window, advance, menu,
    scans: () => scans + projectScans,
    header(...items) { fields = items.map(([label, options]) => field(label, options)); },
    rename(name) { fields[0].name = name; },
    menuLabel: [...menu.keys()].find(label => /Name this chat|别名/.test(label)),
    last: () => messages.at(-1),
    start(options) { control = newButton(options); check?.(); },
    stop() { control = null; check?.(); },
    changeMarker(marker) { control.marker = marker; check?.(); },
    navigate(path) { location.pathname = path; check?.(); },
    name(value) { nickname = value; menu.get(this.menuLabel)(); },
    manualStart() { menu.get(zh ? '桌宠 · 手动标记生成中' : 'Desktop Pet · Mark working')(); },
    manualDone() { menu.get(zh ? '桌宠 · 手动标记回复完成' : 'Desktop Pet · Mark done')(); }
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
assert.match(saved.project, /^Project #[0-9a-f]{8}$/);
assert.equal(saved.projectSource, 'auto');
assert.equal(saved.linkText, 'Open chat');
assert.equal(eventOf(saved), 'busy');
assert.equal(saved.mood, 'working');
assert.doesNotMatch(JSON.stringify(first.messages), /abcdef|personal-project|unit-test-secret/);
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
assert.equal(first.last().projectSource, 'manual');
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
assert.equal(first.last().ttl, 15000, 'celebration remains brief');
first.advance(299000);
assert.equal(first.last().event, 'done');
first.advance(1000);
assert.deepEqual(first.last(), {source: 'chatgpt', session: saved.session, event: 'idle', mood: 'idle'});
tracker.accept(first.last());
assert.deepEqual(tracker.list().map(s => s.session), [second.last().session]);
second.name('');
assert.equal(second.last().project, '对话 0000aaaa');
assert.equal(second.last().projectSource, 'none');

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
// Both new providers require a saved UUID. Follow only explicit routes,
// excluding public shares, settings and trailing path components.
for (const [host, path, provider, marker] of [
  ['grok.com', '/c/' + a, 'grok', 'button[data-testid="stop-generation-button"]'],
  ['grok.com', '/chat/' + b, 'grok', 'button[aria-label="Stop generation" i]'],
  ['chat.deepseek.com', '/a/chat/s/' + a, 'deepseek', '[role="button"][aria-label="停止生成" i]'],
  ['chat.deepseek.com', '/a/chat/s/' + b.toUpperCase(), 'deepseek', '[role="button"][aria-label="Stop answering" i]']
]) {
  const t = tab(host, path + '/');
  t.start({marker, disabled: true});
  t.start({marker, visible: false});
  t.start({marker: 'button[aria-label="Stop playback" i]'});
  assert.equal(t.messages.length, 0);
  t.start({marker});
  assert.equal(t.last().source, provider);
  assert.equal(t.last().link, 'https://' + host + path);
  assert.equal(t.last().event, 'busy');
  assert.doesNotMatch(JSON.stringify(t.messages), /unit-test-secret/);
  const scans = t.scans();
  t.manualDone();
  for (let i = 0; i < 20; i++) t.advance(120);
  assert.equal(t.scans(), scans, 'streaming reuses the same live stop control');
  assert.equal(t.messages.length, 1, 'menu must not stop automatic tracking');
  t.changeMarker('button[aria-label="Send" i]');
  t.advance(900);
  assert.equal(t.last().event, 'done');
  t.navigate('/settings');
  assert.equal(t.last().event, 'idle');
  t.advance(16000);
  assert.equal(t.messages.length, 3, 'changing chats cancelled the old expiry');
}
for (const [host, path, options] of [
  ['grok.com', '/'], ['grok.com', '/share/' + a], ['grok.com', '/C/' + b],
  ['grok.com', '/c/' + a + '/private'], ['grok.com', '/c/' + a.slice(1)],
  ['chat.deepseek.com', '/'], ['chat.deepseek.com', '/a/chat/s/' + b + '/edit'],
  ['chat.deepseek.com', '/a/chat/s/project-name'], ['chat.deepseek.com', '/share/' + a],
  ['chat.deepseek.com', '/chat/' + a], ['chat.deepseek.com', '/a/chat/s/' + a.replace('a', 'z')],
  ['grok.com.evil.test', '/c/' + a], ['www.grok.com', '/c/' + a],
  ['deepseek.com', '/a/chat/s/' + a], ['chat.deepseek.com.example', '/a/chat/s/' + b],
  ['grok.com', '/c/' + a, {port: '8443'}], ['grok.com', '/c/' + a, {protocol: 'http:'}],
  ['chat.deepseek.com', '/a/chat/s/' + a, {framed: true}]
]) {
  const t = tab(host, path, options);
  t.start();
  if (t.menu.size) { t.manualStart(); t.manualDone(); }
  assert.equal(t.scans(), 0, host + path + ' should not inspect controls');
  assert.equal(t.requests.length, 0, host + path + ' should remain silent');
}

// Only accept saved-chat project metadata. The test fixtures represent
// explicit headers and project breadcrumbs, never titles or message text.
for (const [host, path, nextPath, zh] of [
  ['chatgpt.com', '/c/' + a, '/c/' + b, true],
  ['claude.ai', '/chat/' + a, '/chat/' + b, false],
  ['grok.com', '/c/' + a, '/chat/' + b, true],
  ['gemini.google.com', '/u/2/app/0123456789abcdef', '/u/2/app/1123456789abcdef', false],
  ['chat.deepseek.com', '/a/chat/s/' + a, '/a/chat/s/' + b, true]
]) {
  const t = tab(host, path, { zh });
  t.header(['万家']);
  t.start();
  const original = t.last();
  assert.equal(original.project, '万家');
  assert.equal(original.projectSource, 'auto');
  t.name('Project 42');
  assert.equal(t.last().projectSource, 'manual');
  assert.equal(t.last().project, 'Project 42');
  t.name('');
  assert.equal(t.last().project, '万家');
  assert.equal(t.last().projectSource, 'auto');
  t.stop();
  t.advance(900);
  t.navigate(nextPath);
  t.start();
  assert.equal(t.last().link, 'https://' + host + nextPath);
  assert.equal(t.last().projectSource, 'none', 'old SPA header belongs to the other chat');
  assert.notEqual(t.last().session, original.session);
  t.rename('Last Mile');
  t.advance(8000);
  assert.equal(t.last().project, 'Last Mile');
  assert.equal(t.last().projectSource, 'auto');
  t.stop();
  t.advance(900);
  const two = t.last();
  const tracker = createSessions(() => {}, () => 0);
  t.messages.forEach(m => tracker.accept(m));
  assert.deepEqual(tracker.list().map(s => s.link), [original.link, two.link]);
  t.advance(291100);
  assert.equal(t.last().event, 'idle');
  assert.equal(t.last().session, original.session, 'only the first result expired');
  tracker.accept(t.last());
  assert.equal(tracker.list()[0].link, two.link);
  t.advance(9000);
  assert.equal(t.last().session, two.session);
  assert.equal(t.last().event, 'idle');
}
const scoped = tab('chatgpt.com', '/g/g-p-abcdef-different-slug/c/' + b);
scoped.start();
assert.equal(scoped.last().project, saved.project, 'project short code must not depend on the chat or slug');
scoped.header(['Street Scene', {selector:'header a[href^="/g/g-p-"][href$="/project"]', href:'/g/g-p-abcdef-test/project'}]);
scoped.advance(8000);
assert.equal(scoped.last().project, 'Street Scene');
scoped.header(['Town Square', {selector:'header a[href^="/g/g-p-"][href$="/project/"]', href:'/g/g-p-abcdef-test/project/'}]);
scoped.advance(8000);
assert.equal(scoped.last().project, 'Town Square');
scoped.header(['Wrong project', {href:'/g/g-p-000000-test/project'}]);
scoped.advance(8000);
assert.equal(scoped.last().project, saved.project);
const accountChat = tab('gemini.google.com', '/u/2/app/0123456789abcdef');
const accountLink = 'header a[href^="/u/"][href*="/projects/"]';
accountChat.header(['街坊', {selector:accountLink, href:'/u/2/projects/abcdef/'}]);
accountChat.start();
assert.equal(accountChat.last().project, '街坊');
for (const href of ['/u/1/projects/abcdef/', '/u/2/projects/abcdef/?key=secret']) {
  accountChat.header(['Wrong project', {selector:accountLink, href}]);
  accountChat.advance(8000);
  assert.equal(accountChat.last().projectSource, 'none');
}
assert.doesNotMatch(JSON.stringify(accountChat.messages), /Wrong project|projects\/|secret/);
const ordinaryGPT = tab('chatgpt.com', '/g/g-lovely-world/c/' + a);
ordinaryGPT.start();
assert.equal(ordinaryGPT.last().projectSource, 'none');
const card = tab('claude.ai', '/chat/' + a);
card.header(['Project 7', {selector:'[aria-label="breadcrumb" i] a[href^="/project/"]',href:'/project/' + a}]);
card.start();
assert.equal(card.last().project, 'Project 7');
card.header(['万家', {selector:'header [data-project-name]', explicit:true}]);
card.advance(8000);
assert.equal(card.last().project, '万家');
card.header(['Title', {selector:'header h1'}], ['Message', {excluded:true}], ['Hidden', {visible:false}],
  ['Other chat', {chatId:b}], ['External', {href:'https://example.org/project/' + a}],
  ['Secret', {href:'/project/' + a + '?key=secret'}], [token], ['Projects'], ['support@example.org']);
card.advance(8000);
assert.equal(card.last().projectSource, 'none');
card.header(['Project 1'],['Project 2']);
card.advance(8000);
assert.equal(card.last().projectSource, 'none', 'conflicting evidence cannot name a chat');
const returned = tab('grok.com','/c/' + a);
returned.start();
returned.stop();
returned.advance(900);
const ended = returned.last();
returned.navigate('/c/' + b);
returned.navigate('/c/' + a);
returned.start();
returned.advance(300000);
assert.equal(returned.last().event,'busy');
assert.equal(returned.last().session,ended.session);
assert(!returned.messages.some(m => m.event === 'idle'), 'an old timer cannot clear the resumed conversation');
const promoted = tab('claude.ai', '/chat/' + a);
promoted.start();
promoted.stop();
promoted.advance(1000);
const earlier = promoted.last().session;
promoted.navigate('/new');
promoted.start();
const draftAgain = promoted.last().session;
promoted.navigate('/chat/' + a);
assert.equal(promoted.messages.at(-2).session, earlier);
assert.equal(promoted.messages.at(-2).event, 'idle');
assert.equal(promoted.last().event, 'busy');
assert.equal(promoted.last().session, draftAgain);
promoted.advance(300000);
assert.equal(promoted.messages.filter(m => m.event === 'idle').length, 1);
for (const [host, path, nextPath, zh] of [
  ['chatgpt.com', '/c/' + a, '/c/' + b, false],
  ['claude.ai', '/chat/' + a, '/chat/' + b, true],
  ['gemini.google.com', '/app/0123456789abcdef', '/app/1123456789abcdef', false],
  ['grok.com', '/c/' + a, '/chat/' + b, true],
  ['chat.deepseek.com', '/a/chat/s/' + a, '/a/chat/s/' + b, true]
]) {
  const t = tab(host, path, {zh});
  assert.equal(t.menu.size, 3);
  t.manualDone();
  assert.equal(t.messages.length, 0);
  t.manualStart();
  t.manualStart();
  const started = t.last();
  assert.equal(started.event, 'busy');
  assert.equal(started.link, 'https://' + host + path);
  t.advance(7000);
  assert.equal(t.messages.length, 1, 'manual turns survive missing controls');
  t.advance(1000);
  assert.equal(t.last().session, started.session);
  assert.equal(t.messages.length, 2);
  t.name('Project 5');
  assert.equal(t.last().project, 'Project 5');
  t.manualDone();
  t.manualDone();
  assert.equal(t.last().event, 'done');
  t.advance(15000);
  assert.equal(t.last().event, 'done', 'a saved result outlives the celebration');
  t.advance(285000);
  assert.equal(t.last().event, 'idle');
  t.manualStart();
  t.navigate(nextPath);
  assert.equal(t.last().event, 'idle');
  t.manualDone();
  t.advance(9000);
  assert.equal(t.messages.length, 7);
  t.manualStart();
  const next = t.last();
  assert.notEqual(next.session, started.session);
  t.start();
  t.manualDone();
  assert.equal(t.last().event, 'busy', 'real control takes over from the menu');
  t.stop();
  t.advance(900);
  assert.equal(t.last().event, 'done', 'automatic completion still works');
  assert.equal(t.last().session, next.session);
  t.manualStart();
  t.window.pagehide();
  t.advance(20000);
  t.window.pageshow();
  assert.equal(t.last().event, 'idle', 'hidden page left no manual task');
}
const queued = tab('grok.com', '/c/' + a, {delayed: true});
queued.manualStart();
queued.advance(9000);
queued.manualDone();
queued.requests[0].onload({status: 200});
assert.deepEqual(queued.messages.map(message => message.event), ['busy', 'done']);
// Run the Chrome content script too. Only the href changes on this header
// node, so the observer must invalidate its name when it leaves this project.
async function checkChromeProject() {
  const content = readFileSync(require.resolve('./hooks/chrome/project.js'), 'utf8');
  const messages = [];
  let mutate, runCheck, receive, href = '/g/g-p-abcdef-test/project/';
  let gate=false,composer=false;
  const control = {
    get textContent(){throw new Error('Unexpected control contents');},
    get value(){throw new Error('Unexpected form value');},
    closest(){return null;},getClientRects(){return [{}];}
  };
  const field = {
    textContent: 'Street Scene',
    closest: selector => selector === 'a[href]' ? field : null,
    getAttribute: key => key === 'href' ? href : null,
    getClientRects: () => [{}]
  };
  vm.runInNewContext(content, {
    PetChats:require('./hooks/chrome/routes.js'),
    location:new URL('https://chatgpt.com/g/g-p-abcdef-test/c/' + a),
    navigator:{language:'en-US'}, window:{ addEventListener() {} },
    document:{ body:{}, querySelector(selector){
      return (selector.includes('#challenge-form') ? gate : composer) ? control : null;
    },querySelectorAll(selector) {
      return selector.split(',').includes('header a[href^="/g/g-p-"][href$="/project/"]') ? [field] : [];
    } },
    chrome:{ i18n:{ getUILanguage:() => 'zh-CN' }, runtime:{
      id:'test',
      onMessage:{ addListener(fn) { receive = fn; } },
      async sendMessage(message) {
        if (message.type === 'pet-project') messages.push(message);
        return true;
      }
    } },
    MutationObserver:class {
      constructor(callback) { this.callback = callback; }
      observe(_body, options) {
        mutate = name => { if (options.attributeFilter.includes(name)) this.callback(); };
      }
      disconnect() {}
    },
    setTimeout(fn) { runCheck = fn; return 1; }, clearTimeout() {}
  });
  await Promise.resolve();
  assert.equal(messages[0].project,'Street Scene');
  href = '/g/g-p-000000-other/project/';
  mutate('href');
  assert.equal(typeof runCheck,'function');
  runCheck();
  assert.match(messages[1].project,/^项目 #[0-9a-f]{8}$/);
  assert.doesNotMatch(JSON.stringify(messages), /abcdef|000000-other|g-p-/);
  receive({type:'pet-project-off'},{id:'test'});
  href = '/g/g-p-abcdef-test/project/';
  mutate('href');
  runCheck();
  assert.equal(messages.length,2);
  receive({type:'pet-project-rescan'},{id:'test'});
  assert.equal(messages[2].project,'Street Scene');
  const response = await new Promise(resolve => receive({type:'pet-project-rescan'},{id:'test'},resolve));
  assert.equal(response.project,'Street Scene');
  assert.equal(response.access,'page');
  const scan = () => new Promise(resolve => receive({type:'pet-project-rescan'},{id:'test'},resolve));
  composer=true;
  assert.equal((await scan()).access,'ready');
  gate=true;
  const blocked=await scan();
  assert.equal(blocked.access,'blocked');
  assert.equal(blocked.project,'');
  console.log('PASS site gates override the composer and project without reading form or message contents');
  assert.equal(response.tag,await require('./hooks/chrome/routes.js').scopeTag('abcdef'));
  assert.doesNotMatch(JSON.stringify(response), /abcdef|g-p-/);
}
async function checkGuestControls() {
  const routes=require('./hooks/chrome/routes.js');
  const content=readFileSync(require.resolve('./hooks/chrome/project.js'),'utf8');
  const positive=[
    ['https://chatgpt.com/uc/'+a,'login-button'],
    ['https://gemini.google.com/app/1234567890abcdef','ServiceLogin'],
    ['https://claude.ai/chat/'+a,'header a[href="/login"]'],
    ['https://grok.com/c/'+b,'accounts.x.ai/sign-in'],
    ['https://chat.deepseek.com/a/chat/s/'+a,'/sign_in']
  ];
  for(const [url,marker] of positive){
    let receive, sign=true, account=false, message=false, gate=false, input=true, modal=false, joined=true, bare='';
    const control={
      get textContent(){assert.fail('No text');},get value(){assert.fail('No values');},
      getAttribute(){assert.fail('No account or link data');},
      closest:sel=>message&&sel.includes('article')?{}:null,getClientRects:()=>[{}]
    };
    const other=Object.create(control);
    const document={body:{},readyState:'complete',get title(){assert.fail('No titles');},
      evaluate(xpath,node,ns,kind){
        assert.equal(kind,3);
        assert.ok(!message && !account && !gate);
        const phrase=node===control || marker==='ServiceLogin' ? (bare==='zh'?'登录':'Log in') : (bare==='zh'?'免费注册':'Sign up for free');
        return {booleanValue:xpath.includes('"'+phrase+'"')};
      },
      querySelector(sel){return (sel.includes('profile-button')?account:sel.includes('challenge-form')?gate:input)?control:null;},
      querySelectorAll(sel){
        assert.ok(!sel.includes('project-'));
        if(sel.includes('dialog[open]'))return modal?[control]:[];
        if(sel.includes('conversation-header-actions'))return bare && sign?(joined?[control,other]:[control]):[];
        if(sel.includes('signup-button'))return !bare && joined?[other]:[];
        if(bare && sel.includes(marker))return [];
        if(sel.includes('gemini.google.com/#'))return bare && sign?[control]:[];
        if(sel==='button,[role="button"]')return bare && joined?[other]:[];
        return (sel.includes(marker)?sign:sel.includes('prompt-textarea')?input:false)?[control]:[];
      }};
    vm.runInNewContext(content,{PetChats:routes,location:new URL(url),document,navigator:{language:'en'},window:{addEventListener(){}},
      chrome:{runtime:{id:'test',onMessage:{addListener(fn){receive=fn}},sendMessage:async()=>false}},
      MutationObserver:class{observe(){}disconnect(){}},clearTimeout,setTimeout});
    await Promise.resolve();
    const check=()=>new Promise(resolve=>receive({type:'pet-guest-check'},{id:'test'},resolve));
    const fresh=await check();
    assert.equal(fresh.signal,'guest');
    assert.equal(fresh.tag,await routes.scopeTag(url));
    assert.deepEqual(Object.keys(fresh),['tag','signal']);
    account=true;assert.equal((await check()).signal,'blocked');
    account=false;gate=true;assert.equal((await check()).signal,'blocked');
    gate=false;sign=false;assert.equal((await check()).signal,'signin');
    sign=true;input=false;assert.equal((await check()).signal,'input');
    input=true;modal=true;assert.equal((await check()).signal,'overlay');
    modal=false;message=true;assert.equal((await check()).signal,'input');
    if(marker==='login-button'){
      message=false;joined=false;assert.equal((await check()).signal,'signin');
      for (bare of ['zh','en']){
        joined=true;assert.equal((await check()).signal,'guest');
        account=true;assert.equal((await check()).signal,'blocked');account=false;
        joined=false;assert.equal((await check()).signal,'signin');
      }
      console.log('PASS anonymous ChatGPT requires distinct signed-out buttons, including plain Chinese and English controls');
    } else if(marker==='ServiceLogin'){
      message=false;
      for (bare of ['zh','en']){
        joined=true;sign=true;assert.equal((await check()).signal,'guest');
        message=true;assert.equal((await check()).signal,'input');message=false;
        account=true;assert.equal((await check()).signal,'blocked');account=false;
        joined=false;assert.equal((await check()).signal,'signin');
        joined=true;sign=false;assert.equal((await check()).signal,'signin');
      }
      console.log('PASS anonymous Gemini requires a separate login button and hash link without an account or message');
    }
  }
  for(const value of ['https://chatgpt.com/c/'+a,'https://chatgpt.com/uc/'+a+'?__cf_chl_tk=x',
    'https://gemini.google.com/u/0/app/1234567890abcdef','https://gemini.google.com/app/1234567890abcdef?authuser=0','https://claude.ai/login'])
    assert.equal(routes.guestCandidate(value),null);
  console.log('PASS five simulated sites require visible guest control and input, no title, body, values, account data or form access');
}
checkChromeProject().then(checkGuestControls).then(() => {
  console.log('Web task tests passed (five simulated providers, automatic and manual status, local tracker, Chrome project changes).');
}).catch(error => { console.error(error); process.exitCode = 1; });
