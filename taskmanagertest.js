'use strict';
const assert = require('node:assert/strict');
const { createSessions } = require('./src/sessions');
const { createTaskManager } = require('./src/task-manager');
const { parseTarget, openTarget } = require('./src/task-targets');


async function testParallelProjects() {
  const store = new Map([['discoverTools', true]]);
  const sessions = createSessions(() => {}, () => 10);
  const openConfirms = new Map(), opened = [];
  const warp = 'pet-focus://app/WarpTerminal';
  const tty = 'pet-focus://tty/iTerm.app/ttys019';
  const sid = '43219876-abcd-4321-9876-010203040506';
  const row = (pid, project, link, source = 'codex') =>
    ({pid, project, source, link, app: '', session: String(pid)});
  const items = [
    row(11, 'Game', warp), row(12, 'Pet', warp), row(13, '', warp),
    row(14, 'Same name', tty), row(15, 'Same name', tty.replace('019', '020')),
    row(16, 'Same name', tty, 'grok'), row(17, 'Game', ''), row(18, 'Elsewhere', '')
  ];
  const tasks = createTaskManager({
    store, sessions, openConfirms, platform: 'darwin', clock: () => 10, ui: en => en,
    scan: async () => items, exec: async () => assert.fail('Unexpected OS automation'),
    shell: {openExternal: async url => opened.push(url)},
    acknowledgeConfirm: key => { openConfirms.get(key).acked = true; }
  });
  sessions.accept({event: 'busy', source: 'codex', project: 'Game', session: 'work', link: warp});
  sessions.accept({event: 'confirm', source: 'codex', project: 'Same name', session: 'tab', link: tty + '?sid=' + sid});
  await tasks.poll();
  const snapshot = () => tasks.snapshot({refresh: false});
  const targets = () => snapshot().sessions.filter(r => r.detected);
  assert.deepEqual(targets().map(r => r.key), [12, 13, 15, 16, 18].map(n => 'detected:' + n),
    'same window must retain distinct projects, unlabelled tasks, tabs and sources');
  assert.equal(targets()[0].jumpLabel, 'Show terminal');
  assert.equal(targets()[1].project, '');
  assert.equal(targets()[2].hint, 'iTerm 020');
  assert.equal(targets()[3].hint, 'iTerm 019');
  assert.deepEqual(tasks.describe({link:'pet-focus://tty/Apple_Terminal/ttys000012'}),
    {canJump:true, jumpLabel:'Return to tab', hint:'Terminal 000012'});
  assert(!JSON.stringify(snapshot()).includes(sid));
  sessions.accept({event:'done', source:'codex', session:'work'});
  assert(targets().some(r => r.key === 'detected:11'), 'finished hook must not hide a live project');

  const chats = [
    ['chatgpt', 'chatgpt.com/c/', '12345678-abcd-4234-9999-abcd12345601'],
    ['claude', 'claude.ai/chat/', '12345678-abcd-4234-9999-abcd12345602'],
    ['gemini', 'gemini.google.com/u/1/app/', '0123456789abcdef'],
    ['grok', 'grok.com/c/', '12345678-abcd-4234-9999-abcd12345604'],
    ['grok', 'grok.com/chat/', '12345678-abcd-4234-9999-abcd12345605'],
    ['deepseek', 'chat.deepseek.com/a/chat/s/', '12345678-abcd-4234-9999-abcd12345606']
  ];
  const links = [];
  for (const [source, route, id] of chats) {
    const link = 'https://' + route + id;
    const {key} = sessions.accept({source, project:'Shared', session:'web-tab-' + links.length,
      event:'confirm', link, text:'local prompt'});
    const prompt = sessions.get(key);
    openConfirms.set(key, {...prompt, acked:false});
    links.push(link);
    for (const rows of [snapshot().sessions, snapshot().prompts]) {
      const item = rows.find(r => r.key === key);
      assert.equal(item.source, source);
      assert.equal(item.jumpLabel, 'Open chat');
      assert.equal(item.hint, '#' + id.slice(-6));
      assert.equal(item.project, 'Shared');
      assert(item.canJump);
      assert(!('link' in item || 'pid' in item || 'app' in item));
    }
  }
  const view = snapshot();
  assert.equal(view.prompts.length, chats.length);
  assert.equal(new Set(view.prompts.map(p => p.hint)).size, chats.length);
  assert.doesNotMatch(JSON.stringify(view), /https:|pet-focus:|12345678-abcd|0123456789abcdef/);
  for (const prompt of view.prompts) await tasks.jump(prompt.key, prompt.jumpId);
  assert.deepEqual(opened, links, 'same project labels must not redirect a different chat');
  assert([...openConfirms.values()].every(p => p.acked));
  assert.deepEqual(tasks.describe({link: 'https://grok.com.invalid/c/' + sid}),
    {canJump:true, jumpLabel:'Open link'});
  for (const link of ['https://chat.deepseek.com/a/chat/s/named-chat',
    'https://claude.ai/new?token=' + sid, 'https://gemini.google.com/app#' + sid]) {
    assert.equal(tasks.describe({link}).hint, undefined, 'do not derive labels from private text or URL extras');
  }
}

