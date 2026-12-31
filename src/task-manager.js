'use strict';
const { discover, isKnownApp } = require('./discovery');
const { parseTarget, openTarget } = require('./task-targets');

const labels = {
  tab: ['Return to tab', '返回终端标签页'], terminal: ['Show terminal', '显示终端应用'],
  editor: ['Open project', '打开项目'], chat: ['Open chat', '打开对话'],
  web: ['Open link', '打开链接'], app: ['Show app', '切回应用']
};

function createTaskManager({ browserBridge, store, sessions, openConfirms, acknowledgeConfirm, shell, ui,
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
    // Keep full conversation IDs and window handles in the main process.
    // The last few characters are enough to tell otherwise identical rows apart.
    let hint = '';
    if (t?.kind === 'tab') {
      hint = (t.term === 'Apple_Terminal' ? 'Terminal ' : 'iTerm ') + t.tty.slice(4);
    } else if (t?.kind === 'chat') {
      const id = new URL(t.url).pathname.split('/').filter(Boolean).pop();
      if (/^(?:[a-f\d]{16}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i.test(id || '')) {
        hint = '#' + id.slice(-6);
      }
    }
    return { canJump: !!t, jumpLabel: t ? ui(...labels[t.kind]) : '', ...(hint ? { hint } : {}) };
  }
  function view(row) {
    // Window handles, editor paths and chat URLs stay in the main process.
    const { link, app, pid, ...rest } = row;
    // Guest rows can be focused only through the paired extension. Do not
    // translate them into an openable target, even for the full inbox.
    if (row.browser && row.projectSource === 'guest')
      return { ...rest, canJump:true, jumpLabel:ui('Return to tab','回原标签') };
    if (row.browser) return { ...rest, ...describe(row), jumpLabel:ui('Return to tab','回原标签') };
    if (rest.projectSource === 'none' && link && rest.session?.startsWith('web:')) rest.project = '';
    return { ...rest, ...describe(row) };
  }
  function snapshot({ refresh = true } = {}) {
    if (refresh) void poll();
    const rows = sessions.list();
    const tabs = !store.get('presentation') && browserBridge ? browserBridge.list() : [];
    const visible = [];
    // Pair web status with *one* unambiguous matching tab only. Keep two
    // copies of the same chat in different windows as separate targets.
    const live = new Map();
    for (const row of rows) {
      if (row.link && row.session?.startsWith('web:') && tabs.some(t => t.link === row.link && t.source === row.source)) {
        const previous = live.get(row.link);
        if (!previous || previous.updatedAt < row.updatedAt) live.set(row.link,row);
      } else visible.push(view(row));
    }
    for (const tab of tabs) {
      const event = live.get(tab.link);
      const item = view(tab);
      if (event && tabs.filter(t => t.link === tab.link).length === 1) {
        if (event.projectSource === 'manual' || (!tab.project && event.projectSource === 'auto')) {
          item.project = event.project;
          item.projectSource = event.projectSource;
        }
        if (['busy','done','error'].includes(event.status)) {
          item.detected = false;
          item.status = event.status;
          item.startedAt = event.startedAt;
          item.updatedAt = event.updatedAt;
        }
      }
      visible.push(item);
    }
    if (allowed()) {
      for (const item of found.values()) {
        // An app-level target (e.g. Warp) may host several projects.
        // Only an exact terminal tab or a matching coarse project can merge.
        const duplicate = rows.some(r => {
          if (!['busy','confirm'].includes(r.status) || item.source !== r.source) return false;
          if (item.link?.startsWith('pet-focus://tty/')) {
            return item.link.split('?')[0] === (r.link || '').split('?')[0];
          }
          return !!item.project && item.project === r.project && (!item.link || item.link === r.link);
        });
        if (!duplicate) visible.push(view(item));
      }
    }
    return {
      sessions: visible, prompts: [...openConfirms].map(([key, p]) => view({ key, ...p })),
      discovery: { supported, enabled: enabled(), scanning: allowed() && scanning, error }
    };
  }
  async function jump(key, expected) {
    if (typeof key === 'string' && key.startsWith('browser:')) {
      if (store.get('presentation') || !browserBridge || !(await browserBridge.jump(key, expected))) {
        throw new Error(ui('Tab changed or closed. Refresh the list.', '标签页已切换或关闭，请刷新列表。'));
      }
      return ui('Returned to the original tab.', '已返回原标签页。');
    }
    const prompt = openConfirms.get(key);
    const row = prompt || sessions.get(key) || (allowed() && found.get(key));
    const t = target(row);
    const missing = ui('Target changed or unavailable. Refresh the task list.', '目标已变更或不可用，请刷新任务列表。');
    if (!t || (expected != null && expected !== row.jumpId)) throw new Error(missing);
    // The notification and the full inbox may still have the userscript
    // session key. Do not spawn a duplicate tab when an exact one is paired.
    if (browserBridge && row.session?.startsWith('web:') && t.kind === 'chat') {
      const matches = browserBridge.list().filter(tab => tab.link === row.link && tab.source === row.source);
      if (matches.length) {
        if (matches.length !== 1 || store.get('presentation') ||
            !(await browserBridge.jump(matches[0].key,matches[0].jumpId))) throw new Error(missing);
        return ui('Returned to the original tab.', '已返回原标签页。');
      }
    }
    if (opening.has(key)) throw new Error(ui('Switch already in progress.', '正在切换，请稍候。'));
    opening.add(key);
    try {
      if (row.detected) {
        const current = await scan();
        if (!allowed() || found.get(key)?.jumpId !== row.jumpId || !current.some(item => same(row, item))) {
          // A parallel refresh may already have found a new window at this PID.
          if (found.get(key)?.jumpId === row.jumpId) { found.delete(key); changed(); }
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
