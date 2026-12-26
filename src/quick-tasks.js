'use strict';

// Keep the pocket view small. No task text, URL, PID or absolute path is
// needed for a switch. Delayed requests stay separate from the active count.
function queue(snapshot, now, limit = 8) {
  const prompts = new Map(snapshot.prompts.map(p => [p.key, p]));
  const entries = [], delayed = [];
  const priority = { confirm: 0, error: 1, busy: 2, detected: 3, done: 4 };
  const add = (r, status, dest = entries) => {
    const label = s => String(s || '').split(/[\\/]/).filter(Boolean).pop()?.slice(0, 80) || '';
    const project = label(r.project);
    // Never treat a discovered PID or raw session identifier as a project.
    dest.push({ key: r.key, jumpId: r.jumpId, source: label(r.source), project,
      ...(r.projectSource ? { projectSource: r.projectSource } : {}),
      hint: /^(?:(?:Terminal|iTerm) \d{3,6}|#[a-f0-9]{6})$/i.test(r.hint || '') ? r.hint : '',
      status, until: status === 'delayed' ? r.snoozedUntil : 0, jumpLabel: r.canJump ? r.jumpLabel : '', since: r.at ?? (status === 'busy' ? r.startedAt : r.updatedAt) });
  };
  let count = 0, errors = 0, working = 0;
  for (const p of prompts.values()) {
    if (p.acked) continue;
    if (p.snoozedUntil > now) { add(p, 'delayed', delayed); continue; }
    add(p, 'confirm');
    count++;
  }
  for (const r of snapshot.sessions) {
    if (prompts.has(r.key) || !['busy','detected','done','error'].includes(r.status)) continue;
    if (r.status === 'error') errors++;
    if (r.status === 'busy') working++;
    add(r, r.status);
  }
  entries.sort((a,b) => priority[a.status] - priority[b.status] ||
    (a.status === 'confirm' ? a.since - b.since : b.since - a.since));
  delayed.sort((a, b) => a.until - b.until);
  return { count, errors, working, rows: entries.slice(0, limit), more: Math.max(0, entries.length - limit),
    delayed: delayed.slice(0, limit), delayedCount: delayed.length };
}

function placement(pet, area, rows = 0) {
  const width = Math.min(rows >= 4 ? 360 : 334, area.width);
  const height = Math.min(rows >= 5 ? 582 : rows === 4 ? 520 : 486, area.height);
  const offset = Math.round(pet.width * .84);
  const right = pet.x + offset, left = pet.x + pet.width - offset - width;
  const edge = area.x + area.width, bottom = area.y + area.height;
  // Along the wider side, or above/below on a narrow, tall display.
  const fits = right + width <= edge || left >= area.x;
  const x = right + width <= edge || (left < area.x && edge - right > left + width - area.x) ? right : left;
  const y = !fits && pet.y - height >= area.y ? pet.y - height :
    !fits && pet.y + pet.height + height <= bottom ? pet.y + pet.height : pet.y + pet.height - height;
  return { width, height, x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)) };
}

