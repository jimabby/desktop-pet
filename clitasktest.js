'use strict';

// Isolate the local receiver from the user's pet and its saved connection.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { detectSource, projectRoot, taskContext, openTarget } = require('./hooks/task-context');

const hookDir = path.join(__dirname, 'hooks');
const root = projectRoot(hookDir);
const editor = 'vscode://file' + pathToFileURL(root).pathname;
const sid = '8E53ABCD-4173-4AB2-8CBC-B99C5A9DA200';
const macTarget = (env, tty) => openTarget(root, env, 'darwin', () => tty).link;
const term = { TERM_PROGRAM: 'Apple_Terminal' };
const iterm = { TERM_PROGRAM: 'iTerm.app' };

function cases() {
  assert.equal(detectSource({ PET_SOURCE: 'build' }, 'codex'), 'build');
  assert.equal(detectSource({ CODEX_THREAD_ID: sid }, '', [], true), 'claude');
  assert.equal(detectSource({ CLAUDECODE: '1' }, '/usr/local/bin/codex'), 'codex');
  assert.equal(detectSource({}, 'C:\\tools\\Claude.CMD'), 'claude');
  assert.equal(detectSource({}, 'npx', ['-y', '@google/gemini-cli@latest']), 'gemini');
  assert.equal(detectSource({}, 'pnpm', ['dlx', '@openai/codex']), 'codex');
  assert.equal(detectSource({}, 'uvx', ['aider-chat']), 'aider');
  assert.equal(detectSource({}, 'node', ['-e', 'codex']), 'cli');
  assert.equal(detectSource({}, 'npm', ['run', 'claude']), 'cli');
  assert.equal(detectSource({ OPENAI_API_KEY: 'irrelevant', VSCODE_PID: '5' }), 'cli');
  assert.equal(detectSource({ CODEX_THREAD_ID: sid }), 'codex');
  assert.equal(taskContext({ PET_PROJECT: 'Custom' }, hookDir).project, 'Custom');
  assert.equal(taskContext({}, hookDir).project, path.basename(root));
  assert.equal(taskContext({ CLAUDE_PROJECT_DIR: hookDir }).project, path.basename(root));
  assert.equal(macTarget({ ...term, TERM_SESSION_ID: sid }, '/dev/ttys012'),
    'pet-focus://tty/Apple_Terminal/ttys012?sid=' + sid);
  assert.equal(macTarget({ ...iterm, ITERM_SESSION_ID: 'w0t1p3:' + sid }, 'ttys123456'),
    'pet-focus://tty/iTerm.app/ttys123456?sid=' + sid);
  assert.equal(macTarget({ ...term, TERM_SESSION_ID: sid + '&not=allowed' }, 'ttys012'),
    'pet-focus://tty/Apple_Terminal/ttys012');
  for (const tty of ['??', 'ttys01', 'ttys0123456', '/dev/tty0', 'ttys012/other', 'ttys012?sid=x']) {
    assert.equal(macTarget(iterm, tty), 'pet-focus://app/iTerm.app');
  }
  assert.equal(macTarget({ ...iterm, TMUX: 'nested' }, 'ttys012'), 'pet-focus://app/iTerm.app');
  assert.equal(macTarget({ ...term, PET_OPEN_URL: 'https://example.org/' }, 'ttys123'), 'https://example.org/');
  assert.equal(macTarget({ TERM_PROGRAM: 'unknown' }, 'ttys012'), '');
  assert.equal(openTarget(root, term, 'linux').link, '');
  assert.equal(openTarget(root, { TERM_PROGRAM: 'vscode' }).link, editor);
  const escaped = openTarget(path.join(root, '包含 # 100% ?'), { PET_EDITOR_SCHEME: 'cursor' }).link;
  assert.ok(escaped.startsWith('cursor://file/') && escaped.endsWith('%20%23%20100%25%20%3F'));
}

async function integration() {
  const records = [];
  const receiver = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8').on('data', chunk => { body += chunk; }).on('end', () => {
      records.push(JSON.parse(body));
      res.end('{}');
    });
  });
  receiver.listen(0, '127.0.0.1');
  await once(receiver, 'listening');
  const env = {
    PATH: process.env.PATH, PET_PORT: String(receiver.address().port),
    PET_CONFIG: path.join(__dirname, 'no-configuration-here', 'pet-config.json'),
    PET_TOKEN: 'not-in-body', TERM_PROGRAM: 'vscode'
  };
  async function run(script, args, options = {}, input = '') {
    const child = spawn(process.execPath, [path.join(hookDir, script), ...args], {
      cwd: hookDir, env: { ...env, ...options }, stdio: ['pipe', 'ignore', 'inherit']
    });
    child.stdin.end(input);
    return (await once(child, 'close'))[0];
  }
  try {
    const wrap = [process.execPath, '-e', "process.exit(process.argv[1] === 'private-prompt' ? 7 : 8)", '--', 'private-prompt', '--token', 'private-key'];
    assert.equal(await run('pet-wrap.js', wrap), 7);
    assert.deepEqual(records.map(s => s.event), ['start', 'error']);
    assert.equal(records[0].session, records[1].session);
    assert.ok(records[0].session);
    for (const record of records) {
      assert.equal(record.source, 'cli');
      assert.equal(record.link, editor);
      assert.equal(record.project, path.basename(root));
      assert.ok(!record.attention);
    }
    assert.doesNotMatch(JSON.stringify(records), /private-prompt|private-key|not-in-body|process\.exit/);
    const custom = { PET_SOURCE: 'builder', PET_PROJECT: 'Dashboard', PET_OPEN_URL: 'https://example.org/tasks' };
    assert.equal(await run('pet-wrap.js', [process.execPath, '-e', ''], custom), 0);
    assert.notEqual(records[2].session, records[0].session);
    assert.deepEqual(records.slice(2).map(s => s.event), ['start', 'done']);
    for (const record of records.slice(2)) {
      assert.equal(record.source, 'builder');
      assert.equal(record.project, 'Dashboard');
      assert.equal(record.link, custom.PET_OPEN_URL);
    }
    for (const hook of ['UserPromptSubmit', 'PermissionRequest', 'Stop']) {
      assert.equal(await run('pet-notify.js', [], { CODEX_THREAD_ID: sid }, JSON.stringify({
        hook_event_name: hook, session_id: 'abc', cwd: hookDir, prompt: 'private-prompt', tool_name: 'Bash'
      })), 0);
    }
    assert.deepEqual(records.slice(4).map(s => s.event), ['start', 'confirm', 'done']);
    for (const record of records.slice(4)) {
      assert.equal(record.session, 'abc');
      assert.equal(record.source, 'claude');
      assert.equal(record.project, path.basename(root));
      assert.equal(record.link, editor);
      assert.equal(!!record.attention, record.event === 'confirm');
    }
    assert.doesNotMatch(JSON.stringify(records), /private-prompt|private-key|not-in-body/);
    assert.equal(await run('pet-notify.js', ['working', 'building'], { PET_SESSION: 'manual' }), 0);
    assert.equal(records.at(-1).event, 'busy');
    assert.equal(records.at(-1).session, 'manual');
    assert.equal(records.at(-1).text, 'building');
  } finally {
    receiver.close();
  }
}

cases();
integration().then(() => console.log('CLI task context, terminal links, hook routing and wrapper privacy passed.'))
  .catch(error => { console.error(error); process.exitCode = 1; });
