'use strict';
const assert = require('node:assert/strict');
const { createSessions } = require('./src/sessions');
const { createTaskManager } = require('./src/task-manager');
const { parseTarget, openTarget } = require('./src/task-targets');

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
  console.log('Task manager passed: targets, stale tabs, multi-project routing, failed jumps, prompt races and discovery.');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