function installQuickTasks({ BrowserWindow, ipcMain, screen, getPet, tasks, store, ui, sourceLabel,
  openConfirms, acknowledgeConfirm, wakeSnoozedConfirms, openStats, pushSettings, stopMotion }) {
  const path = require('path');
  let panel, lastBadge, lastPet, lastView;
  const allowed = () => !store.get('presentation') && !store.get('hidden');
  const close = () => { if (panel && !panel.isDestroyed()) panel.destroy(); panel = null; };
  function refresh() {
    const pet = getPet();
    if (!pet || pet.isDestroyed() || !allowed()) { close(); lastBadge = null; return; }
    const { count, working, errors, rows, more, delayed, delayedCount } = queue(tasks.snapshot({ refresh: false }), Date.now(), panel ? Infinity : 0);
    const compact = !!store.get('compactAi');
    const badge = { count, working, errors, compact };
    const sig = JSON.stringify(badge);
    if (lastPet !== pet || sig !== lastBadge) {
      pet.webContents.send('quick:badge', badge);
      lastBadge = sig; lastPet = pet;
    }
    if (!panel || panel.isDestroyed()) return;
    const format = r => ({ ...r, source: sourceLabel(r.source) || r.source });
    const view = { ...badge, more, rows: rows.map(format), delayed: delayed.map(format), delayedCount };
    const key = JSON.stringify(view);
    if (key !== lastView) { lastView = key; panel.webContents.send('quick:view', view); }
  }
  ipcMain.on('quick:show', e => {
    const pet = getPet();
    if (!pet || pet.isDestroyed() || e.sender !== pet.webContents || !allowed()) return;
    if (panel) { close(); return; }
    stopMotion?.();
    const bounds = pet.getBounds();
    // Size once at opening. A new reply must not move a button mid-click.
    const initial = queue(tasks.snapshot({ refresh: false }), Date.now(), 5);
    const rows = Math.max(initial.rows.length, initial.delayed.length);
    const p = new BrowserWindow({ ...placement(bounds, screen.getDisplayMatching(bounds).workArea, rows),
      show: false, frame: false, transparent: true, resizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      webPreferences: { preload: path.join(__dirname, 'quick-preload.js'), sandbox: true,
        contextIsolation: true, nodeIntegration: false } });
    panel = p;
    p.setAlwaysOnTop(true, 'screen-saver');
    const align = () => {
      if (panel !== p || p.isDestroyed() || pet.isDestroyed()) return;
      const b = pet.getBounds();
      const next = placement(b, screen.getDisplayMatching(b).workArea, rows);
      const old = p.getBounds();
      if (Object.keys(next).some(k => old[k] !== next[k])) p.setBounds(next);
    };
    pet.on('move', align);
    pet.on('resize', align);
    screen.on('display-metrics-changed', align);
    screen.on('display-removed', align);
    p.on('closed', () => {
      pet.removeListener('move', align);
      pet.removeListener('resize', align);
      screen.removeListener('display-metrics-changed', align);
      screen.removeListener('display-removed', align);
      lastView = null;
      if (panel === p) panel = null;
    });
    p.on('blur', () => { if (panel === p) close(); });
    p.webContents.once('did-finish-load', () => {
      if (panel !== p || p.isDestroyed()) return;
      lastView = null;
      refresh();
      if (panel === p) p.show();
    });
    p.loadFile(path.join(__dirname, 'renderer', 'quick.html'), { query: { lang: ui('en','zh-CN') } });
    void tasks.poll();
  });
  ipcMain.handle('quick:choose', async (event, action, key, id) => {
    const p = panel;
    if (!p || p.isDestroyed() || p.webContents !== event.sender || !allowed()) return;
    if (action === 'close') { close(); return; }
    if (action === 'inbox') { close(); openStats('inbox'); return; }
    if (action === 'compact') {
      store.set('compactAi', !store.get('compactAi'));
      pushSettings();
      return;
    }
    if (typeof key !== 'string' || id == null) return;
    const stale = ui('This task has changed.', '任务已更新，请重新选择。');
    if (action === 'later') {
      const prompt = openConfirms.get(key);
      if (!prompt || prompt.acked || prompt.jumpId !== id || prompt.snoozedUntil > Date.now()) return stale;
      acknowledgeConfirm(key, 300000);
    } else if (action === 'wake') {
      const prompt = openConfirms.get(key);
      if (!prompt || prompt.acked || prompt.jumpId !== id || !(prompt.snoozedUntil > Date.now())) return stale;
      wakeSnoozedConfirms(key);
    } else if (action === 'jump') {
      try { await tasks.jump(key, id); }
      catch (err) { return err.message; }
      if (panel === p) close();
    }
  });
  return { refresh, close, isOpen: () => !!panel && !panel.isDestroyed() };
}
module.exports = { queue, placement, installQuickTasks };
