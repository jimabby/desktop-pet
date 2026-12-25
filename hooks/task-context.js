'use strict';

// Only labels on this list can be inferred from an executable. The command,
// arguments, prompt, and credentials are never used as notification text.
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

const TOOLS = new Map([
  ['claude', 'claude'], ['claude-code', 'claude'], ['@anthropic-ai/claude-code', 'claude'],
  ['codex', 'codex'], ['@openai/codex', 'codex'],
  ['gemini', 'gemini'], ['@google/gemini-cli', 'gemini'],
  ['cursor-agent', 'cursor'], ['aider', 'aider'], ['aider-chat', 'aider'],
  ['opencode', 'opencode'], ['opencode-ai', 'opencode'],
  ['copilot', 'copilot'], ['@github/copilot', 'copilot'],
  ['ollama', 'ollama'], ['qwen', 'qwen'], ['kimi', 'kimi'], ['cline', 'cline']
]);
const EDITORS = new Set(['vscode', 'vscode-insiders', 'cursor', 'windsurf']);
const TERMINALS = new Set(['Apple_Terminal', 'iTerm.app', 'WarpTerminal', 'ghostty',
  'WezTerm', 'Hyper', 'Tabby', 'kitty', 'alacritty']);
const label = (value, limit) => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, limit) : '';

function commandSource(command, args) {
  const exe = path.win32.basename(command || '').toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/, '');
  if (TOOLS.has(exe)) return TOOLS.get(exe);
  if (exe === 'gh' && args[0] === 'copilot') return 'copilot';
  if (/^python(?:3(?:\.\d+)?)?$/.test(exe) && args[0] === '-m' && args[1] === 'aider') return 'aider';
  // Inspect just the executable/package slot. Never match words in a prompt.
  let i = 0;
  if (exe === 'npx' || exe === 'bunx' || exe === 'uvx') i = 0;
  else if ((exe === 'pnpm' || exe === 'yarn') && args[0] === 'dlx') i = 1;
  else if (exe === 'npm' && args[0] === 'exec') i = 1;
  else return '';
  while (['--yes', '-y', '--'].includes(args[i])) i++;
  const pkg = (args[i] || '').toLowerCase().replace(/@[-\w.]+$/, '');
  return TOOLS.get(pkg) || '';
}

function detectSource(env, command = '', args = [], claudeHook = false) {
  const explicit = label(env.PET_SOURCE, 40);
  if (explicit) return explicit;
  if (claudeHook) return 'claude';
  const direct = commandSource(command, args);
  if (direct) return direct;
  // A key or installed editor says nothing about which CLI is running.
  if (env.CLAUDECODE === '1') return 'claude';
  if (env.CODEX_THREAD_ID) return 'codex';
  if (env.GEMINI_CLI === '1' || env.GEMINI_CLI === 'true') return 'gemini';
  if (env.CURSOR_AGENT === '1') return 'cursor';
  return 'cli';
}

// A .git file marks linked worktrees and submodules. We only inspect the
// marker type, never shell out to Git or open repository config files.
function projectRoot(cwd) {
  let dir = cwd;
  for (;;) {
    try {
      const marker = fs.statSync(path.join(dir, '.git'));
      if (marker.isDirectory() || marker.isFile()) return dir;
    } catch { /* not a repository at this level */ }
    const parent = path.dirname(dir);
    if (parent === dir) return cwd;
    dir = parent;
  }
}

function currentTty() {
  try {
    // Hooks often have JSON on stdin and notifications discard stdio. Query
    // our controlling terminal, not the shell's last saved TTY variable.
    return execFileSync('/bin/ps', ['-p', String(process.pid), '-o', 'tty='], {
      encoding: 'utf8', timeout: 250, maxBuffer: 1024, stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch { return ''; }
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function terminalLink(term, env, readTty) {
  if (!['Apple_Terminal', 'iTerm.app'].includes(term) ||
      env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY || env.TMUX || env.STY) return '';
  const tty = /^(?:\/dev\/)?(ttys\d{3,6})$/.exec(readTty());
  if (!tty) return '';
  const sid = term === 'iTerm.app'
    ? (env.ITERM_SESSION_ID || '').replace(/^w\d+t\d+p\d+:/, '')
    : env.TERM_SESSION_ID;
  return 'pet-focus://tty/' + term + '/' + tty[1] + (UUID.test(sid) ? '?sid=' + sid : '');
}

function openTarget(root, env, platform = process.platform, readTty = currentTty) {
  if (env.PET_OPEN_URL) return { link: env.PET_OPEN_URL, linkText: 'Open →' };
  const term = env.TERM_PROGRAM;
  const mac = platform === 'darwin';
  const exact = mac && terminalLink(term, env, readTty);
  if (exact) return { link: exact, linkText: 'Open terminal →' };
  let editor = env.PET_EDITOR_SCHEME;
  if (!EDITORS.has(editor)) {
    if (env.CURSOR_TRACE_ID || term === 'cursor') editor = 'cursor';
    else if (term === 'windsurf') editor = 'windsurf';
    else if (term === 'vscode-insiders') editor = 'vscode-insiders';
    else if (term === 'vscode' || env.VSCODE_PID || env.VSCODE_GIT_IPC_HANDLE) editor = 'vscode';
    else editor = '';
  }
  if (root && editor) {
    const file = pathToFileURL(root);
    if (!file.host) return { link: editor + '://file' + file.pathname, linkText: 'Open editor →' };
  }
  if (mac && TERMINALS.has(term)) {
    return { link: 'pet-focus://app/' + term, linkText: 'Open terminal →' };
  }
  return { link: '', linkText: '' };
}

function taskContext(env, cwd) {
  const valid = value => typeof value === 'string' && path.isAbsolute(value) && !value.includes('\0');
  const here = valid(cwd) ? cwd : valid(env.CLAUDE_PROJECT_DIR) ? env.CLAUDE_PROJECT_DIR : process.cwd();
  const root = projectRoot(path.normalize(here));
  return {
    project: label(env.PET_PROJECT, 120) || label(path.basename(root), 120),
    ...openTarget(root, env)
  };
}

module.exports = { detectSource, taskContext, openTarget, projectRoot };