async function testRefreshDuringJump() {
  let now = 0, scan = 0, release;
  const old = {pid:90, source:'grok', session:'90', project:'Game', app:'Grok', link:''};
  const replacement = {...old, project:'Pet'};
  const commands = [];
  const tasks = createTaskManager({
    store:new Map([['discoverTools',true]]), sessions:createSessions(() => {}, () => now),
    openConfirms:new Map(), platform:'darwin', ui:en => en, clock:() => now,
    exec: async (file, args) => { commands.push([file, args]); return {stdout:''}; },
    scan: async () => {
      scan++;
      if (scan === 2) return new Promise(resolve => { release = resolve; });
      return [scan === 1 ? old : replacement];
    }
  });
  await tasks.poll();
  const first = tasks.snapshot({refresh:false}).sessions[0];
  const jump = tasks.jump(first.key, first.jumpId);
  now = 21000;
  await tasks.poll();
  release([old]);
  await assert.rejects(jump, /Could not switch/);
  const fresh = tasks.snapshot({refresh:false}).sessions[0];
  assert.equal(fresh.project, 'Pet');
  assert.notEqual(first.jumpId, fresh.jumpId);
  await assert.rejects(tasks.jump(first.key, first.jumpId), /Target changed/);
  assert.equal(commands.length, 0);
  await tasks.jump(fresh.key, fresh.jumpId);
  assert.deepEqual(commands, [['/usr/bin/open', ['-a','Grok']]]);
}

