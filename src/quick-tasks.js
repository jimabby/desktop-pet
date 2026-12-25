'use strict';

// Keep the pocket view small. No task text, URL, PID or absolute path is
// needed for a switch. Delayed requests stay separate from the active count.
function queue(snapshot, now) {
  const prompts = new Map(snapshot.prompts.map(p => [p.key, p]));
  const entries = [], delayed = [];
  const priority = { confirm: 0, error: 1, busy: 2, detected: 3, done: 4 };
  const add = (r, status, dest = entries) => {
    const label = s => String(s || '').split(/[\\/]/).filter(Boolean).pop()?.slice(0, 80) || '';
    dest.push({ key: r.key, jumpId: r.jumpId, source: label(r.source), project: label(r.project || r.session),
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
  return { count, errors, working, rows: entries.slice(0, 8), more: Math.max(0, entries.length - 8),
    delayed: delayed.slice(0, 8), delayedCount: delayed.length };
}

function placement(pet, area) {
  const width = Math.min(334, area.width), height = Math.min(448, area.height);
  const offset = Math.round(pet.width * .84);
  const right = pet.x + offset, left = pet.x + pet.width - offset - width;
  const x = right + width <= area.x + area.width ? right : left;
  const y = pet.y + pet.height - height;
  return { width, height, x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)) };
}

function installQuickTasks({ BrowserWindow, ipcMain, screen, getPet, tasks, store, ui, sourceLabel,
  openConfirms, acknowledgeConfirm, wakeSnoozedConfirms, openStats, pushSettings }) {
  const path = require('path');
  let panel, lastBadge, lastPet, lastView;
  const allowed = () => !store.get('presentation') && !store.get('hidden');
  const close = () => { if (panel && !panel.isDestroyed()) panel.destroy(); panel = null; };
  function refresh() {
    const pet = getPet();
    if (!pet || pet.isDestroyed() || !allowed()) { close(); lastBadge = null; return; }
    const { count, working, errors, rows, more, delayed, delayedCount } = queue(tasks.snapshot({ refresh: false }), Date.now());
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
    const bounds = pet.getBounds();
    const p = new BrowserWindow({ ...placement(bounds, screen.getDisplayMatching(bounds).workArea),
      show: false, frame: false, transparent: true, resizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      webPreferences: { preload: path.join(__dirname, 'quick-preload.js'), sandbox: true,
        contextIsolation: true, nodeIntegration: false } });
    panel = p;
    p.setAlwaysOnTop(true, 'screen-saver');
    p.on('closed', () => { if (panel === p) panel = null; });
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
  return { refresh, close };
}
module.exports = { queue, placement, installQuickTasks };
