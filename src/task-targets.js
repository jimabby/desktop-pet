'use strict';
const { promisify } = require('util');
const run = promisify(require('child_process').execFile);
const { ALLOWED_LINK_SCHEMES } = require('./server');

const terminals = new Map(Object.entries({
  'iTerm.app': 'iTerm', Apple_Terminal: 'Terminal', WarpTerminal: 'Warp',
  ghostty: 'Ghostty', WezTerm: 'WezTerm', Hyper: 'Hyper', Tabby: 'Tabby',
  kitty: 'kitty', alacritty: 'Alacritty'
}));
const tab = /^pet-focus:\/\/tty\/(Apple_Terminal|iTerm\.app)\/(ttys\d{3,6})(?:\?sid=([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}))?$/i;
function parseTarget(link, platform = process.platform) {
  if (typeof link !== 'string' || !link || link.length > 2048 ||
      /[\u0000-\u001f\u007f\\]|%(?:00|0a|0d)/i.test(link)) return null;
  let url;
  try { url = new URL(link); } catch { return null; }
  if (!ALLOWED_LINK_SCHEMES.has(url.protocol) || url.username || url.password) return null;
  if (url.protocol === 'pet-focus:') {
    if (platform !== 'darwin') return null;
    const match = link.match(tab);
    if (match && terminals.has(match[1])) return { kind: 'tab', term: match[1], tty: match[2], sid: match[3] || '' };
    const app = link.match(/^pet-focus:\/\/app\/([\w.]+)$/);
    return app && terminals.has(app[1]) ? { kind: 'terminal', app: terminals.get(app[1]) } : null;
  }
  if (/^https?:\/\/[^/]/i.test(link) && url.hostname) {
    const chat = /^(chatgpt\.com|chat\.openai\.com|claude\.ai|gemini\.google\.com|grok\.com|chat\.deepseek\.com)$/.test(url.hostname);
    return { kind: chat ? 'chat' : 'web', url: url.href };
  }
  if (/^(vscode(?:-insiders)?|windsurf|cursor):\/\/file\/[^/]/.test(link) &&
      url.hostname === 'file' && !url.search && !url.hash && !/^(?:\/|%2f|%5c)/i.test(url.pathname.slice(1)))
    return { kind: 'editor', url: url.href };
  return null;
}

// Scripts are constant. Only the checked device and session ID travel in argv.
// Never type into the shell or click an approval in the target application.
const terminalScript = [
  'on run argv',
  'set wanted to "/dev/" & item 1 of argv',
  'tell application id "com.apple.Terminal"',
  'if not running then return "missing"',
  'repeat with w in windows',
  'repeat with t in tabs of w',
  'if (tty of t) is wanted then',
  'set selected of t to true',
  'set miniaturized of w to false',
  'set index of w to 1',
  'activate',
  'return "matched"',
  'end if',
  'end repeat',
  'end repeat',
  'end tell',
  'return "missing"',
  'end run'
].join('\n');
const itermScript = [
  'on run argv',
  'set wanted to "/dev/" & item 1 of argv',
  'set sid to item 2 of argv',
  'tell application id "com.googlecode.iterm2"',
  'if not running then return "missing"',
  'repeat with w in windows',
  'repeat with t in tabs of w',
  'repeat with s in sessions of t',
  'if (tty of s) is wanted and (sid is "" or (unique id of s) is sid) then',
  'tell w to select',
  'tell t to select',
  'tell s to select',
  'activate',
  'return "matched"',
  'end if',
  'end repeat',
  'end repeat',
  'end repeat',
  'end tell',
  'return "missing"',
  'end run'
].join('\n');

function elapsedSeconds(value) {
  const m = /^(\d+-)?(?:(\d+):)?(\d+):(\d+)$/.exec(value);
  return m ? (parseInt(m[1], 10) || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3]) * 60 + Number(m[4]) : -1;
}

async function openTarget(target, { shell, exec = run, ageMs = 0 }) {
  const opts = { timeout: 3500, maxBuffer: 65536 };
  if (target.kind === 'tab') {
    // A device number can be reassigned. Refuse it if no process on this
    // terminal predates the task. iTerm additionally exposes a session UUID.
    const { stdout } = await exec('/bin/ps', ['-t', target.tty, '-o', 'etime='], opts);
    if (!stdout.trim().split(/\s+/).some(t => elapsedSeconds(t) >= Math.floor(ageMs / 1000))) return false;
    const script = target.term === 'Apple_Terminal' ? terminalScript : itermScript;
    const result = await exec('/usr/bin/osascript', ['-e', script, target.tty, target.sid], { ...opts, timeout: 30000 });
    return result.stdout.trim() === 'matched';
  }
  if (target.kind === 'terminal' || target.kind === 'app') {
    await exec('/usr/bin/open', ['-a', target.app], opts);
    return true;
  }
  await shell.openExternal(target.url);
  return true;
}
module.exports = { parseTarget, openTarget, terminalScript, itermScript };
