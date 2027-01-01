'use strict';
// Exercise the actual loopback server. The fake extension only receives HTTP
// commands and acks them. No browser, external navigation or profile is used.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const http = require('node:http');
const { setImmediate: turn } = require('node:timers/promises');
const { createBrowserBridge } = require('./src/browser-bridge');
const { startControlServer } = require('./src/server');
const { createSessions } = require('./src/sessions');
const { createTaskManager } = require('./src/task-manager');

const client = randomUUID(), other = randomUUID(), token = randomUUID();
const tabs = [
  ['chatgpt', 'chatgpt.com/c/' + randomUUID(), '春日计划', 'auto'],
  ['claude', 'claude.ai/chat/' + randomUUID(), '夏夜', 'group'],
  ['grok', 'grok.com/c/' + randomUUID(), '插画', 'group'],
  ['gemini', 'gemini.google.com/u/1/app/0123456789abcdef', '春日计划', 'auto'],
  ['deepseek', 'chat.deepseek.com/a/chat/s/' + randomUUID(), '', 'none'],
  ['chatgpt', 'chatgpt.com/c/' + randomUUID(), '春日计划', 'auto']
].map(([source, path, project, projectSource], i) =>
  ({ source, link: 'https://' + path, project, projectSource, tab: 40 + i }));