async function test() {
  const tty = 'pet-focus://tty/Apple_Terminal/ttys012';
  const sid = '12345678-abcd-4321-baaa-123456789abc';
  const tab = parseTarget(tty, 'darwin');
  assert.equal(tab.kind, 'tab');
  assert.equal(parseTarget(tty, 'linux'), null);
  for (const input of ['file:///tmp', 'javascript:alert(1)', 'https://user:pw@localhost',
    'vscode://command/run', 'cursor://file//remote', 'vscode://file/a?command=run',
    tty + '?sid=bad', tty + '/test', tty + '\n', 'pet-focus://app/__proto__',
    'pet-focus://app/Apple_Terminal?cmd=help', 'pet-focus://tty/other/ttys001']) {
    assert.equal(parseTarget(input, 'darwin'), null, input);
  }
  for (const editor of ['vscode','vscode-insiders','cursor','windsurf']) {
    assert.equal(parseTarget(editor + '://file/Users/test/My%20Game').kind, 'editor');
  }
  const calls = [];
  const exec = async (file, args) => {
    calls.push([file, args]);
    return { stdout: file === '/bin/ps' ? '  01:03\n' : 'matched\n' };
  };
  assert.equal(await openTarget(tab, { exec, ageMs: 90000 }), false);
  assert.equal(calls.length, 1, 'recycled TTY must not be selected');
  const iterm = parseTarget('pet-focus://tty/iTerm.app/ttys012?sid=' + sid, 'darwin');
  for (const value of [tab, iterm]) {
    assert(await openTarget(value, { exec, ageMs: 3000 }));
    const [bin, args] = calls.at(-1);
    assert.equal(bin, '/usr/bin/osascript');
    assert.deepEqual(args.slice(2), ['ttys012', value.sid]);
    assert(!args[1].includes('ttys012'));
    assert(!args[1].includes(sid));
  }
  const term = parseTarget('pet-focus://app/Apple_Terminal','darwin');
  assert(await openTarget(term, { exec }));
  assert.deepEqual(calls.at(-1), ['/usr/bin/open',['-a','Terminal']]);

  let now = 100, scans = 0, activated = [], reject = true, duringJump;
  const prefs = new Map(), prompts = new Map(), clock = () => now;
  const sessions = createSessions(() => {}, clock);
  const shell = { openExternal: async url => {
    if (reject) throw new Error('private path');
    activated.push(url);
    duringJump?.();
  }};
  let items = [
    {pid: 12, source:'codex', project:'Game', session:'ttys012', link:tty, app:''},
    {pid: 42, source:'cursor', project:'', session:'42', link:'', app:'Cursor'}
  ];
  const options = { store:prefs, sessions, openConfirms:prompts, shell, ui: en => en, clock,
    platform:'darwin', exec, scan:async () => { scans++; return items; },
    acknowledgeConfirm:key => { prompts.get(key).acked = true; } };
  const tasks = createTaskManager(options);
  assert.deepEqual(tasks.snapshot().sessions, []);
  assert.equal(scans, 0);
  const send = (source, session, project, link, event = 'confirm', text = 'Wait') => {
    const { key } = sessions.accept({source, session, event, project, link, text});
    const s = sessions.get(key);
    if (event === 'confirm') prompts.set(key, { ...s, acked:false });
    else prompts.delete(key);
    return s;
  };
  const a = send('codex','a','Game',tty + '?sid=' + sid,'busy');
  const b = send('codex','b','Pet','https://chatgpt.com/c/123');
  const c = send('claude','c','Game','cursor://file/tmp/demo');
  const view = tasks.snapshot();
  assert.equal(view.sessions.length, 3);
  assert(!JSON.stringify(view).includes('/tmp/demo'));
  assert(!JSON.stringify(view).includes(sid));
  await assert.rejects(tasks.jump(b.key, b.jumpId), /Could not switch/);
  assert(!prompts.get(b.key).acked);
  reject = false;
  await tasks.jump(b.key, b.jumpId);
  assert.deepEqual(activated, [b.link]);
  assert(prompts.get(b.key).acked && !prompts.get(c.key).acked);
  duringJump = () => send('claude','c','Game','cursor://file/tmp/new','confirm','New request');
  await tasks.jump(c.key, c.jumpId);
  assert(!prompts.get(c.key).acked);
  await assert.rejects(tasks.jump(c.key, c.jumpId));
  assert.deepEqual(activated, [b.link, c.link]);
  tasks.setDiscovery(true);
  await Promise.all([tasks.poll(),tasks.poll()]);
  assert.equal(scans, 1);
  assert.equal(tasks.snapshot().sessions.length, 4, 'same TTY is already reported by a hook');
  const app = tasks.snapshot().sessions.find(s => s.detected);
  assert.equal(app.status, 'detected');
  assert.equal(sessions.list().length, 3);
  await tasks.jump(app.key, app.jumpId);
  assert.deepEqual(calls.at(-1), ['/usr/bin/open',['-a','Cursor']]);
  items = [];
  await assert.rejects(tasks.jump(app.key, app.jumpId));
  assert(!tasks.snapshot().sessions.some(s => s.detected));
  assert.equal(send('codex','a','New','', 'busy').link,'');
  await assert.rejects(tasks.jump(a.key, a.jumpId));
  send('codex','b','Pet','', 'session-end');
  assert.equal(prompts.size, 1);
  let release;
  const delayed = createTaskManager({ ...options, scan: () => new Promise(r => { release = r; }) });
  const pending = delayed.poll();
  delayed.setDiscovery(false);
  release([{pid: 22,source:'copilot'}]);
  await pending;
  assert(!delayed.snapshot().sessions.some(r => r.detected));
  prefs.set('presentation',true);
  tasks.setDiscovery(true);
  const before = scans;
  await tasks.poll();
  assert.equal(scans, before);
  assert(!tasks.snapshot().sessions.some(r => r.detected));
  await testParallelProjects();
  await testRefreshDuringJump();
  console.log('Task manager passed: targets, stale tabs, multi-project routing, failed jumps, prompt races and discovery.');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
