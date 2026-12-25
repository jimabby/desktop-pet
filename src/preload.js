'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  openQuick: () => ipcRenderer.send('quick:show'),
  onBadge: cb => ipcRenderer.on('quick:badge', (_event, value) => cb(value)),

  // Click-through control
  setInteractive: (v) => ipcRenderer.send('set-interactive', !!v),

  // Dragging
  dragStart: () => ipcRenderer.send('drag-start'),
  dragEnd: () => ipcRenderer.send('drag-end'),

  // Resizing (scroll wheel over the pet). direction > 0 grows, < 0 shrinks.
  resizeStep: (direction) => ipcRenderer.send('resize-step', direction),

  // Open a link from the bubble (e.g. jump back to the editor to confirm).
  jumpTask: (key, jumpId) => ipcRenderer.invoke('task:jump', key, jumpId),

  // Open the Settings window.
  openSettings: () => ipcRenderer.send('open-settings'),

  // Right-click play menu (tricks, focus, settings), shown natively by main.
  openMenu: () => ipcRenderer.send('pet-menu'),

  // Tell main whether the pet is asleep / busy / waiting, so it only wanders
  // when idle.
  reportState: (st) => ipcRenderer.send('pet-state', st),

  acknowledge: (key) => ipcRenderer.send('confirm:ack', key),
  affection: () => ipcRenderer.send('pet:affection'),

  // Events from main
  onClick: (cb) => ipcRenderer.on('pet-click', () => cb()),
  onGrab: (cb) => ipcRenderer.on('pet-grabbed', () => cb()),
  onDrop: (cb) => ipcRenderer.on('pet-dropped', () => cb()),
  onAiState: (cb) => ipcRenderer.on('ai-state', (_e, state) => cb(state)),
  onSettings: (cb) => ipcRenderer.on('settings', (_e, settings) => cb(settings)),
  onFocus: (cb) => ipcRenderer.on('focus', (_e, f) => cb(f)),
  onNotice: (cb) => ipcRenderer.on('notice', (_e, text) => cb(text)),
  onTrick: (cb) => ipcRenderer.on('pet-trick', (_e, name) => cb(name)),
  onDailyStats: (cb) => ipcRenderer.on('daily-stats', (_e, stats) => cb(stats)),
  onWeeklyStats: (cb) => ipcRenderer.on('weekly-stats', (_e, stats) => cb(stats)),
  onSprite: (cb) => ipcRenderer.on('sprite', (_e, sprite) => cb(sprite)),
  onWalk: (cb) => ipcRenderer.on('walk', (_e, walk) => cb(walk)),
  onConfirmAck: (cb) => ipcRenderer.on('confirm-ack', (_e, key) => cb(key))
});