async function run() {
  let now = Date.now(), changes = 0, server;
  const bridge = createBrowserBridge({ clock: () => now, changed: () => ++changes });
  try {
    const port = await new Promise((resolve, reject) => {
      server = startControlServer(0, () => assert.fail('A tab sync is not a pet event'), {
        getToken: () => token, browserBridge: bridge, onListen: resolve, onFatal: reject
      });
    });
    function request(path, data, auth = token, origin = 'chrome-extension://' + 'a'.repeat(32)) {
      return new Promise((resolve, reject) => {
        const headers = { 'Content-Type': 'application/json', Origin: origin };
        if (auth) headers['X-Pet-Token'] = auth;
        const req = http.request({
          host: '127.0.0.1', port, path: '/browser/' + path, headers, agent: false,
          method: data ? 'POST' : 'GET', signal: AbortSignal.timeout(3500)
        }, res => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', part => { text += part; });
          res.on('end', () => resolve({ status: res.statusCode, text }));
          res.on('error', reject);
        });
        req.on('error', reject);
        req.end(data ? JSON.stringify(data) : undefined);
      });
    }
    const wait = 'wait?client=' + client;
    const sync = list => request('sync', { client, tabs: list });
    const find = tab => bridge.list().find(row => row.link === tab.link);
    for (const auth of [null, 'wrong']) {
      for (const [route, body] of [
        ['sync', { client, tabs }], [wait], ['ack', { client, id: randomUUID(), ok: true }]
      ]) assert.equal((await request(route, body, auth)).status, 401, route);
    }
    assert.equal((await request('sync', { client, tabs }, token, 'https://chatgpt.com')).status, 401);
    assert.equal((await sync([tabs[0], tabs[0]])).status, 400);
    assert.deepEqual(bridge.list(), []);
    for (const link of [
      tabs[0].link.replace('https:', 'http:'),
      tabs[0].link.replace('chatgpt.com', 'chatgpt.com.invalid'),
      'https://chatgpt.com/c/not-a-chat',
      'https://chatgpt.com/settings',
      'https://chatgpt.com/uc/' + randomUUID(),
      tabs[0].link + '?secret=not-reported',
      tabs[0].link + '#fragment',
      tabs[1].link // wrong provider for this tab
    ]) {
      assert.equal((await sync([{ ...tabs[0], link }])).status, 400);
      assert.equal(bridge.list().length, 0);
    }
    assert.equal((await sync(tabs)).status, 200);
    assert.equal(bridge.list().length, tabs.length);
    assert(changes > 0);
    assert.equal(new Set(bridge.list().map(r => r.key)).size, tabs.length);
    const before = bridge.list().map(r => r.jumpId);
    assert.equal((await sync(tabs)).status, 200);
    assert.deepEqual(bridge.list().map(r => r.jumpId), before, 'heartbeat must preserve active buttons');

    // Register the request before firing a click. Waiting on the server
    // request event avoids guessing how long a loopback connection takes.
    async function click(tab, invoke, ok = true) {
      const ready = once(server, 'request', { signal: AbortSignal.timeout(3500) });
      const receiver = request(wait).then(async response => {
        assert.equal(response.status, 200);
        const { id, tab: target, link } = JSON.parse(response.text);
        assert(id);
        assert.equal(target, tab.tab);
        assert.equal(link, tab.link);
        if (!tab.link) {
          const payload = JSON.parse(response.text);
          assert.equal(payload.guest,true);
          assert.equal(payload.binding,tab.binding);
        }
        // A different extension instance must not settle our request.
        assert.equal((await request('ack', { client: other, id, ok: !ok })).status, 409);
        assert.equal((await request('ack', { client, id, ok })).status, 200);
      });
      const [, result] = await Promise.all([receiver, ready.then(() => turn()).then(invoke)]);
      return result;
    }
    for (const tab of tabs) {
      const row = find(tab);
      assert(row && row.key && row.jumpId != null);
      assert.equal(row.source, tab.source);
      assert.equal(row.project, tab.project);
      assert.equal(row.projectSource, tab.projectSource);
      assert.equal(await click(tab, () => bridge.jump(row.key, row.jumpId)), true);
    }
    // Follow the same key + jumpId pair the renderer sends. No URL, PID or
    // full conversation identifier should be needed in that process.
    const sessions = createSessions(() => {}, () => now);
    const store = new Map([['discoverTools', true]]);
    const tasks = createTaskManager({
      browserBridge: bridge, store, sessions, openConfirms: new Map(),
      platform: 'darwin', ui: en => en, clock: () => now, scan: async () => [],
      shell: { openExternal: async () => assert.fail('Must focus the existing tab') },
      exec: async () => assert.fail('No native automation for a browser tab')
    });
    const snapshot = () => tasks.snapshot({ refresh: false }).sessions;
    const visible = snapshot();
    assert.equal(visible.length, tabs.length);
    assert(!JSON.stringify(visible).includes('https://'));
    for (const tab of tabs) {
      const row = visible.find(r => r.key === find(tab).key);
      assert(row?.canJump && row.source === tab.source && row.project === tab.project);
      assert(!JSON.stringify(visible).includes(tab.link.split('/').pop()));
      await click(tab, () => tasks.jump(row.key, row.jumpId));
    }
    const old = find(tabs[0]);
    const guest = {tab:119,binding:randomUUID()};
    const submitGuests = guestTabs => request('sync',{client,tabs,guestTabs});
    for (const invalid of [null,{},[guest,guest],[{...guest,tab:tabs[0].tab}], Array(129).fill(guest),
         [{tab:119}], [{...guest,binding:'bogus'}], [{...guest,link:old.link}], [{...guest,project:'guess'}]])
      assert.equal((await submitGuests(invalid)).status,400);
    assert.equal(JSON.parse((await submitGuests([guest])).text).guestTabs,true);
    const guestRow = snapshot().find(r => r.projectSource === 'guest');
    assert.equal(guestRow.hint,'#'+guest.binding.slice(0,6));
    assert.ok(guestRow.canJump && !JSON.stringify(guestRow).includes(guest.binding));
    await click(guest, () => tasks.jump(guestRow.key,guestRow.jumpId));
    store.set('presentation', true);
    assert.deepEqual(snapshot(), []);
    await assert.rejects(tasks.jump(guestRow.key,guestRow.jumpId));
    await assert.rejects(tasks.jump(old.key, old.jumpId));
    store.set('presentation', false);
    await sync(tabs);
    await assert.rejects(tasks.jump(guestRow.key,guestRow.jumpId));
    console.log('PASS private guest cards, opt-out, presentation and original-tab commands');

    // Same tab numbers and labels in two profiles remain distinct. A
    // userscript reporting that chat must not label a linkless guest card.
    const gem = {tab:120,binding:randomUUID(),source:'gemini',group:'北街'};
    const second = {...gem,binding:randomUUID()};
    const visitors = list=>request('sync',{client,tabs,visitorTabs:list});
    for (const invalid of [null,{},[gem,gem],[{...gem,tab:tabs[0].tab}],Array(129).fill(gem),
         [{...gem,source:'chatgpt'}],[{...gem,source:'other'}],[{...gem,link:tabs[3].link}],
         [{...gem,group:token}],[{...gem,group:'https://example.org'}],[{...gem,group:null}]])
      assert.equal((await visitors(invalid)).status,400);
    assert.equal((await request('sync',{client,tabs,guestTabs:[guest],visitorTabs:[{...gem,tab:119}]})).status,400);
    assert.equal(JSON.parse((await visitors([gem])).text).visitorTabs,true);
    assert.equal((await request('sync',{client:other,tabs:[],visitorTabs:[second]})).status,200);
    const note = {source:'gemini', session:'web:isolated', link:'https://gemini.google.com/app/0123456789abcdef',
      projectSource:'manual', project:'Private alias', event:'busy'};
    sessions.accept(note);
    const guestCards = snapshot().filter(r=>r.projectSource==='guest');
    assert.equal(guestCards.length,2);
    assert.notEqual(guestCards[0].key,guestCards[1].key);
    assert.deepEqual(guestCards.map(r=>r.hint),[gem,second].map(t=>'#'+t.binding.slice(0,6)));
    assert.ok(guestCards.every(r=>r.project===gem.group && r.status==='detected' && r.canJump));
    assert.ok(!JSON.stringify(bridge.list().filter(r=>r.projectSource==='guest')).includes('https://'));
    assert.ok(snapshot().some(r=>r.project===note.project && r.status==='busy'));
    await click(gem,()=>tasks.jump(guestCards[0].key,guestCards[0].jumpId));
    sessions.accept({...note,event:'session-end'});
    await request('sync',{client:other,tabs:[]});
    await assert.rejects(tasks.jump(guestCards[1].key,guestCards[1].jumpId));
    await visitors([{...gem,group:'南街'}]);
    await assert.rejects(tasks.jump(guestCards[0].key,guestCards[0].jumpId));
    await sync(tabs);
    console.log('PASS linkless guest groups, userscript isolation, identical labels and tab numbers in distinct profiles');

    // A userscript may have a better label, but no native tab identifier.
    // Merge only if the URL identifies one window. Never guess across copies.
    const web = { source: old.source, session: 'web:demo', link: old.link,
      projectSource: 'manual', project: '会话别名', event: 'busy' };
    sessions.accept(web);
    assert.equal(snapshot().length, tabs.length);
    const merged = snapshot().find(r => r.key === old.key);
    assert.equal(merged.status, 'busy');
    assert.equal(merged.project, web.project);
    const copy = { ...tabs[0], tab: 72, project: '副本' };
    assert.equal((await sync([...tabs, copy])).status, 200);
    const twin = snapshot().find(r => r.project === copy.project);
    assert(twin && twin.key !== old.key && twin.status === 'detected');
    assert(!snapshot().some(r => r.project === web.project));
    await click(copy, () => tasks.jump(twin.key, twin.jumpId));
    sessions.accept({ ...web, event: 'session-end' });
    assert.equal((await sync(tabs)).status, 200);
    assert.equal(await click(tabs[0], () => bridge.jump(old.key, old.jumpId), false), false);
    const next = { ...tabs[0], link: 'https://chatgpt.com/c/' + randomUUID() };
    // Navigation between delivery and ack must cancel the outstanding
    // command. A late success ack for the old route cannot apply to the new one.
    const pending = bridge.jump(old.key, old.jumpId);
    const command = JSON.parse((await request(wait)).text);
    assert.equal(command.link, tabs[0].link);
    assert.equal((await sync([next])).status, 200);
    assert.equal(await pending, false);
    assert.equal((await request('ack', { client, id: command.id, ok: true })).status, 409);
    assert.equal(bridge.list().length, 1);
    assert.equal(await bridge.jump(old.key, old.jumpId), false, 'tab navigated');
    await assert.rejects(tasks.jump(old.key, old.jumpId));
    const current = find(next);
    assert.equal(await click(next, () => bridge.jump(current.key, current.jumpId)), true);
    assert.equal((await sync([])).status, 200);
    assert.equal(await bridge.jump(current.key, current.jumpId), false, 'tab closed');
    assert.equal((await sync([next])).status, 200);
    const expired = find(next);
    now += 56000;
    assert.equal(await bridge.jump(expired.key, expired.jumpId), false, 'extension lease expired');
    assert.deepEqual(bridge.list(), []);
    assert.deepEqual(snapshot(), []);
    console.log('PASS loopback browser bridge, five providers, exact tab, authorization, acks, navigation and expiry');
  } finally {
    bridge.close();
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
