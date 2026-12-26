'use strict';

// Discovery sees executable names, not tasks. Never request command lines,
// environment blocks, window titles, or the contents of a project.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const path = require('node:path').posix;
const exec = promisify(execFile);

const APPS = new Map([
  ['ChatGPT', 'chatgpt'], ['Claude', 'claude'], ['Codex', 'codex'],
  ['Cursor', 'cursor'], ['Windsurf', 'windsurf'], ['Gemini', 'gemini'],
  ['Perplexity', 'perplexity'], ['DeepSeek', 'deepseek'], ['Grok', 'grok'], ['Ollama', 'ollama'],
  ['LM Studio', 'lmstudio'], ['OpenCode', 'opencode'], ['Antigravity', 'antigravity']
]);
const CLI = new Map([
  ['claude', 'claude'], ['claude-code', 'claude'], ['codex', 'codex'],
  ['gemini', 'gemini'], ['grok', 'grok'], ['deepseek', 'deepseek'], ['aider', 'aider'], ['cursor-agent', 'cursor'],
  ['opencode', 'opencode'], ['copilot', 'copilot'], ['ollama', 'ollama'],
  ['qwen', 'qwen'], ['kimi', 'kimi'], ['cline', 'cline']
]);
const TERMINALS = new Map([
  ['Terminal', 'Apple_Terminal'], ['iTerm2', 'iTerm.app'], ['iTerm', 'iTerm.app'],
  ['Warp', 'WarpTerminal'], ['WarpTerminal', 'WarpTerminal'], ['ghostty', 'ghostty'],
  ['wezterm-gui', 'WezTerm'], ['WezTerm', 'WezTerm'], ['Hyper', 'Hyper'],
  ['Tabby', 'Tabby'], ['kitty', 'kitty'], ['alacritty', 'alacritty'], ['Alacritty', 'alacritty']
]);
const MAX_MATCHES = 32;
const MAX_DEPTH = 20;
const isKnownApp = name => APPS.has(name);

async function run(file, args) {
  const { stdout } = await exec(file, args, {
    timeout: 650, maxBuffer: 768 * 1024, env: { LC_ALL: 'C' }
  });
  return stdout;
}

