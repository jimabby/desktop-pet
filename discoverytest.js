'use strict';

// All process lists, process directories and filesystem markers are fixtures.
const assert = require('node:assert/strict');
const { discover, isKnownApp } = require('./src/discovery');

const marker = { isFile: () => true, isDirectory: () => false };
const missing = () => { throw Object.assign(new Error('absent'), { code: 'ENOENT' }); };
const fakeIO = {
  async readlink() { throw new Error('No /proc on Mac'); },
  async lstat(file) {
    if (file === '/private/repo/.git' || file === '/private/repo/sub/.git') return marker;
    return missing();
  }
};

async function testProvidersAndProjects() {
  const providers = [['ChatGPT', 'chatgpt'], ['Claude', 'claude'], ['Gemini', 'gemini'],
    ['Grok', 'grok'], ['DeepSeek', 'deepseek']];
  const ps = providers.map(([app], i) => {
    assert(isKnownApp(app));
    assert(!isKnownApp(app + ' Helper'));
    return (100 + i) + ' 1 ?? /Applications/' + app + '.app/Contents/MacOS/' + (i === 3 ? 'Electron' : app);
  });
  ps.push(
    '110 1 ?? /Applications/Grok.app/Contents/MacOS/Grok',
    '111 1 ?? /Applications/DeepSeek.app/Contents/MacOS/DeepSeek Helper',
    '112 1 ?? /Applications/Unknown.app/Contents/MacOS/DeepSeek',
    '113 1 ?? /private/bin/grok',
    '114 1 ?? /private/bin/deepseek',
    '120 1 ?? /Applications/Warp.app/Contents/MacOS/Warp',
    '121 120 ttys101 /private/bin/grok',
    '122 120 ttys102 /private/bin/grok',
    '123 120 ttys103 /private/bin/deepseek',
    '124 120 ttys104 /private/bin/deepseek --key=never-print-this',
    '125 120 ttys105 /private/bin/grok-helper'
  );
  const directoryChecks = [], commands = [];
  const rows = await discover({
    platform: 'darwin', uid: 501,
    async runFile(file, args) {
      commands.push([file, args]);
      if (file === '/bin/ps') return ps.join('\n');
      return 'p121\0\nfcwd\0n/Users/private/Street/src\0\n' +
        'p122\0\nfcwd\0n/Users/private/Pet/scripts\0\n' +
        'p123\0\nfcwd\0n/Users/private/Pet/hooks\0\n';
    },
    io: {
      async lstat(path) {
        directoryChecks.push(path);
        if (['/Users/private/Street/.git', '/Users/private/Pet/.git'].includes(path)) return marker;
        return missing();
      }
    }
  });
  assert.deepEqual(commands, [
    ['/bin/ps', ['-x','-ww','-U','501','-o','pid=,ppid=,tty=,comm=']],
    ['/usr/sbin/lsof', ['-nP','-a','-u','501','-p','121,122,123','-d','cwd','-F0pfn']]
  ], 'only executable names and matching CLI working directories may be requested');
  assert(directoryChecks.length > 0 && directoryChecks.every(path => path.endsWith('/.git')));
  assert.deepEqual(rows.slice(0, providers.length).map(r => [r.app, r.source]), providers);
  assert.deepEqual(rows.slice(providers.length).map(r => [r.source, r.project, r.session, r.link]), [
    ['grok', 'Street', 'ttys101', 'pet-focus://app/WarpTerminal'],
    ['grok', 'Pet', 'ttys102', 'pet-focus://app/WarpTerminal'],
    ['deepseek', 'Pet', 'ttys103', 'pet-focus://app/WarpTerminal']
  ]);
  assert.doesNotMatch(JSON.stringify(rows), /private|Applications|Users|never-print-this|scripts|hooks|\.git/);

  const lookups = [];
  const linux = await discover({
    platform:'linux', uid:1000,
    runFile: async () => '201 1 ? grok\n202 1 pts/8 grok\n203 1 tty2 deepseek\n204 1 ? deepseek',
    io: {...fakeIO, async readlink(path) {
      lookups.push(path);
      return '/private/repo/sub/src';
    }}
  });
  assert.deepEqual(lookups, ['/proc/202/cwd', '/proc/203/cwd']);
  assert.deepEqual(linux.map(r => [r.source, r.project, r.session, r.link, r.app]), [
    ['grok', 'sub', 'pts/8', '', ''], ['deepseek', 'sub', 'tty2', '', '']
  ]);
  assert.doesNotMatch(JSON.stringify(linux), /private|repo|src|proc/);
}

