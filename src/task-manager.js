'use strict';
const { discover, isKnownApp } = require('./discovery');
const { parseTarget, openTarget } = require('./task-targets');

const labels = {
  tab: ['Return to tab', '返回终端标签页'], terminal: ['Show terminal', '显示终端应用'],
  editor: ['Open project', '打开项目'], chat: ['Open chat', '打开对话'],
  web: ['Open link', '打开链接'], app: ['Show app', '切回应用']
};

function createTaskManager({ store, sessions, openConfirms, acknowledgeConfirm, shell, ui,
  platform = process.platform, scan = discover, clock = Date.now, exec, changed = () => {} }) {
  const supported = ['darwin', 'linux'].includes(platform);
  const enabled = () => supported && store.get('discoverTools') === true;
  const allowed = () => enabled() && !store.get('presentation');
  const found = new Map(), opening = new Set();
  let generation = 0, nextScan = 0, scanning = false, error = '', serial = 0;
  function clear() {
    generation++;
    found.clear();
    nextScan = 0;
    error = '';
  }
  function setDiscovery(value) {
    if (!supported || typeof value !== 'boolean') throw new Error(ui('Unavailable', '此系统不支持自动发现'));
    store.set('discoverTools', value);
    clear();
  }
  const same = (a, b) => a && ['pid','source','session','link','app','project'].every(k => a[k] === b[k]);
  async function poll() {
    if (!allowed()) { clear(); return; }
    if (scanning || clock() < nextScan) return;
    const epoch = generation;
    scanning = true;
    error = '';
    nextScan = clock() + 20000;
    try {
      const items = await scan();
      if (!allowed() || epoch !== generation) return;
      const previous = new Map(found);
      found.clear();
      for (const item of items) {
        const key = 'detected:' + item.pid;
        const old = previous.get(key);
        found.set(key, { ...item, key, detected: true, status: 'detected', updatedAt: clock(),
          jumpId: same(old, item) ? old.jumpId : 'd' + (++serial) });
      }
    } catch {
      if (epoch === generation) {
        found.clear();
        error = ui('Discovery unavailable', '自动发现暂不可用');
      }
    } finally {
      scanning = false;
      changed();
    }
  }
  function target(row) {
    if (row?.detected && platform === 'darwin' && row.app && isKnownApp(row.app))
      return { kind: 'app', app: row.app };
    return parseTarget(row?.link, platform);
  }
  function describe(row) {
    const t = target(row);
    return { canJump: !!t, jumpLabel: t ? ui(...labels[t.kind]) : '' };
  }
  function view(row) {
    // Window handles, editor paths and chat URLs stay in the main process.
    const { link, app, pid, ...rest } = row;
    return { ...rest, ...describe(row) };
  }
  function snapshot({ refresh = true } = {}) {
    if (refresh) void poll();
    const rows = sessions.list();
    const visible = rows.map(view);
    if (allowed()) {
      for (const item of found.values()) {
        const duplicate = rows.some(r => ['busy','confirm'].includes(r.status) && item.source === r.source &&
          ((item.link && item.link.split('?')[0] === r.link.split('?')[0]) ||
           (!item.link && item.project && item.project === r.project)));
        if (!duplicate) visible.push(view(item));
      }
    }
    return {
      sessions: visible, prompts: [...openConfirms].map(([key, p]) => view({ key, ...p })),
      discovery: { supported, enabled: enabled(), scanning: allowed() && scanning, error }
    };
  }
  async function jump(key, expected) {
    const prompt = openConfirms.get(key);
    const row = prompt || sessions.get(key) || (allowed() && found.get(key));
    const t = target(row);
    const missing = ui('Target changed or unavailable. Refresh the task list.', '目标已变更或不可用，请刷新任务列表。');
    if (!t || (expected != null && expected !== row.jumpId)) throw new Error(missing);
    if (opening.has(key)) throw new Error(ui('Switch already in progress.', '正在切换，请稍候。'));
    opening.add(key);
    try {
      if (row.detected) {
        const current = await scan();
        if (!allowed() || found.get(key)?.jumpId !== row.jumpId || !current.some(item => same(row, item))) {
          found.delete(key);
          throw new Error(missing);
        }
      }
      const ok = await openTarget(t, { shell, exec, ageMs: Math.max(0, clock() - (row.startedAt ?? row.at ?? row.updatedAt)) });
      if (!ok) throw new Error(missing);
      if (prompt && openConfirms.get(key) === prompt && !prompt.acked) acknowledgeConfirm(key);
      return ui('Switch requested.', '已请求切换。');
    } catch {
      throw new Error(t.kind === 'tab'
        ? ui('Check that the tab is open and macOS Automation is allowed.', '请检查标签页是否仍打开，以及 macOS 是否允许自动化控制。')
        : ui('Could not switch. Check the target and try again.', '切换失败，请检查目标是否仍然可用。'));
    } finally { opening.delete(key); }
  }
  return { describe, snapshot, setDiscovery, clear, jump, poll };
}
module.exports = { createTaskManager };