function processes(text) {
  const entries = new Map();
  for (const line of text.split('\n', 8192)) {
    const row = /^\s*(\d{1,9})\s+(\d{1,9})\s+(\S+)\s+(.+?)\s*$/.exec(line);
    if (!row || !Number(row[1])) continue;
    const [, pid, ppid, device, comm] = row;
    const tty = device.replace(/^\/dev\//, '');
    entries.set(+pid, { pid: +pid, ppid: +ppid, tty, comm, name: path.basename(comm) });
  }
  return entries;
}

function terminalLink(entry, entries) {
  let parent = entries.get(entry.ppid);
  for (let hops = 0; parent && hops < MAX_DEPTH; hops++, parent = entries.get(parent.ppid)) {
    if (/^(tmux|screen|sshd|ssh)(:|$)/.test(parent.name)) break;
    const app = TERMINALS.get(parent.name);
    if (app) {
      if (['Apple_Terminal', 'iTerm.app'].includes(app) && /^ttys\d{3,6}$/.test(entry.tty)) {
        return 'pet-focus://tty/' + app + '/' + entry.tty;
      }
      return 'pet-focus://app/' + app;
    }
  }
  return '';
}

function guiName(entry, mac) {
  if (mac && entry.comm.includes('/')) {
    // A bundled helper or language server isn't the desktop app.
    const bundle = /(?:^|\/)([^/]+)\.app\/Contents\/MacOS\/([^/]+)$/.exec(entry.comm);
    if (!bundle || !isKnownApp(bundle[1])) return '';
    return [bundle[1], 'Electron'].includes(bundle[2]) ? bundle[1] : '';
  }
  if (isKnownApp(entry.name)) return entry.name;
  if (!mac) {
    // Don't promote a terminal-less CLI worker to a GUI session.
    if (entry.name === 'cursor') return 'Cursor';
    if (entry.name === 'windsurf') return 'Windsurf';
    if (entry.name === 'antigravity') return 'Antigravity';
  }
  return '';
}

async function macCwds(runFile, uid, pids) {
  const dirs = new Map();
  const output = await runFile('/usr/sbin/lsof', [
    '-nP', '-a', '-u', String(uid), '-p', pids.join(','), '-d', 'cwd', '-F0pfn'
  ]);
  // NUL-terminated fields keep a file name from injecting a second PID.
  let pid = 0;
  let cwd = false;
  for (const field of output.split('\0')) {
    const part = field.replace(/^\n/, '');
    if (part.startsWith('p')) {
      pid = Number(part.slice(1));
      cwd = false;
    } else if (part.startsWith('f')) cwd = part === 'fcwd';
    else if (cwd && part.startsWith('n/') && pids.includes(pid)) dirs.set(pid, part.slice(1));
  }
  return dirs;
}

async function projectName(dir, io, active) {
  if (!dir || !path.isAbsolute(dir) || /[\x00-\x1f\x7f]/.test(dir) || dir.length > 4096) return '';
  for (let depth = 0; active() && depth < MAX_DEPTH && dir !== '/'; depth++, dir = path.dirname(dir)) {
    try {
      const marker = await io.lstat(path.join(dir, '.git'));
      if (marker.isDirectory() || marker.isFile()) return path.basename(dir).slice(0, 120);
    } catch (err) {
      if (err.code !== 'ENOENT') break;
    }
  }
  return '';
}

// Tests inject all data sources. No background scanner or timer lives here.
async function discover({ platform = process.platform, uid = process.getuid?.(),
  runFile = run, io = fs, budgetMs = 1800 } = {}) {
  if (!['darwin', 'linux'].includes(platform) || !Number.isSafeInteger(uid) || uid < 0) return [];
  const mac = platform === 'darwin';
  const rows = [];
  let stopped = false;
  let timer;
  async function scan() {
    const args = ['-ww', '-U', String(uid), '-o', 'pid=,ppid=,tty=,comm='];
    if (mac) args.unshift('-x');
    const entries = processes(await runFile('/bin/ps', args));
    const clients = [];
    const seenApps = new Set();
    for (const item of entries.values()) {
      if (stopped || rows.length >= MAX_MATCHES) break;
      const { pid, tty } = item;
      const app = guiName(item, mac);
      if (app) {
        if (seenApps.has(app)) continue;
        seenApps.add(app);
        rows.push({ pid, source: APPS.get(app), project: '', link: '', app: mac ? app : '', session: String(pid) });
      } else if (CLI.has(item.name) && (mac ? /^ttys\d{3,6}$/ : /^(?:pts\/\d{1,7}|tty\d{1,6})$/).test(tty)) {
        const row = { pid, source: CLI.get(item.name), project: '', link: mac ? terminalLink(item, entries) : '',
          app: '', session: tty };
        rows.push(row);
        clients.push(row);
      }
    }
    if (stopped || !clients.length) return;
    const dirs = mac ? await macCwds(runFile, uid, clients.map(row => row.pid)) : null;
    let index = 0;
    async function worker() {
      while (!stopped && index < clients.length) {
        const row = clients[index++];
        try {
          const dir = mac ? dirs.get(row.pid) : await io.readlink('/proc/' + row.pid + '/cwd');
          const name = await projectName(dir, io, () => !stopped);
          if (!stopped) row.project = name;
        } catch { /* The process or directory may already be gone. */ }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, clients.length) }, worker));
  }
  try {
    await Promise.race([scan(), new Promise(resolve => { timer = setTimeout(resolve, budgetMs); })]);
  } catch { /* Missing ps or lsof: keep whatever was identified safely. */ }
  finally { stopped = true; clearTimeout(timer); }
  return rows;
}

module.exports = { discover, isKnownApp };