async function runTests() {
  await testProvidersAndProjects();
  assert.ok(isKnownApp('Claude') && isKnownApp('ChatGPT'));
  for (const app of ['Claude Helper', 'claude', 'Terminal', '/bin/sh', 'constructor', '__proto__', '-a']) {
    assert.equal(isKnownApp(app), false);
  }
  const ps = [
    ' 20  1 ?? /Applications/ChatGPT.app/Contents/MacOS/ChatGPT',
    ' 21  1 ?? /Applications/Claude.app/Contents/MacOS/Claude',
    ' 22 21 ?? /Applications/Claude.app/Contents/Frameworks/Claude Helper',
    ' 23  1 ?? /Applications/Claude.app/Contents/MacOS/Claude',
    ' 24  1 ?? /Applications/LM Studio.app/Contents/MacOS/LM Studio',
    ' 25  1 ?? /Applications/Other.app/Contents/MacOS/Claude',
    ' 26  1 ?? /app/codex',
    ' 30  1 ?? /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal',
    ' 31 30 ttys001 -zsh',
    ' 32 31 /dev/ttys001 /usr/local/bin/claude',
    ' 33 32 ttys001 node',
    ' 40  1 ?? /Applications/iTerm.app/Contents/MacOS/iTerm2',
    ' 41 40 ttys123456 codex',
    ' 42 40 ttys1234567 codex',
    ' 43 40 ttys12;foo gemini',
    ' 44 40 ttys111 tmux: server',
    ' 45 44 ttys111 gemini',
    ' 50  1 ?? /Applications/Warp.app/Contents/MacOS/Warp',
    ' 51 50 ttys123 aider',
    ' 52 53 ttys012 /usr/bin/python',
    ' 53 52 ttys012 opencode'
  ].join('\n');
  const calls = [];
  const mac = await discover({
    uid: 501, platform: 'darwin', io: fakeIO,
    async runFile(file, args) {
      calls.push([file, args]);
      if (file === '/bin/ps') return ps;
      return 'p32\0\nfcwd\0n/private/repo/sub/src\0\np41\0\nfcwd\0n/private/repo/src\0\n' +
        'p45\0\nfcwd\0n/private/untracked\0\np51\0\nf3\0n/private/repo\0\n' +
        'p53\0\nfcwd\0n/private/repo/\np32\0\n';
    }
  });
  assert.deepEqual(calls, [
    ['/bin/ps', ['-x', '-ww', '-U', '501', '-o', 'pid=,ppid=,tty=,comm=']],
    ['/usr/sbin/lsof', ['-nP', '-a', '-u', '501', '-p', '32,41,45,51,53', '-d', 'cwd', '-F0pfn']]
  ]);
  assert.deepEqual(mac.map(row => row.pid), [20, 21, 24, 32, 41, 45, 51, 53]);
  assert.deepEqual(mac[0], { pid: 20, source: 'chatgpt', project: '', link: '', app: 'ChatGPT', session: '20' });
  assert.deepEqual(mac[3], { pid: 32, source: 'claude', project: 'sub',
    link: 'pet-focus://tty/Apple_Terminal/ttys001', app: '', session: 'ttys001' });
  assert.equal(mac[4].link, 'pet-focus://tty/iTerm.app/ttys123456');
  assert.equal(mac[4].project, 'repo');
  assert.equal(mac[5].link, '');
  assert.equal(mac[6].link, 'pet-focus://app/WarpTerminal');
  assert.equal(mac[7].link, '');
  assert.ok(mac.slice(5).every(row => !row.project));
  assert.doesNotMatch(JSON.stringify(mac), /private|Applications|untracked/);

  const read = [];
  const linux = await discover({
    uid: 1000, platform: 'linux',
    runFile: async () => '11 1 ? cursor\n12 1 ? claude\n13 1 pts/3 claude\n14 1 tty1 codex\n15 1 ? node',
    io: {
      ...fakeIO,
      async readlink(file) {
        read.push(file);
        if (file === '/proc/14/cwd') throw new Error('process gone');
        return '/private/repo/src';
      }
    }
  });
  assert.deepEqual(read, ['/proc/13/cwd', '/proc/14/cwd']);
  assert.deepEqual(linux.map(row => [row.source, row.session, row.project]),
    [['cursor', '11', ''], ['claude', 'pts/3', 'repo'], ['codex', 'tty1', '']]);
  assert.ok(linux.every(row => !row.link && !row.app));

  let peak = 0;
  let count = 0;
  const many = await discover({
    platform: 'linux', uid: 77,
    runFile: async () => Array.from({ length: 48 }, (_, i) => (i + 1) + ' 1 pts/' + i + ' codex').join('\n'),
    io: { ...fakeIO, async readlink() {
      peak = Math.max(peak, ++count);
      await new Promise(resolve => setImmediate(resolve));
      count--;
      return '/private/repo';
    } }
  });
  assert.equal(many.length, 32);
  assert.equal(peak, 3);
  const unsupported = { uid: 100, platform: 'win32', io: fakeIO, runFile: async () => { throw Error(); } };
  assert.deepEqual(await discover(unsupported), []);
  assert.deepEqual(await discover({ ...unsupported, platform: 'darwin' }), []);
  const noCwd = await discover({ platform: 'darwin', uid: 100, io: fakeIO,
    runFile: async file => { if (file === '/bin/ps') return '12 1 ttys123 codex'; throw Error(); } });
  assert.equal(noCwd[0].project, '');
  const slow = await discover({ platform: 'linux', uid: 100, budgetMs: 10,
    runFile: async () => '12 1 pts/1 codex', io: { readlink: () => new Promise(() => {}) } });
  assert.deepEqual(slow.map(r => r.pid), [12]);
  console.log('Discovery fixtures passed: GUI, CLI, parent TTY, cwd, privacy, bounds and failures.');
}

runTests().catch(err => { console.error(err); process.exitCode = 1; });
