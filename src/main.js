'use strict';

const {
  app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, shell, globalShortcut,
  Notification, dialog, powerMonitor, clipboard
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { createTaskManager } = require('./task-manager');
const { startControlServer } = require('./server');
const { bloomUnlocks, earned, tend } = require('./garden');
const { createStore } = require('./store');
const { createSessions, eventOf, keyOf, leaseOf } = require('./sessions');
const { installCompanion } = require('./companion');
const { decodeSprite } = require('./sprite-image');
const { geometry, removeManagedSprite } = require('./sprite-config');
const { parseClock, isQuietNow } = require('./quiet');
const { mergePetHooks, petHooksInstalled } = require('./claude-hooks');

const PET_PORT = Number(process.env.PET_PORT) || 7337;

// How big a context window counts as "full" for the pet's usage ring. The env
// var wins; otherwise it's whatever the Settings window last saved.
function ctxMax() {
  const fromEnv = Number(process.env.PET_CTX_MAX);
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv;
  const saved = Number(store && store.get('ctxMax'));
  return Number.isFinite(saved) && saved > 0 ? saved : 200000;
}

// Body color presets the settings window offers (key -> [stop1, stop2]).
const PALETTE = {
  natural: ['#e9bd86', '#ac754b'],
  peach: ['#ffc49e', '#ec956d'],
  cream: ['#fff0ce', '#e4cca0'],
  cocoa: ['#b58b72', '#785643'],
  green: ['#7ee8a0', '#45c97a'],
  blue: ['#8fd2ff', '#4aa8f0'],
  pink: ['#ffc2d6', '#ff7eb6'],
  purple: ['#c3b5ff', '#8f6fff'],
  yellow: ['#ffe27a', '#ffc24a'],
  gray: ['#cfd6e0', '#9aa7b8']
};

const SKINS = ['slime', 'kitten', 'puppy'];

// Cosmetics and the lifetime-task count needed to unlock each. 'none' is free.
const COSMETIC_UNLOCKS = { none: 0, bowtie: 0, flower: 0, glasses: 10, cap: 20, headphones: 30, scarf: 50, crown: 120 };

let win = null;
let tray = null;
let store = null;
let settingsWin = null;
let statsWin = null;
// Where the control server actually bound, and why it didn't if it couldn't.
let serverPort = 0;
let serverError = '';

const WIN_W = 240;
const WIN_H = 320;

// How big the pet can get. 1 = default size.
const MIN_SCALE = 0.6;
const MAX_SCALE = 2.5;
const SCALE_STEP = 0.1;

function fitScale(scale, display = screen.getPrimaryDisplay()) {
  const a = display.workArea || display.workAreaSize;
  return Math.min(clampScale(scale), a.width / WIN_W, a.height / WIN_H);
}

function clampScale(s) {
  if (!Number.isFinite(s)) return 1;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
}

// ---------------------------------------------------------------------------
// Auth token. The control server speaks over an open CORS policy, so without a
// token any web page you have loaded could puppet the pet — and, worse, plant a
// bubble link. Generating one on first run makes auth the default with no setup
// on the user's part: the bundled hook reads the same config file we write here.
// ---------------------------------------------------------------------------
function ensureToken() {
  if (store.get('token')) return;
  store.set('token', crypto.randomBytes(24).toString('hex'));
  store.flushNow(); // the hook may read the file before our debounce fires
}

// ---------------------------------------------------------------------------
// Do-not-disturb. While a quiet window is active the pet keeps working (moods,
// stats, the ring) but stops demanding attention: no chimes, no OS
// notifications, no escalating nudges. The window maths lives in ./quiet so it
// can be tested without Electron.
// ---------------------------------------------------------------------------
function lowPowerActive() {
  return !!store.get('lowPower') || (!!store.get('lowPowerOnBattery') && !!powerMonitor.isOnBatteryPower?.());
}

function inQuietHours(now = new Date()) {
  return store.get('presentation') || store.get('quietFocus') || now.getTime() < store.get('snoozeUntil') || isQuietNow(store.get('quiet'), now);
}

// ---- Drag state (handled in main so coordinates stay in global screen space) ----
let dragTimer = null;
let dragOffset = { x: 0, y: 0 };
let dragStart = { x: 0, y: 0 };
let movedDistance = 0;
let isDragging = false;
// Pointer velocity (px/ms) sampled during a drag, so releasing can fling the pet.
let dragVel = { x: 0, y: 0 };
let lastSample = { x: 0, y: 0, t: 0 };

// ---- Self-motion (wander + thrown physics) share one animation loop ----
let moveAnim = null;
function cancelMoveAnim() {
  if (moveAnim) {
    clearInterval(moveAnim);
    moveAnim = null;
  }
}

// What the renderer last reported about the pet: asleep, busy, or waiting on
// a confirm. Wandering checks it so a sleeping or busy pet stays put.
let petState = { mood: 'idle', busy: false, confirm: false, reducedMotion: false };

// Smoothly tween the window to (tx, ty) over `dur` ms (used by wander).
function animateWindowTo(tx, ty, dur, done) {
  if (!win) return;
  cancelMoveAnim();
  const [sx, sy] = win.getPosition();
  const start = Date.now();
  moveAnim = setInterval(() => {
    if (!win || win.isDestroyed()) return cancelMoveAnim();
    const t = Math.min(1, (Date.now() - start) / dur);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // easeInOutQuad
    win.setPosition(Math.round(sx + (tx - sx) * e), Math.round(sy + (ty - sy) * e));
    if (t >= 1) {
      cancelMoveAnim();
      if (done) done();
    }
  }, 16);
}

// Fling the pet with the release velocity: it slides with friction and bounces
// off the screen edges, then settles (perching if it lands near the top).
function flingPet(vx, vy) {
  if (!win) return;
  const [w, h] = win.getSize();
  let [x, y] = win.getPosition();
  const area = screen.getDisplayMatching({ x, y, width: w, height: h }).workArea;
  let fx = vx * 16; // px per ~16ms frame
  let fy = vy * 16;
  // Ignore a barely-moving release (treated as a plain drop).
  if (Math.hypot(fx, fy) < 3) return settleOrPerch();

  const FRICTION = 0.93;
  const BOUNCE = 0.6;
  cancelMoveAnim();
  moveAnim = setInterval(() => {
    if (!win || win.isDestroyed()) return cancelMoveAnim();
    x += fx;
    y += fy;
    if (x < area.x) { x = area.x; fx = -fx * BOUNCE; }
    else if (x > area.x + Math.max(0, area.width - w)) { x = area.x + area.width - w; fx = -fx * BOUNCE; }
    if (y < area.y) { y = area.y; fy = -fy * BOUNCE; }
    else if (y > area.y + Math.max(0, area.height - h)) { y = area.y + area.height - h; fy = -fy * BOUNCE; }
    fx *= FRICTION;
    fy *= FRICTION;
    win.setPosition(Math.round(x), Math.round(y));
    if (Math.abs(fx) < 0.4 && Math.abs(fy) < 0.4) {
      cancelMoveAnim();
      settleOrPerch();
    }
  }, 16);
}

// After motion stops, snap to the top edge of the screen if the pet ended up
// near it ("perching"); otherwise just remember where it landed.
function settleOrPerch() {
  if (!win) return;
  const [x, y] = win.getPosition();
  const [w, h] = win.getSize();
  const area = screen.getDisplayMatching({ x, y, width: w, height: h }).workArea;
  if (store.get('physics') !== false && y - area.y < 44) {
    animateWindowTo(x, area.y, 200, savePosition);
  } else {
    savePosition();
  }
}

// Wander: every so often the idle pet strolls a few px on its own.
let wanderTimer = null;
function scheduleWander() {
  clearTimeout(wanderTimer);
  wanderTimer = setTimeout(() => {
    maybeWander();
    scheduleWander();
  }, 14000 + Math.random() * 20000);
}
function maybeWander() {
  if (lowPowerActive() || store.get('wander') === false || store.get('perch') || inQuietHours()) return;
  if (!win || win.isDestroyed() || !win.isVisible() || isDragging || moveAnim || focusState || quick?.isOpen()) return;
  // Only an idle, awake pet with nothing pending goes for a stroll.
  if (petState.mood !== 'idle' || petState.busy || petState.confirm || petState.reducedMotion) return;
  const [x, y] = win.getPosition();
  const [w, h] = win.getSize();
  const dx = (Math.random() < 0.5 ? -1 : 1) * (30 + Math.random() * 70);
  const dy = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 14);
  const target = clampToScreen(Math.round(x + dx), Math.round(y + dy), w, h);
  if (target.x === x && target.y === y) return;
  // Walk at a steady pace rather than gliding: the renderer plays a walk
  // cycle facing the direction of travel for exactly as long as the move.
  const dist = Math.hypot(target.x - x, target.y - y);
  const ms = Math.round(Math.min(2600, Math.max(900, dist * 20)));
  win.webContents.send('walk', { dir: target.x < x ? 'left' : 'right', ms });
  animateWindowTo(target.x, target.y, ms, savePosition);
}

ipcMain.on('pet-state', (_e, st) => {
  if (!st || typeof st !== 'object') return;
  petState = {
    mood: typeof st.mood === 'string' ? st.mood : petState.mood,
    busy: !!st.busy,
    confirm: !!st.confirm,
    reducedMotion: !!st.reducedMotion
  };
});

function chineseUI() {
  const language = app.getPreferredSystemLanguages?.()?.[0] || app.getLocale?.() || 'en';
  return /^zh(?:[-_]|$)/i.test(language);
}

// Ask the OS once per window load and pass the same choice to Chromium.
// The browser's preferred language can differ from the native menu language.
function ui(en, zh) {
  return chineseUI() ? zh : en;
}

function defaultPosition() {
  const d = screen.getPrimaryDisplay();
  const a = d.workArea || { x: 0, y: 0, ...d.workAreaSize };
  return { x: a.x + Math.round(a.width * 0.65), y: a.y + Math.round(a.height * 0.4) };
}

// Keep the window on a visible display (handles unplugged monitors / changed resolutions).
function clampToScreen(x, y, w = WIN_W, h = WIN_H) {
  const area = screen.getDisplayMatching({ x, y, width: w, height: h }).workArea;
  return {
    x: Math.min(Math.max(x, area.x), area.x + Math.max(0, area.width - w)),
    y: Math.min(Math.max(y, area.y), area.y + Math.max(0, area.height - h))
  };
}

// Unplugging a monitor (or changing its resolution) can strand the pet on
// coordinates that no longer belong to any display — invisible, and only
// recoverable via the tray's "Reset position". Re-clamp it onto a real screen
// whenever the display layout changes.
function rescueOffscreenWindow() {
  if (!win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  const [w, h] = win.getSize();
  const area = screen.getDisplayMatching({x,y,width:w,height:h}).workArea;
  if(w>area.width || h>area.height) { cancelMoveAnim(); applyScale(store.get('scale')); return; }
  const next = clampToScreen(x, y, w, h);
  if (next.x === x && next.y === y) return;
  cancelMoveAnim(); // a fling/stroll aimed at the old geometry is now meaningless
  win.setPosition(next.x, next.y);
  savePosition();
}

function watchDisplays() {
  screen.on('display-removed', rescueOffscreenWindow);
  screen.on('display-added', rescueOffscreenWindow);
  screen.on('display-metrics-changed', rescueOffscreenWindow);
}

function createWindow() {
  const savedDisplay = Number.isFinite(store.get('x')) && Number.isFinite(store.get('y'))
    ? screen.getDisplayMatching({x:store.get('x'),y:store.get('y'),width:WIN_W,height:WIN_H}) : screen.getPrimaryDisplay();
  const scale = fitScale(store.get('scale'), savedDisplay);
  store.set('scale', scale);
  const w = Math.round(WIN_W * scale);
  const h = Math.round(WIN_H * scale);

  let { x, y } = store.get('x') != null
    ? { x: store.get('x'), y: store.get('y') }
    : defaultPosition();
  ({ x, y } = clampToScreen(x, y, w, h));

  win = new BrowserWindow({
    width: w,
    height: h,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false, // we move it ourselves
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    fullscreenable: false,
    show: !store.get('hidden') && !store.get('presentation'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Drop our reference once the window is gone so the many `if (win)` guards
  // (and the async control-server callback) don't poke a destroyed object.
  win.on('closed', () => {
    quick?.close();
    win = null;
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Click-through everywhere except over the pet. The renderer toggles this
  // by telling us when the cursor is over an interactive element.
  win.setIgnoreMouseEvents(true, { forward: true });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { lang: ui('en', 'zh-CN') } });

  // Push current settings to the renderer once it's ready.
  win.webContents.on('did-finish-load', () => {
    // Zoom the whole UI to match the window size so the pet scales cleanly
    // (hit-testing stays correct because this is a real layout zoom).
    win.webContents.setZoomFactor(scale);
    pushSettings();
    pushSprite();
    pushDailyStats();
    pushWeeklyStats();
    if (!store.get('hidden')) {
      setTimeout(() => win && win.webContents.send('pet-trick', 'wave'), 700);
      sendMorningGreeting();
    }
  });
}

// A cosmetic is unlocked by tasks or by caring for the pet on separate days.
function unlockedCosmetics() {
  const tasks = store.get('lifetimeTasks') || 0;
  const blooms = store.get('garden').blooms;
  return Object.keys(COSMETIC_UNLOCKS).filter(c => earned(c, tasks, COSMETIC_UNLOCKS[c], blooms));
}

function recordCare(kind) {
  const previous = store.get('garden');
  const next = tend(previous, kind);
  if (previous.day === next.day && previous.care.length === next.care.length) return;
  store.set('garden', next);
  if (next.blooms !== previous.blooms) {
    pushSettingsWindow();
    if (!inQuietHours()) notice(ui('A flower opened in your pocket garden!', '小花园开花啦！'));
  }
  if (statsWin && !statsWin.isDestroyed()) statsWin.webContents.send('garden-change');
}

// The pet's appearance (name, color, skin, cosmetic, time-of-day) from the store.
function appearance() {
  const color = store.get('color');
  const skin = store.get('skin');
  // Only honour an equipped cosmetic the user has actually unlocked.
  let cosmetic = store.get('cosmetic') || 'none';
  if (!unlockedCosmetics().includes(cosmetic)) cosmetic = 'none';
  return {
    name: store.get('name') || '',
    color: PALETTE[color] ? color : 'green',
    colorStops: PALETTE[color] || PALETTE.green,
    skin: SKINS.includes(skin) ? skin : 'slime',
    cosmetic,
    timeOfDay: store.get('timeOfDay') !== false
  };
}

// The sprite-sheet config from the store, or null. The image itself lives in
// its own file next to the config (sp.file); a hand-written config may instead
// give a url under src/renderer/. The renderer clamps the geometry.
function spriteConfig() {
  const sp = store.get('sprite');
  if (!sp || typeof sp !== 'object') return null;
  const hasFile = typeof sp.file === 'string' && sp.file;
  const hasUrl = typeof sp.url === 'string' && sp.url;
  return hasFile || hasUrl ? sp : null;
}

// Send the full settings bundle (mute, context-window size, appearance) to the
// pet renderer. Called on load and whenever any of them change.
function pushSettings() {
  quick?.refresh();
  writeConnection();
  pushSettingsWindow();
  if (!win || win.isDestroyed()) return;
  win.webContents.send('settings', {
    muted: store.get('muted'),
    compactAi: !!store.get('compactAi'),
    // Quiet hours read as "muted" to the renderer's sound + nudge logic, but
    // are surfaced separately so the pet can also skip the escalating bounce.
    quiet: inQuietHours(),
    lowPower: lowPowerActive(),
    ctxMax: ctxMax(),
    appearance: appearance()
  });
}

// Keep an open Settings window in step with changes made elsewhere (tray
// toggles, unlocks), so what it shows is what's actually stored.
function pushSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send('settings:changed', settingsPayload());
  }
}

// The sprite with its image, for the pet window only. Sent on its own channel
// and only when it changes: the image can be megabytes, and the settings
// bundle goes out on every toggle.
let spriteUrlCache = { key: '', url: '' };
function spriteImageUrl(sp) {
  if (sp.url) return sp.url;
  const file = path.join(app.getPath('userData'), path.basename(sp.file));
  try {
    const key = `${file}:${fs.statSync(file).mtimeMs}`;
    if (spriteUrlCache.key !== key) {
      const mime = SPRITE_MIME[path.extname(file).toLowerCase()] || 'image/png';
      spriteUrlCache = { key, url: `data:${mime};base64,${fs.readFileSync(file).toString('base64')}` };
    }
    return spriteUrlCache.url;
  } catch (err) {
    console.error('[pet] sprite image unreadable:', err.message);
    return '';
  }
}

function pushSprite() {
  if (!win || win.isDestroyed()) return;
  const sp = spriteConfig();
  const url = sp ? spriteImageUrl(sp) : '';
  win.webContents.send('sprite', url ? { ...sp, url } : null);
}

// Push today's aggregate task/error/confirm counts to the renderer so it can
// show a compact "N tasks today" line below the pet.
function pushDailyStats() {
  if (!win || win.isDestroyed()) return;
  const s = getStats();
  let tasks = 0, confirms = 0, errors = 0;
  for (const a of Object.values(s.perAi || {})) {
    tasks += a.tasks || 0;
    confirms += a.confirms || 0;
    errors += a.errors || 0;
  }
  win.webContents.send('daily-stats', { tasks, confirms, errors });
}

// Show a greeting bubble once per calendar day, the first time you're
// actually around for it (launch, or your first activity after midnight — not
// at the stroke of midnight to an empty room). If yesterday had tasks, the pet
// mentions them. Returns true when it greeted.
function sendMorningGreeting() {
  const today = todayStr();
  if (store.get('lastGreetDate') === today) return false;
  store.set('lastGreetDate', today);

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yStr = yesterday.toLocaleDateString('en-CA');
  const yDay = (store.get('weekHistory') || []).find((d) => d.date === yStr);
  const total = yDay ? yDay.tasks || 0 : 0;

  const h = new Date().getHours();
  let msg;
  if (!store.get('gardenHintSeen')) {
    store.set('gardenHintSeen', true);
    msg = ui('Right-click → Companion center to grow a flower!', '右键打开小花园，和我种朵花吧！');
  } else if (h < 5) msg = ui('still up? 🌙 a new day already', '还没睡吗？🌙 已经是新的一天啦');
  else if (total > 0) msg = ui(`good morning! ${total} task${total > 1 ? 's' : ''} done yesterday 🌟`, `早上好！昨天完成了 ${total} 项任务 🌟`);
  else if (h < 12) msg = ui('good morning! 🌅', '早上好！🌅');
  else if (h < 17) msg = ui('good afternoon! ☀️', '下午好！☀️');
  else msg = ui('good evening! 🌙', '晚上好！🌙');

  // Fire after the wave-hello trick (700ms) has finished playing (~1.7s).
  setTimeout(() => notice(msg), 2500);
  return true;
}

// ---------------------------------------------------------------------------
// "While you were away". The pet notes when you leave (hiding it, or the
// machine going idle) and when you come back sums up what happened, so a
// finished task or a waiting prompt isn't lost.
// ---------------------------------------------------------------------------
const AWAY_IDLE_SECS = 5 * 60;
let awaySince = 0;

function markAway(at = Date.now()) {
  if (!awaySince) awaySince = at;
}

function awaySummary(since) {
  const n = { done: 0, confirm: 0, error: 0 };
  for (const e of store.get('events') || []) {
    if (e.at >= since && e.kind in n) n[e.kind]++;
  }
  const waiting = [...openConfirms.values()].filter((c) => !c.acked).length;
  const parts = [];
  if (chineseUI()) {
    if (n.done) parts.push(`完成 ${n.done} 项`);
    if (n.error) parts.push(`${n.error} 项出错`);
    if (waiting) parts.push(`${waiting} 项待确认`);
    return parts.length ? `你离开期间，${parts.join('，')} 📋` : '';
  }
  if (n.done) parts.push(`${n.done} done`);
  if (n.error) parts.push(`${n.error} error${n.error > 1 ? 's' : ''}`);
  if (waiting) parts.push(`${waiting} waiting on you`);
  return parts.length ? `while you were away: ${parts.join(', ')} 📋` : '';
}

function welcomeBack() {
  const since = awaySince;
  awaySince = 0;
  const greeted = sendMorningGreeting();
  if (!since) return;
  const msg = awaySummary(since);
  if (msg) setTimeout(() => notice(msg), greeted ? 6500 : 2500);
}

// Polled from the minute timer: notice the user leaving and returning by the
// system idle time, which covers walking away without hiding the pet.
function pollPresence() {
  if (!powerMonitor || typeof powerMonitor.getSystemIdleTime !== 'function') return;
  const idle = powerMonitor.getSystemIdleTime();
  if (idle >= AWAY_IDLE_SECS) {
    markAway(Date.now() - idle * 1000);
    return;
  }
  if (idle > 30 || !win || win.isDestroyed() || !win.isVisible()) return;
  if (awaySince || store.get('lastGreetDate') !== todayStr()) welcomeBack();
}

// ---------------------------------------------------------------------------
// Daily activity stats (shown in the tray's "Today" submenu)
// ---------------------------------------------------------------------------
function todayStr() {
  return new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
}

// Return today's stats, rolling over (resetting) at the start of a new day.
function getStats() {
  const s = store.get('stats');
  if (s && s.date === todayStr() && s.perAi) return s;
  return { date: todayStr(), perAi: {} };
}

// ---------------------------------------------------------------------------
// Weekly usage — rolling 7-day history of completed tasks + active time.
// Stored as an array of {date, tasks, activeMs} in the 'weekHistory' key.
// ---------------------------------------------------------------------------
function getWeekHistory() {
  const history = store.get('weekHistory') || [];
  // Today plus the six days before it — the same window the chart draws, so the
  // "this week" total and the bars always agree.
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 6);
  const cutoffStr = cutoff.toLocaleDateString('en-CA');
  return history.filter((d) => d.date >= cutoffStr);
}

function refreshWeekHistory() {
  const today = todayStr();
  const s = getStats();
  let tasks = 0, activeMs = 0;
  for (const a of Object.values(s.perAi || {})) {
    tasks += a.tasks || 0;
    activeMs += a.activeMs || 0;
  }
  const history = getWeekHistory();
  const idx = history.findIndex((d) => d.date === today);
  if (idx >= 0) {
    history[idx] = { date: today, tasks, activeMs };
  } else {
    history.push({ date: today, tasks, activeMs });
  }
  store.set('weekHistory', history);
}

function weeklyTotals() {
  return getWeekHistory().reduce(
    (acc, d) => ({ tasks: acc.tasks + (d.tasks || 0), activeMs: acc.activeMs + (d.activeMs || 0) }),
    { tasks: 0, activeMs: 0 }
  );
}

function pushWeeklyStats() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('weekly-stats', weeklyTotals());
}

function writeConnection() {
  if (!store || !serverPort) return;
  const file = path.join(app.getPath('userData'), 'pet-connection.json');
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify({pid:process.pid,port:serverPort,token:effectiveToken(),stressTokens:store.get('stressTokens')}), {mode:0o600});
    fs.renameSync(file + '.tmp',file);
  } catch (err) { console.error('[pet] connection discovery:',err.message); }
}
function effectiveToken() { return process.env.PET_TOKEN || store.get('token') || ''; }
function shellQuote(value) {
  if (process.platform === 'win32') return '"' + value.replace(/"/g, '""') + '"';
  return "'" + value.replace(/'/g, "'\"'\"'") + "'";
}
const diagnostics = { lastEvent: null };
function statsEntry(stats, source) {
  if (!Object.hasOwn(stats.perAi, source)) Object.defineProperty(stats.perAi, source, {
    value: { tasks: 0, confirms: 0, errors: 0, activeMs: 0 }, enumerable: true, writable: true, configurable: true
  });
  return stats.perAi[source];
}
const sessions = createSessions((source, start, end) => {
  if (!store || !source) return;
  if (focusState?.phase === 'work') focusState.activeMs += Math.max(0, Math.min(end, focusState.endsAt) - Math.max(start, focusState.startedAt));
  while (start < end) {
    const date = new Date(start), key = date.toLocaleDateString('en-CA');
    const next = new Date(start); next.setHours(24, 0, 0, 0);
    const until = Math.min(end, next.getTime()), ms = until - start;
    if (key === todayStr()) {
      const stats = getStats(); statsEntry(stats, source).activeMs += ms; store.set('stats', stats);
      refreshWeekHistory();
    } else {
      const history = getWeekHistory();
      let day = history.find(d => d.date === key);
      if (!day) { day = {date:key,tasks:0,activeMs:0}; history.push(day); }
      day.activeMs += ms; store.set('weekHistory', history);
    }
    start = until;
  }
});
function acknowledgeConfirm(key, snoozeMs = 0) {
  const c = openConfirms.get(key);
  if (!c) return;
  c.acked = !snoozeMs; c.snoozedUntil = snoozeMs ? Date.now() + snoozeMs : 0;
  if (win && !win.isDestroyed()) win.webContents.send('confirm-ack', key);
  pushActivity();
}
ipcMain.on('confirm:ack', (_e, key) => {
  if (typeof key === 'string') acknowledgeConfirm(key);
});
function wakeSnoozedConfirms(forceKey = null) {
  let woke = false;
  for (const [key, c] of openConfirms) {
    if (!c.snoozedUntil || (key !== forceKey && c.snoozedUntil > Date.now())) continue;
    c.snoozedUntil = 0;
    woke = true;
    if (win && !win.isDestroyed()) win.webContents.send('ai-state', {
      ...c, key, mood:'thinking', event:'confirm', attention:true, ttl:60000
    });
  }
  if (woke) quick?.refresh();
}

// ---------------------------------------------------------------------------
// Event classification. Each incoming state is classified once, up front, so
// the stats tally, the event log and the OS notification all agree on whether
// it is new, with no ordering dependency between them.
// ---------------------------------------------------------------------------
// Confirms not yet answered, keyed by source + session. Claude Code announces
// one prompt several times (PermissionRequest, then a permission_prompt
// Notification, then reminders); while one is open, further confirms from the
// same session are that prompt again, not new ones.
let tasks, quick;
const browserBridge = require('./browser-bridge').createBrowserBridge({ changed: () => {
  if (tasks) pushActivity();
} });
const openConfirms = new Map(); // key -> { at, source, session, text, link }

function sourceKey(state) {
  return keyOf(state);
}

function classify(state) {
  const src = (state.source || '').toLowerCase().trim();
  const key = sourceKey(state);
  const event = eventOf(state);
  const kind = event === 'confirm' ? 'confirm' : event === 'done' ? 'done' : event === 'error' ? 'error' : '';
  const text = localizedEvent(kind, state.text);
  let repeat = false;
  if (kind === 'confirm') {
    const now = Date.now();
    const open = openConfirms.get(key);
    repeat = !!open && open.jumpId === state.jumpId;
    openConfirms.set(key, {
      at: repeat ? open.at : now,
      source: src,
      session: state.session || '',
      text,
      project: state.project || '', jumpId: state.jumpId,
      link: state.link || '', linkText: state.linkText || '',
      acked: repeat ? !!open.acked : false,
      snoozedUntil: repeat ? open.snoozedUntil || 0 : 0
    });
  } else {
    // Any other event from that session means its prompt was answered.
    if (!src && state.mood === 'idle') openConfirms.clear(); // blanket clear
    else if (state.mood === 'idle' && !state.session) {
      for (const [k, c] of openConfirms) if (c.source === src) openConfirms.delete(k);
    } else openConfirms.delete(key);
  }
  return { src, key, kind, text, repeat };
}

// Fold one incoming AI state into the running daily tally.
function recordStat(state, info) {
  const { src, kind, text, repeat } = info;
  if (!src) return; // unattributed (e.g. a blanket idle clear) — nothing to log
  const s = getStats();
  const a = statsEntry(s, src);
  // Claude Code re-announces a pending prompt, so the same confirm can arrive
  // many times over (classify() marks those as repeats). Counting each one
  // would inflate the confirm tally and flood the event log.
  const counted =
    !repeat && !!kind;
  if (kind === 'confirm' && !repeat) a.confirms++;
  if (kind === 'error' && !repeat) a.errors++;
  if (kind === 'done' && !repeat) {
    if (focusState?.phase === 'work' && Date.now() <= focusState.endsAt) focusState.tasks++;
    a.tasks++; // a completed turn/task
    bumpLifetime();
  }

  store.set('stats', s);
  if (kind && !repeat) logEvent(src, kind, text);

  // Push updated counts to the renderer only when a visible number changed.
  if (counted) {
    refreshWeekHistory();
    pushDailyStats();
    pushWeeklyStats();
    pushActivity();
  }

  // Feed the missed-event log for the states worth catching up on later.
  scheduleTrayRefresh();
}

// ---------------------------------------------------------------------------
// Missed-event log — a small ring buffer of the last notable states, so you can
// glance at the tray and see what happened while you were away.
// ---------------------------------------------------------------------------
// Kept longer than the tray shows, so "while you were away" can summarise.
const MAX_EVENTS = 50;
const RECENT_IN_TRAY = 8;

const DEFAULT_EVENT_TEXT = {
  confirm: ['needs you to confirm', '需要你确认'],
  error: ['hit an error', '遇到了错误'],
  done: ['finished a task', '完成了一项任务']
};

function localizedEvent(kind, text) {
  const pair = DEFAULT_EVENT_TEXT[kind];
  return Array.isArray(pair) && (!text || pair.includes(text)) ? ui(...pair) : (text || '');
}

function logEvent(source, kind, text) {
  const events = (store.get('events') || []).slice(-(MAX_EVENTS - 1));
  events.push({ at: Date.now(), source, kind, text: String(text).slice(0, 120) });
  store.set('events', events);
}

const EVENT_ICON = { confirm: '👀', error: '⚠️', done: '✅' };
function timeAgo(ms) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return ui(`${s}s ago`, `${s} 秒前`);
  const m = Math.floor(s / 60);
  if (m < 60) return ui(`${m}m ago`, `${m} 分钟前`);
  const h = Math.floor(m / 60);
  if (h < 24) return ui(`${h}h ago`, `${h} 小时前`);
  return ui(`${Math.floor(h / 24)}d ago`, `${Math.floor(h / 24)} 天前`);
}

function recentSubmenu() {
  const events = store.get('events') || [];
  if (!events.length) return [{ label: ui('Nothing yet', '暂无记录'), enabled: false }];
  const items = events
    .slice(-RECENT_IN_TRAY)
    .reverse()
    .map((e) => {
      const who = sourceLabel(e.source);
      const icon = EVENT_ICON[e.kind] || '•';
      return { label: `${icon} ${who}: ${localizedEvent(e.kind, e.text)}  (${timeAgo(e.at)})`, enabled: false };
    });
  items.push({ type: 'separator' });
  items.push({
    label: ui('Clear log', '清空记录'),
    click: () => {
      store.set('events', []);
      pushActivity();
      buildTrayMenu();
    }
  });
  return items;
}

// Count a completed task toward the lifetime total and surface any newly
// unlocked cosmetic with a little celebratory bubble.
function bumpLifetime() {
  const before = store.get('lifetimeTasks') || 0;
  const after = before + 1;
  store.set('lifetimeTasks', after);
  for (const [name, need] of Object.entries(COSMETIC_UNLOCKS)) {
    if (after >= need && !earned(name, before, need, store.get('garden').blooms)) {
      const item = { glasses: '眼镜', cap: '帽子', headphones: '耳机', scarf: '围巾', crown: '王冠' }[name];
      notice(ui(`unlocked the ${name}! 🎁 (tray ▸ Settings to wear it)`, `解锁了${item}！🎁 去「设置」里戴上吧`));
    }
  }
  pushSettingsWindow();
}

// A transient celebratory bubble that doesn't disturb the active-AI mood state.
// Fires from the async HTTP path (bumpLifetime), so guard against teardown.
function notice(text) {
  if (win && !win.isDestroyed()) win.webContents.send('notice', text);
}

// ---------------------------------------------------------------------------
// Native notification fallback. Hiding the pet (hotkey or tray) would otherwise
// make the one moment that matters — a permission prompt — invisible: the
// renderer still chimes, but there is nothing on screen to look at. When the pet
// is hidden we hand the important states to the OS instead, and clicking the
// notification brings the pet back (or jumps to the editor when we have a link).
// ---------------------------------------------------------------------------
function notifyWhenHidden(state, info) {
  if (win && !win.isDestroyed() && win.isVisible()) return; // the pet itself is the notice
  if (store.get('notifyWhenHidden') === false || store.get('compactAi')) return;
  if (inQuietHours()) return;
  if (!Notification.isSupported()) return;

  const important = info.kind === 'confirm' || info.kind === 'error';
  if (!important) return;

  const who = [sourceLabel(info.src || state.source), state.project?.slice(0, 36)].filter(Boolean).join(' · ');
  const text = info.text;
  // A re-announced prompt shouldn't stack up notifications while you're away.
  if (info.repeat) return;

  const name = store.get('name');
  const n = new Notification({
    title: state.attention
      ? ui(`${who} needs you${name ? ` — ${name} is waiting` : ''}`, `${who} 需要确认${name ? `，${name} 正等着你` : ''}`)
      : ui(`${who} hit an error`, `${who} 遇到了错误`),
    body: String(text).slice(0, 200),
    silent: !!store.get('muted')
  });
  n.on('click', () => {
    if (!state.link) return showPet();
    tasks.jump(info.key, state.jumpId).catch(() => openStats('inbox'));
  });
  n.show();
}

function fmtDur(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return ui(`${s}s`, `${s} 秒`);
  const m = Math.floor(s / 60);
  if (m < 60) return ui(`${m}m`, `${m} 分钟`);
  return ui(`${Math.floor(m / 60)}h ${m % 60}m`, `${Math.floor(m / 60)} 小时 ${m % 60} 分钟`);
}

const SOURCE_NAMES = { codex: 'Codex', cursor: 'Cursor', copilot: 'Copilot', aider: 'Aider', claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok', deepseek: 'DeepSeek' };

function sourceLabel(src) {
  if (src === 'setup-check') return ui(src, '连接测试');
  return (Object.hasOwn(SOURCE_NAMES, src) ? SOURCE_NAMES[src] : src) || ui('AI', '助手');
}

function statsSubmenu() {
  const s = store.get('stats');
  if (!s || s.date !== todayStr() || !Object.keys(s.perAi || {}).length) {
    return [{ label: ui('No activity yet today', '今天还没有活动'), enabled: false }];
  }
  const items = Object.entries(s.perAi).map(([src, a]) => {
    const who = sourceLabel(src);
    if (chineseUI()) {
      let label = `${who}：完成 ${a.tasks} 项 · 活跃 ${fmtDur(a.activeMs)}`;
      if (a.confirms) label += ` · 确认 ${a.confirms} 次`;
      if (a.errors) label += ` · 出错 ${a.errors} 次`;
      return { label, enabled: false };
    }
    let label = `${who}: ${a.tasks} done · ${fmtDur(a.activeMs)} active`;
    if (a.confirms) label += ` · ${a.confirms} confirm${a.confirms > 1 ? 's' : ''}`;
    if (a.errors) label += ` · ${a.errors} err`;
    return { label, enabled: false };
  });
  items.push({ type: 'separator' });
  items.push({
    label: ui('Reset today', '清空今日统计'),
    click: () => {
      sessions.tick();
      store.set('stats', { date: todayStr(), perAi: {} });
      refreshWeekHistory(); pushDailyStats(); pushWeeklyStats(); pushActivity();
      buildTrayMenu();
    }
  });
  return items;
}

// Rebuild the tray menu at most once every couple seconds so a burst of AI
// events doesn't thrash it (the menu only matters when actually opened).
let trayRefreshTimer = null;
function scheduleTrayRefresh() {
  if (trayRefreshTimer) return;
  trayRefreshTimer = setTimeout(() => {
    trayRefreshTimer = null;
    if (tray) buildTrayMenu();
  }, 2000);
}

// Resize the pet by changing the window size + matching the page zoom, keeping
// the pet (which sits at the bottom-center) visually anchored in place.
function applyScale(scale, destination) {
  scale = fitScale(scale, destination || (win ? screen.getDisplayMatching(win.getBounds ? win.getBounds() : {x:win.getPosition()[0],y:win.getPosition()[1],width:win.getSize()[0],height:win.getSize()[1]}) : screen.getPrimaryDisplay()));
  store.set('scale', scale);
  if (!win) return;

  const w = Math.round(WIN_W * scale);
  const h = Math.round(WIN_H * scale);
  const [x, y] = win.getPosition();
  const [ow, oh] = win.getSize();

  const next = clampToScreen(
    Math.round(x + (ow - w) / 2),
    Math.round(y + (oh - h)),
    w,
    h
  );

  win.setBounds({ x: next.x, y: next.y, width: w, height: h });
  win.webContents.setZoomFactor(scale);
  savePosition();
}

function stepScale(direction) {
  applyScale(clampScale(store.get('scale')) + direction * SCALE_STEP);
}

function savePosition() {
  if (!win) return;
  const [x, y] = win.getPosition();
  store.set('x', x);
  store.set('y', y);
}

// ---------------------------------------------------------------------------
// IPC: interactivity toggle (click-through)
// ---------------------------------------------------------------------------
ipcMain.on('set-interactive', (_e, interactive) => {
  if (!win) return;
  if (interactive) {
    win.setIgnoreMouseEvents(false);
  } else {
    win.setIgnoreMouseEvents(true, { forward: true });
  }
});

// ---------------------------------------------------------------------------
// IPC: dragging the pet around the screen
// ---------------------------------------------------------------------------
ipcMain.on('drag-start', () => {
  if (!win) return;
  cancelMoveAnim(); // grabbing it mid-fling/stroll stops the motion
  isDragging = true;
  const cursor = screen.getCursorScreenPoint();
  const [wx, wy] = win.getPosition();
  dragOffset = { x: cursor.x - wx, y: cursor.y - wy };
  dragStart = { x: cursor.x, y: cursor.y };
  movedDistance = 0;
  dragVel = { x: 0, y: 0 };
  lastSample = { x: wx, y: wy, t: Date.now() };

  let grabbed = false;
  clearInterval(dragTimer);
  dragTimer = setInterval(() => {
    if (!win || win.isDestroyed()) {
      clearInterval(dragTimer);
      dragTimer = null;
      isDragging = false;
      return;
    }
    const p = screen.getCursorScreenPoint();
    movedDistance = Math.max(
      movedDistance,
      Math.hypot(p.x - dragStart.x, p.y - dragStart.y)
    );
    // Once it's clearly a drag (not a poke), tell the renderer it's being
    // carried so the pet kicks its legs / looks delighted. Fire once.
    if (movedDistance < 6) return; // A tap with a small tremor should never shift the window.
    if (!grabbed) {
      grabbed = true;
      win.webContents.send('pet-grabbed');
    }
    const nx = p.x - dragOffset.x;
    const ny = p.y - dragOffset.y;
    // Smooth the pointer velocity so a flick at release reads cleanly.
    const now = Date.now();
    const dt = now - lastSample.t || 16;
    dragVel.x = 0.7 * dragVel.x + 0.3 * ((nx - lastSample.x) / dt);
    dragVel.y = 0.7 * dragVel.y + 0.3 * ((ny - lastSample.y) / dt);
    lastSample = { x: nx, y: ny, t: now };
    win.setPosition(nx, ny);
  }, 16);
});

// Scroll the wheel over the pet to resize it.
ipcMain.on('resize-step', (_e, direction) => {
  stepScale(direction > 0 ? 1 : -1);
});

// ---------------------------------------------------------------------------
// Opening links from the bubble, a notification, or the confirm hotkey.
// ---------------------------------------------------------------------------
ipcMain.handle('task:jump', async (_e, key, expected) => {
  try { return { ok: true, message: await tasks.jump(key, expected) }; }
  catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.on('drag-end', () => {
  // The renderer sends drag-end on every mouseup (it listens on window), so a
  // right-click release or a mouseup that never started a drag lands here too.
  // Without a matching drag-start there is nothing to finish — and treating it
  // as a click would fire a phantom poke (e.g. while opening Settings).
  if (!isDragging) return;
  clearInterval(dragTimer);
  dragTimer = null;
  isDragging = false;
  if (!win) return;
  // Small movement => treat as a click/pet, not a drag.
  if (movedDistance < 6) {
    // A short drag can finish between two 16 ms samples.
    const last = screen.getCursorScreenPoint();
    if (Math.hypot(last.x - dragStart.x, last.y - dragStart.y) >= 6) {
      win.setPosition(last.x - dragOffset.x, last.y - dragOffset.y);
      win.webContents.send('pet-dropped');
      savePosition();
      return;
    }
    win.webContents.send('pet-click');
    return;
  }
  win.webContents.send('pet-dropped');
  // Throw physics: a flick at release sends the pet sliding + bouncing; a gentle
  // release just settles (and may perch on the top edge). Disabled => plain drop.
  if (store.get('physics') !== false) {
    flingPet(dragVel.x, dragVel.y);
  } else {
    savePosition();
  }
});

// ---------------------------------------------------------------------------
// Tray (gives a way to quit a frameless app + toggles)
// ---------------------------------------------------------------------------
function togglePetVisible() {
  if (!win) return;
  if (win.isVisible()) {
    quick?.close();
    win.hide();
    markAway();
    store.set('hidden', true);
    buildTrayMenu();
  } else {
    showPet();
  }
}

// Bring the pet back (tray, hotkey, notification click, second launch) with a
// little hello and a summary of anything that happened while it was hidden.
function showPet() {
  if (!win || win.isDestroyed() || store.get('presentation')) return;
  const wasHidden = !win.isVisible();
  win.show();
  store.set('hidden', false);
  quick?.refresh();
  if (tray) buildTrayMenu();
  if (wasHidden) {
    win.webContents.send('pet-trick', 'wave');
    welcomeBack();
  }
}

// Ask the pet to perform a trick (tray ▸ Tricks). The renderer animates it.
function doTrick(name) {
  if (win && !inQuietHours()) win.webContents.send('pet-trick', name);
}

const TRICKS = [
  ['💃 Dance', 'dance', '💃 跳舞'],
  ['🤸 Backflip', 'flip', '🤸 后空翻'],
  ['👋 Wave', 'wave', '👋 挥手'],
  ['🌀 Spin', 'spin', '🌀 转圈'],
  ['🥱 Yawn & stretch', 'yawn', '🥱 打哈欠伸懒腰'],
  ['👀 Curious tilt', 'curious', '👀 歪头看看'],
  ['🐾 Shake it off', 'shake', '🐾 抖一抖'],
  ['💕 Blow a kiss', 'kiss', '💕 飞吻'],
  ['👃 Sniff around', 'sniff', '👃 闻一闻'],
  ['🐾 Give a paw', 'paw', '🐾 握爪'],
  ['✨ Groom', 'groom', '✨ 梳毛']
];

function trickMenuItems() {
  return TRICKS.map(([en, name, zh]) => ({ label: ui(en, zh), click: () => doTrick(name) }));
}

// Right-clicking the pet opens this play menu, so the tricks are one click
// away instead of buried in the tray.
function showPetMenu() {
  if (!win || win.isDestroyed()) return;
  Menu.buildFromTemplate([
    { label: ui('AI tasks…', '助手任务…'), click: () => openStats('inbox') },
    { label: ui('Companion center…', '小花园 · 伙伴中心…'), click: () => openStats() },
    { type: 'separator' },
    ...trickMenuItems(),
    { type: 'separator' },
    { label: focusLabel(), click: toggleFocus },
    { label: ui('Activity…', '活动记录…'), click: () => openStats('activity') },
    { label: ui('Settings…', '设置…'), click: openSettings },
    { type: 'separator' },
    { label: ui('Hide pet', '隐藏桌宠'), click: togglePetVisible }
  ]).popup({ window: win });
}

ipcMain.on('pet-menu', () => showPetMenu());

function toggleMuted() {
  const muted = !store.get('muted');
  store.set('muted', muted);
  pushSettings();
  buildTrayMenu();
}

// ---------------------------------------------------------------------------
// Focus mode (Pomodoro): main runs the work/break timer; the pet perks up for
// work blocks and naps on breaks (handled in the renderer's onFocus).
// ---------------------------------------------------------------------------
let focusTimer = null;
let focusState = null; // { phase: 'work' | 'break', endsAt }

function focusDurations() {
  const f = store.get('focus') || {};
  return {
    work: Math.max(1, Math.min(180, Number(f.work) || 25)),
    break: Math.max(1, Math.min(60, Number(f.break) || 5))
  };
}

function finishFocusRecap(completed) {
  if (focusState?.phase !== 'work') return;
  sessions.tick();
  if (completed) recordCare('focus');
  const recap = {startedAt:focusState.startedAt,endedAt:Math.min(Date.now(),focusState.endsAt),tasks:focusState.tasks,activeMs:focusState.activeMs,pending:openConfirms.size,completed};
  store.set('focusRecaps', [...(store.get('focusRecaps') || []), recap].slice(-10));
  pushActivity();
  return recap;
}
function startFocusPhase(phase) {
  const recap = finishFocusRecap(true);
  if (focusState) { store.set('quietFocus', false); pushSettings(); }
  const minutes = focusDurations()[phase];
  focusState = { phase, startedAt: Date.now(), endsAt: Date.now() + minutes * 60000, tasks: 0, activeMs: 0 };
  if (win) win.webContents.send('focus', { phase, minutes, recap });
  clearTimeout(focusTimer);
  focusTimer = setTimeout(() => {
    startFocusPhase(phase === 'work' ? 'break' : 'work');
  }, minutes * 60000);
  buildTrayMenu();
}

function stopFocus() {
  const recap = finishFocusRecap(false);
  clearTimeout(focusTimer);
  focusTimer = null;
  focusState = null;
  store.set('quietFocus', false);
  pushSettings();
  if (win) win.webContents.send('focus', { phase: null, recap });
  buildTrayMenu();
}

function toggleFocus() {
  if (focusState) stopFocus();
  else startFocusPhase('work');
}

function focusLabel() {
  if (!focusState) return ui('Start focus session', '开始专注');
  const left = Math.max(0, Math.ceil((focusState.endsAt - Date.now()) / 60000));
  if (chineseUI()) return `${focusState.phase === 'work' ? '专注中' : '休息中'} · 约剩 ${left} 分钟 · 停止`;
  return `${focusState.phase === 'work' ? 'Focusing' : 'On break'} · ~${left}m — Stop`;
}

// Toggle a behavior flag stored as a boolean (wander / physics / timeOfDay /
// notifyWhenHidden) — all of which default to on.
function toggleFlag(key) {
  const next = store.get(key) === false;
  store.set(key, next);
  pushSettings();
  buildTrayMenu();
}

function quietLabel() {
  const q = store.get('quiet') || {};
  if (!q.enabled) return ui('Quiet hours', '免打扰时段');
  return ui(`Quiet hours (${q.from}–${q.to})${inQuietHours() ? ' · on now' : ''}`, `免打扰时段（${q.from}–${q.to}）${inQuietHours() ? ' · 已生效' : ''}`);
}

function toggleQuiet() {
  const q = { ...(store.get('quiet') || {}) };
  q.enabled = !q.enabled;
  store.set('quiet', q);
  pushSettings();
  buildTrayMenu();
}

// ---------------------------------------------------------------------------
// Global hotkeys: show/hide the pet, and answer the latest waiting confirm.
// A failure is kept so Settings can say why the shortcut does nothing.
// ---------------------------------------------------------------------------
let hotkeyErrors = { hotkey: '', confirmHotkey: '' };

function bindHotkey(key, fn) {
  const hk = store.get(key);
  if (!hk) return;
  try {
    if (!globalShortcut.register(hk, fn)) hotkeyErrors[key] = `${hk} is already used by another app`;
  } catch {
    hotkeyErrors[key] = `"${hk}" isn't a valid shortcut`;
  }
  if (hotkeyErrors[key]) console.error('[pet] hotkey:', hotkeyErrors[key]);
}

function registerHotkeys() {
  globalShortcut.unregisterAll();
  hotkeyErrors = { hotkey: '', confirmHotkey: '' };
  bindHotkey('hotkey', togglePetVisible);
  bindHotkey('confirmHotkey', answerLatestConfirm);
}

// Jump to the newest confirm nobody has answered yet: open its link (editor or
// terminal) and tell the renderer to stop nudging about it.
function answerLatestConfirm() {
  let latest = null;
  for (const [key, c] of openConfirms) {
    if (!c.acked && !(c.snoozedUntil > Date.now()) && (!latest || c.at > latest.c.at)) latest = { key, c };
  }
  if (!latest) {
    showPet();
    notice(ui('nothing is waiting on you ✨', '目前没有待确认的事项 ✨'));
    return;
  }
  // Stays in the map (marked) so a re-announcement still counts as the same
  // prompt rather than a new one.
  if (!latest.c.link) {
    acknowledgeConfirm(latest.key);
    showPet();
    return;
  }
  tasks.jump(latest.key, latest.c.jumpId).catch(() => openStats('inbox'));
}

// ---------------------------------------------------------------------------
// Auto-update. Only meaningful for a packaged build that was published with an
// update channel (electron-builder writes app-update.yml into the bundle when
// a `publish` target is configured — see "Releasing updates" in the README).
// Loaded lazily so a dev run, or a build without the dependency, still boots.
// ---------------------------------------------------------------------------
let updaterChecking = false;
// Set once an update has been downloaded and only needs a restart to apply.
let updateReady = '';

function canAutoUpdate() {
  if (!app.isPackaged || app.getVersion().includes('-')) return false;
  try {
    require.resolve('electron-updater');
    return true;
  } catch {
    return false;
  }
}

function checkForUpdates({ interactive = false } = {}) {
  if (!canAutoUpdate()) {
    if (interactive) notice(ui('updates only work in a packaged build', '仅打包版支持检查更新'));
    return;
  }
  if (updaterChecking) return;

  let autoUpdater;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (err) {
    console.error('[pet] updater unavailable:', err.message);
    return;
  }

  updaterChecking = true;
  // We tell the user ourselves, in the pet's own voice, rather than letting the
  // updater pop native dialogs over whatever they're doing.
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.removeAllListeners();

  autoUpdater.on('update-available', (info) => notice(ui(`update ${info.version} downloading… ⬇️`, `正在下载新版 ${info.version}… ⬇️`)));
  autoUpdater.on('update-not-available', () => {
    if (interactive) notice(ui("you're up to date! ✨", '已经是最新版本啦！✨'));
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = info.version;
    notice(ui(`update ${info.version} ready — restart to apply 🎉`, `新版 ${info.version} 已就绪，重启后生效 🎉`));
    buildTrayMenu();
  });
  autoUpdater.on('error', (err) => {
    updaterChecking = false;
    console.error('[pet] update check failed:', err && err.message);
    if (interactive) notice(ui('could not check for updates 😞', '暂时无法检查更新 😞'));
  });

  Promise.resolve(autoUpdater.checkForUpdates())
    .catch((err) => {
      console.error('[pet] update check failed:', err && err.message);
      if (interactive) notice(ui('no update channel configured', '尚未配置更新渠道'));
    })
    .finally(() => {
      updaterChecking = false;
    });
}

function installUpdateAndRestart() {
  try {
    const { autoUpdater } = require('electron-updater');
    store.flushNow();
    autoUpdater.quitAndInstall();
  } catch (err) {
    console.error('[pet] could not install update:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Activity window — the 7-day history and per-AI breakdown we already collect,
// shown as an actual chart instead of a line of text in a tray submenu.
// ---------------------------------------------------------------------------
function openStats(page = 'garden') {
  quick?.close();
  if (!['activity', 'inbox'].includes(page)) page = 'garden';
  if (statsWin && !statsWin.isDestroyed()) {
    statsWin.show();
    statsWin.focus();
    statsWin.webContents.send('change-page', page);
    return;
  }
  statsWin = new BrowserWindow({
    width: 480,
    minWidth: 360,
    minHeight: 410,
    height: 760,
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: ui('Companion center', '伙伴中心'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'stats-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  statsWin.loadFile(path.join(__dirname, 'renderer', 'stats.html'), { query: { page, lang: ui('en', 'zh-CN') } });
  statsWin.once('ready-to-show', () => statsWin.show());
  statsWin.on('closed', () => (statsWin = null));
}

// The full activity payload the stats window renders.
function activityReport() {
  const today = getStats();
  const history = getWeekHistory();
  // Fill in the days with no activity so the chart shows a real week, not just
  // the days that happened to have events.
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const date = d.toLocaleDateString('en-CA');
    const found = history.find((h) => h.date === date);
    days.push({
      date,
      label: d.toLocaleDateString(ui('en-US', 'zh-CN'), { weekday: 'short' }),
      tasks: found ? found.tasks || 0 : 0,
      activeMs: found ? found.activeMs || 0 : 0
    });
  }
  return {
    days,
    totals: weeklyTotals(),
    perAi: Object.entries(today.perAi || {}).map(([src, a]) => ({
      source: src,
      name: (Object.hasOwn(SOURCE_NAMES,src) ? SOURCE_NAMES[src] : '') || src,
      tasks: a.tasks || 0,
      confirms: a.confirms || 0,
      errors: a.errors || 0,
      activeMs: a.activeMs || 0
    })),
    lifetimeTasks: store.get('lifetimeTasks') || 0,
    events: (store.get('events') || []).slice().reverse().map((e) => ({
      ...e,
      name: sourceLabel(e.source),
      ago: timeAgo(e.at)
    }))
  };
}

ipcMain.handle('stats:get', () => activityReport());

// Push a refresh to an open stats window whenever the numbers move.
function pushActivity() {
  quick?.refresh();
  if (statsWin && !statsWin.isDestroyed()) {
    statsWin.webContents.send('activity', activityReport());
  }
}

// ---------------------------------------------------------------------------
// Settings window (name + color picker)
// ---------------------------------------------------------------------------
function openSettings() {
  if (settingsWin) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 380,
    // Tall enough for the common case, and resizable/scrollable because the
    // panel has grown well past what a fixed height can promise on every screen.
    height: 760,
    minWidth: 340,
    minHeight: 400,
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: ui('Pet Settings', '桌宠设置'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'), { query: { lang: ui('en', 'zh-CN') } });
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('closed', () => (settingsWin = null));
}

ipcMain.handle('settings:get', () => settingsPayload());

function settingsPayload() {
  const f = focusDurations();
  return {
    name: store.get('name') || '',
    color: PALETTE[store.get('color')] ? store.get('color') : 'green',
    palette: PALETTE,
    skin: SKINS.includes(store.get('skin')) ? store.get('skin') : 'slime',
    skins: SKINS,
    cosmetic: appearance().cosmetic,
    cosmeticUnlocks: COSMETIC_UNLOCKS,
    bloomUnlocks, blooms: store.get('garden').blooms,
    unlocked: unlockedCosmetics(),
    lifetimeTasks: store.get('lifetimeTasks') || 0,
    timeOfDay: store.get('timeOfDay') !== false,
    wander: store.get('wander') !== false,
    physics: store.get('physics') !== false,
    muted: !!store.get('muted'),
    lowPower: !!store.get('lowPower'),
    lowPowerOnBattery: !!store.get('lowPowerOnBattery'),
    hotkey: store.get('hotkey') || '',
    confirmHotkey: store.get('confirmHotkey') || '',
    hotkeyErrors: { ...hotkeyErrors },
    stressTokens: Number(store.get('stressTokens')) || 0,
    ctxMax: ctxMax(),
    ctxMaxLocked: Number.isFinite(Number(process.env.PET_CTX_MAX)) && Number(process.env.PET_CTX_MAX) > 0,
    notifyWhenHidden: store.get('notifyWhenHidden') !== false,
    autoUpdate: store.get('autoUpdate') !== false,
    canAutoUpdate: canAutoUpdate(),
    quiet: { ...(store.get('quiet') || {}) },
    sprite: spriteMeta(),
    token: effectiveToken(),
    tokenLocked: !!process.env.PET_TOKEN,
    port: serverPort || Number(store.get('port')) || PET_PORT,
    serverError,
    focus: { work: f.work, break: f.break },
    hooksPath: hookScriptPath(),
    hooksInstalled: claudeHooksInstalled()
  };
}

// The settings window saves on every keystroke, so this handler must be cheap
// and idempotent: only act on values that actually changed. Re-registering the
// global hotkey or rebuilding the native tray menu once per typed character is
// both wasteful and harmful — unregisterAll() leaves the shortcut dead for a
// beat each time, and a taken accelerator would log a failure per keystroke.
function setIfChanged(key, value) {
  if (store.get(key) === value) return false;
  store.set(key, value);
  return true;
}

ipcMain.on('settings:set', (_e, cfg) => {
  if (!cfg || typeof cfg !== 'object') return;

  let trayDirty = false;

  if (typeof cfg.name === 'string') {
    trayDirty = setIfChanged('name', cfg.name.slice(0, 24)) || trayDirty;
  }
  if (typeof cfg.color === 'string' && PALETTE[cfg.color]) setIfChanged('color', cfg.color);
  if (typeof cfg.skin === 'string' && SKINS.includes(cfg.skin)) setIfChanged('skin', cfg.skin);
  // Only let the user equip a cosmetic they've actually unlocked.
  if (typeof cfg.cosmetic === 'string' && unlockedCosmetics().includes(cfg.cosmetic)) {
    setIfChanged('cosmetic', cfg.cosmetic);
  }
  if (typeof cfg.timeOfDay === 'boolean') trayDirty = setIfChanged('timeOfDay', cfg.timeOfDay) || trayDirty;
  if (typeof cfg.wander === 'boolean') trayDirty = setIfChanged('wander', cfg.wander) || trayDirty;
  if (typeof cfg.physics === 'boolean') trayDirty = setIfChanged('physics', cfg.physics) || trayDirty;
  if (typeof cfg.muted === 'boolean') trayDirty = setIfChanged('muted', cfg.muted) || trayDirty;
  if (typeof cfg.notifyWhenHidden === 'boolean') {
    trayDirty = setIfChanged('notifyWhenHidden', cfg.notifyWhenHidden) || trayDirty;
  }
  for (const k of ['lowPower','lowPowerOnBattery']) if (typeof cfg[k] === 'boolean') setIfChanged(k, cfg[k]);
  if (typeof cfg.autoUpdate === 'boolean') setIfChanged('autoUpdate', cfg.autoUpdate);
  if (typeof cfg.stressTokens === 'number' && cfg.stressTokens >= 0) {
    setIfChanged('stressTokens', Math.min(2e6, Math.round(cfg.stressTokens)));
  }
  if (typeof cfg.ctxMax === 'number' && cfg.ctxMax > 0) {
    setIfChanged('ctxMax', Math.min(1e7, Math.max(1000, Math.round(cfg.ctxMax))));
  }
  if (cfg.focus && typeof cfg.focus === 'object') {
    // Either duration may be sent alone; the other keeps its current value.
    const cur = focusDurations();
    const next = {
      work: Math.max(1, Math.min(180, Number(cfg.focus.work) || cur.work)),
      break: Math.max(1, Math.min(60, Number(cfg.focus.break) || cur.break))
    };
    if (cur.work !== next.work || cur.break !== next.break) store.set('focus', next);
  }
  if (cfg.quiet && typeof cfg.quiet === 'object') {
    const cur = store.get('quiet') || {};
    const next = {
      enabled: typeof cfg.quiet.enabled === 'boolean' ? cfg.quiet.enabled : !!cur.enabled,
      // Reject an unparseable time rather than storing it — an empty or
      // half-typed field would otherwise silently disable the whole window.
      from: parseClock(cfg.quiet.from) != null ? String(cfg.quiet.from) : cur.from,
      to: parseClock(cfg.quiet.to) != null ? String(cfg.quiet.to) : cur.to
    };
    if (cur.enabled !== next.enabled || cur.from !== next.from || cur.to !== next.to) {
      store.set('quiet', next);
      trayDirty = true;
    }
  }
  let hotkeysDirty = false;
  if (typeof cfg.hotkey === 'string') hotkeysDirty = setIfChanged('hotkey', cfg.hotkey.trim()) || hotkeysDirty;
  if (typeof cfg.confirmHotkey === 'string') {
    hotkeysDirty = setIfChanged('confirmHotkey', cfg.confirmHotkey.trim()) || hotkeysDirty;
  }
  if (hotkeysDirty) registerHotkeys();
  // An empty token would switch auth off and let any web page drive the pet,
  // so it is refused; use Regenerate to replace it instead.
  if (!process.env.PET_TOKEN && typeof cfg.token === 'string' && cfg.token.trim()) {
    if (setIfChanged('token', cfg.token.trim().slice(0, 200))) store.flushNow(); // hooks read it from disk
  }

  pushSettings(); // also refreshes the Settings window (e.g. a hotkey error)
  if (trayDirty) {
    buildTrayMenu();
    if (tray && !serverError) {
      tray.setToolTip(store.get('name') ? `${store.get('name')} — ${ui('Desktop Pet', '桌面宠物')}` : ui('Desktop Pet', '桌面宠物'));
    }
  }
});

// ---------------------------------------------------------------------------
// Sprite-sheet art. The picked image is copied into the userData dir (so it
// survives the original being moved) and kept out of pet-config.json: that
// file is rewritten on every AI event and parsed by every hook call, so a
// multi-megabyte image inside it made both slow. The pet window gets it as a
// data URI, since its CSP only allows same-origin resources.
// ---------------------------------------------------------------------------
const MAX_SPRITE_BYTES = 4 * 1024 * 1024;
const SPRITE_MIME = { '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };

// Rows map to moods top-to-bottom in this order; a sheet with fewer rows just
// reuses the last one it has, so a 2-row sheet still animates every mood.
const SPRITE_MOOD_ORDER = ['idle', 'thinking', 'working', 'happy', 'stressed', 'sleeping', 'error'];

function spriteMoodMap(cols, rows) {
  const moods = {};
  SPRITE_MOOD_ORDER.forEach((mood, i) => {
    moods[mood] = { row: Math.min(i, rows - 1), frames: cols };
  });
  return moods;
}

// Normalize whatever geometry the UI sent into a complete, safe sprite config.
// `file` is the image's name in the userData dir.
function buildSprite(file, geom = {}) {
  const cols = Math.max(1, Math.min(64, Math.round(Number(geom.cols) || 1)));
  const rows = Math.max(1, Math.min(64, Math.round(Number(geom.rows) || 1)));
  const fps = Math.max(1, Math.min(60, Math.round(Number(geom.fps) || 8)));
  return { file, cols, rows, fps, moods: spriteMoodMap(cols, rows) };
}

// What the Settings window needs to render — never the multi-megabyte data URI.
function spriteMeta() {
  const sp = spriteConfig();
  if (!sp) return null;
  return { cols: sp.cols, rows: sp.rows, fps: sp.fps, moods: sp.moods, name: sp.name || 'sprite sheet' };
}

function removeSpriteFiles() {
  for (const ext of Object.keys(SPRITE_MIME)) {
    try {
      fs.unlinkSync(path.join(app.getPath('userData'), 'sprite' + ext));
    } catch {
      /* not there */
    }
  }
}

// Earlier builds stored the image inline as a data URI. Move it to its own file.
function migrateInlineSprite() {
  const sp = store.get('sprite');
  if (!sp || typeof sp !== 'object' || typeof sp.url !== 'string') return;
  const m = /^data:image\/(png|gif|webp);base64,(.*)$/s.exec(sp.url);
  if (!m) return; // a url under src/renderer/ — nothing inline to move
  const file = 'sprite.' + m[1];
  try {
    fs.writeFileSync(path.join(app.getPath('userData'), file), Buffer.from(m[2], 'base64'));
  } catch (err) {
    console.error('[pet] could not move sprite out of the config:', err.message);
    return;
  }
  const next = { ...sp, file };
  delete next.url;
  store.set('sprite', next);
  store.flushNow();
}

ipcMain.handle('settings:pickSprite', async () => {
  const parent = settingsWin && !settingsWin.isDestroyed() ? settingsWin : undefined;
  const res = await dialog.showOpenDialog(parent, {
    title: ui('Choose a sprite sheet', '选择动画图集'),
    properties: ['openFile'],
    filters: [{ name: ui('Sprite sheet', '动画图集'), extensions: ['png', 'gif', 'webp'] }]
  });
  if (res.canceled || !res.filePaths.length) return { ok: false };

  const file = res.filePaths[0];
  const ext = path.extname(file).toLowerCase();
  const mime = SPRITE_MIME[ext];
  if (!mime) return { ok: false, error: 'unsupported image type' };

  try {
    if (fs.statSync(file).size > MAX_SPRITE_BYTES) {
      return { ok: false, error: 'sprite sheet is larger than 4 MB' };
    }
    const bytes = fs.readFileSync(file);
    if (!await decodeSprite(bytes, mime, {nativeImage, BrowserWindow})) throw new Error('Image could not be decoded');
    const target = path.join(app.getPath('userData'), 'sprite' + ext);
    const tmp = target + '.import';
    try { fs.writeFileSync(tmp, bytes); fs.renameSync(tmp, target); }
    finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
    for (const old of Object.keys(SPRITE_MIME)) {
      if (old !== ext) { try { fs.unlinkSync(path.join(app.getPath('userData'), 'sprite' + old)); } catch {} }
    }
    spriteUrlCache = { key: '', url: '' };
  } catch (err) {
    return { ok: false, error: err.message };
  }

  const prev = spriteConfig() || {};
  const sprite = buildSprite('sprite' + ext, prev);
  sprite.name = path.basename(file);
  const oldFile = store.get('sprite')?.file;
  store.set('sprite', sprite);
  store.flushNow();
  removeManagedSprite(app.getPath('userData'), oldFile, sprite.file);
  pushSprite();
  return { ok: true, sprite: spriteMeta() };
});

ipcMain.handle('settings:spritePreview', () => {
  const sp = spriteConfig();
  return sp ? { ...spriteMeta(), url: spriteImageUrl(sp) } : null;
});
ipcMain.handle('settings:applySprite', (_e, input) => {
  try {
    const sp = spriteConfig();
    if (!sp) throw new Error('Choose an image first');
    const next = { ...sp, ...geometry(input) };
    store.set('sprite', next); pushSprite(); pushSettingsWindow();
    return { ok: true, sprite: spriteMeta() };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.on('settings:setSprite', (_e, geom) => {
  const sp = spriteConfig();
  if (!sp || !geom || typeof geom !== 'object') return;
  const next = { ...buildSprite(sp.file, geom), name: sp.name };
  if (sp.url) {
    next.url = sp.url;
    delete next.file;
  }
  if (next.cols === sp.cols && next.rows === sp.rows && next.fps === sp.fps) return;
  store.set('sprite', next);
  pushSprite();
});

ipcMain.on('settings:clearSprite', () => {
  if (!store.get('sprite')) return;
  const oldFile = store.get('sprite')?.file;
  store.set('sprite', null);
  store.flushNow();
  removeManagedSprite(app.getPath('userData'), oldFile);
  removeSpriteFiles();
  pushSprite();
});

// A fresh token, for when the old one leaked or was pasted somewhere public.
// Hooks pick it up from the config file; the userscript needs it pasted in.
ipcMain.handle('settings:regenToken', () => {
  if (process.env.PET_TOKEN) return effectiveToken();
  store.set('token', crypto.randomBytes(24).toString('hex'));
  store.flushNow();
  writeConnection();
  return effectiveToken();
});

// ---------------------------------------------------------------------------
// One-click Claude Code setup: merge the pet's hooks into ~/.claude/settings.json
// (after asking, and with a backup), pointing at this install's hook script.
// ---------------------------------------------------------------------------
function hookScriptPath() {
  // Packaged builds ship hooks/ as extraResources, outside the asar archive.
  return app.isPackaged
    ? path.join(process.resourcesPath, 'hooks', 'pet-notify.js')
    : path.join(__dirname, '..', 'hooks', 'pet-notify.js');
}

function claudeSettingsPath() {
  return path.join(os.homedir(), '.claude', 'settings.json');
}

function hookCommand() {
  return `node ${shellQuote(hookScriptPath())} --config ${shellQuote(store.path)}`;
}

function readClaudeSettings() {
  const file = claudeSettingsPath();
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8');
  return raw.trim() ? JSON.parse(raw) : {};
}

function claudeHooksInstalled() {
  try {
    return petHooksInstalled(readClaudeSettings(), hookCommand());
  } catch {
    return false;
  }
}

ipcMain.handle('settings:installHooks', async () => {
  const file = claudeSettingsPath();
  let current;
  try {
    current = readClaudeSettings();
  } catch (err) {
    return { ok: false, error: `couldn't read ${file}: ${err.message}` };
  }
  const { settings, changed } = mergePetHooks(current, hookCommand());
  if (!changed) return { ok: true, changed: false };

  const parent = settingsWin && !settingsWin.isDestroyed() ? settingsWin : undefined;
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question',
    buttons: [ui('Install', '安装'), ui('Cancel', '取消')],
    defaultId: 0,
    cancelId: 1,
    message: ui('Add the pet to Claude Code?', '将桌宠接入 Claude Code 吗？'),
    detail: chineseUI()
      ? `将在 ${file} 中添加钩子，运行以下命令：\n${hookCommand()}\n\n会先备份当前文件，并保留已有设置和钩子。请确保系统能通过 PATH 找到 Node.js。`
      : `This adds hook entries to ${file} that run:\n${hookCommand()}\n\nYour other settings and hooks are kept, and the current file is backed up first. Needs Node.js on your PATH.`
  });
  if (response !== 0) return { ok: false, cancelled: true };

  try {
    const fresh = mergePetHooks(readClaudeSettings(), hookCommand()).settings;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.pet-backup');
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(fresh, null, 2) + '\n');
    fs.renameSync(tmp, file);
  } catch (err) {
    return { ok: false, error: err.message };
  }
  return { ok: true, changed: true, file };
});

ipcMain.on('settings:close', () => {
  if (settingsWin) settingsWin.close();
});

// Right-clicking the pet opens the Settings window.
ipcMain.on('open-settings', () => openSettings());

// The OS owns the login item: the user can remove it in System Settings, so
// read it back instead of trusting the stored flag. (Linux has no login-item
// API in Electron, so there the stored flag is all we have.)
function syncLaunchAtLogin() {
  if (process.platform === 'linux') { store.set('launchAtLogin', false); return; }
  if (typeof app.getLoginItemSettings !== 'function') return;
  try {
    store.set('launchAtLogin', !!app.getLoginItemSettings().openAtLogin);
  } catch (err) {
    console.error('[pet] could not read login item:', err.message);
  }
}

// One-off upgrades of settings written by older builds.
function migrateConfig() {
  const version = Number(store.get('configVersion')) || 0;
  if (version < 1) {
    // The old default show/hide shortcut, Cmd/Ctrl+Shift+P, is VS Code's
    // command palette. Registered globally, it stole that keystroke from
    // every app. Anyone still on the old default moves to the new one.
    if (store.get('hotkey') === 'CommandOrControl+Shift+P') {
      store.set('hotkey', 'CommandOrControl+Alt+Shift+P');
    }
  }
  if (version < 1) store.set('configVersion', 1);
}

function toggleLaunchAtLogin() {
  const open = !store.get('launchAtLogin');
  store.set('launchAtLogin', open);
  try {
    app.setLoginItemSettings({ openAtLogin: open, openAsHidden: true });
    syncLaunchAtLogin();
  } catch (err) {
    store.set('launchAtLogin', !open);
    console.error('[pet] could not update login item:', err.message);
  }
  buildTrayMenu();
}

function buildTrayMenu() {
  const visible = win ? win.isVisible() : true;
  const menu = Menu.buildFromTemplate([
    { label: store.get('name') ? `🐾 ${store.get('name')}` : ui('Desktop Pet', '桌面宠物'), enabled: false },
    // Connection status: without this, a server that never bound leaves the pet
    // looking perfectly healthy while silently ignoring every AI event.
    serverError
      ? { label: ui(`⚠️ offline — ${serverError}`, `⚠️ 离线（${serverError}）`), enabled: false }
      : {
          label: serverPort
            ? ui(`● listening on :${serverPort}${serverPort === PET_PORT ? '' : ' (fallback)'}`, `● 正在监听本机端口 ${serverPort}${serverPort === PET_PORT ? '' : '（备用）'}`)
            : ui('○ starting…', '○ 正在启动…'),
          enabled: false
        },
    { type: 'separator' },
    { label: ui('AI tasks…', '助手任务…'), click: () => openStats('inbox') },
    { label: ui('Companion center…', '小花园 · 伙伴中心…'), click: () => openStats() },
    { label: store.get('presentation') ? (ui('Hidden for presentation', '演示模式已隐藏桌宠')) : visible ? ui('Hide pet', '隐藏桌宠') : ui('Show pet', '显示桌宠'),
      enabled: !store.get('presentation'), click: togglePetVisible },
    { label: ui('Wake / Poke', '叫醒或戳一戳'), click: () => win && win.webContents.send('pet-click') },
    { label: ui('Tricks', '表演动作'), submenu: trickMenuItems() },
    { label: focusLabel(), click: toggleFocus },
    { label: ui('Today', '今日统计'), submenu: statsSubmenu() },
    { label: ui('Recent', '最近记录'), submenu: recentSubmenu() },
    { label: ui('Activity…', '活动记录…'), click: () => openStats('activity') },
    { label: ui('Settings…', '设置…'), click: openSettings },
    {
      label: ui('Behavior', '行为'),
      submenu: [
        {
          label: ui('Wander on its own', '自主漫步'),
          type: 'checkbox',
          checked: store.get('wander') !== false,
          click: () => toggleFlag('wander')
        },
        {
          label: ui('Throw physics', '抛掷和弹跳'),
          type: 'checkbox',
          checked: store.get('physics') !== false,
          click: () => toggleFlag('physics')
        },
        {
          label: ui('Time-of-day tint', '色调随时间变化'),
          type: 'checkbox',
          checked: store.get('timeOfDay') !== false,
          click: () => toggleFlag('timeOfDay')
        },
        { type: 'separator' },
        {
          label: ui('Notify when hidden', '隐藏时发送通知'),
          type: 'checkbox',
          checked: store.get('notifyWhenHidden') !== false,
          click: () => toggleFlag('notifyWhenHidden')
        },
        {
          label: quietLabel(),
          type: 'checkbox',
          checked: !!(store.get('quiet') || {}).enabled,
          click: toggleQuiet
        }
      ]
    },
    {
      label: ui('Reset position', '重置位置'),
      click: () => {
        if (!win) return;
        const pos = defaultPosition();
        const [w,h] = win.getSize();
        const { x, y } = clampToScreen(pos.x,pos.y,w,h);
        win.setPosition(x, y);
        savePosition();
      }
    },
    {
      label: ui('Size', '大小'),
      submenu: [
        {
          label: ui('Bigger', '放大'),
          enabled: clampScale(store.get('scale')) < MAX_SCALE,
          click: () => {
            stepScale(1);
            buildTrayMenu();
          }
        },
        {
          label: ui('Smaller', '缩小'),
          enabled: clampScale(store.get('scale')) > MIN_SCALE,
          click: () => {
            stepScale(-1);
            buildTrayMenu();
          }
        },
        {
          label: ui('Reset size', '恢复默认大小'),
          click: () => {
            applyScale(1);
            buildTrayMenu();
          }
        }
      ]
    },
    { type: 'separator' },
    { label: ui('Mute sounds', '静音'), type: 'checkbox', checked: !!store.get('muted'), click: toggleMuted },
    {
      label: process.platform === 'linux' ? ui('Launch at login (unsupported on Linux)', '登录时启动（Linux 暂不支持）') : ui('Launch at login', '登录时启动'),
      enabled: process.platform !== 'linux',
      type: 'checkbox',
      checked: !!store.get('launchAtLogin'),
      click: toggleLaunchAtLogin
    },
    updateReady
      ? {
          label: ui(`Restart to update to ${updateReady}`, `重启并更新至 ${updateReady}`),
          click: installUpdateAndRestart
        }
      : {
          label: ui('Check for updates…', '检查更新…'),
          enabled: canAutoUpdate(),
          click: () => checkForUpdates({ interactive: true })
        },
    { type: 'separator' },
    { label: ui('Quit', '退出桌宠'), click: () => app.quit() }
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  // A tiny green blob icon (with eyes), built inline so we need no asset files.
  // 16px for standard displays plus a 32px @2x representation for retina.
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAtElEQVR42mNgGAVYQcGD6Seg+D8Ug/lEac65N+U/PoxTY+adSScy70z6D8IgAGPjEMN0Teqt/v8gjAzwiaFoTrrZeyLpZi9ckba21X90gCwGUgvSAzcg7nr3ibjr3f9BGBngEwPpgRsQdbXjRNTVjv8wDALIfBxiqOEQfrntPykYIxCDL7acCL7Y8p9IjD1NBJxvPBFwvvE/AYw/QfmcrT/hc7b+Pw58gqQk7Xm65gQI41MDAPeMaajVesAbAAAAAElFTkSuQmCC'
  );
  icon.addRepresentation({
    scaleFactor: 2,
    dataURL:
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABVUlEQVR42u2WW2oCMRSG3Y876A4sRRQRUUREEVGKdAGlVfGKN9RKt3SgrffbeKndyREHR8KQqGcmeSjMD9/L5M/ke0qOy+XEiRMnhLz8fQIDmrisST84dxhA7jBAIvZFnn8/4AxaRN9v6fDsvg/ZfR8lQZPI7HqQ2fVQMvdJpLddSG+7aOYU3ndi97ZEatOB1KaDBryw68TudYGk1oak1kYWXswdYlcskdBakNBaaMDG7X7QMcL2iF2xQHzdhPi6iSy8n5o7xK5YILZqQGzVQBZezB1iVywQXdYhuqwjj1NEa8SuWCCyqEFkUUPFiAXC8yqE51VUjFggNKtAaFZBxVy/C4LTMgSnZVTE7ZswMClBYFJCRdz3HvjHRfCPiygZ2ovoGxXANyqgJKzNBN5hHrzDPNrE3mT09PMOZ5CIvk/aXPj4/QYMKODSUT4he75egeXfjvpHnqBF6IJZYSAAAAAASUVORK5CYII='
  });
  tray = new Tray(icon);
  tray.setToolTip(store.get('name') ? `${store.get('name')} — ${ui('Desktop Pet', '桌面宠物')}` : ui('Desktop Pet', '桌面宠物'));
  buildTrayMenu();
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
// Single instance: a second launch just pokes the existing pet.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isVisible()) win.webContents.send('pet-click');
    else showPet();
  });

  app.whenReady().then(() => {
    store = createStore(app);
    // Focus timers are not resumed across process restarts.
    store.set('quietFocus', false);
    tasks = createTaskManager({ browserBridge, store, sessions, openConfirms, acknowledgeConfirm, shell, ui, changed: pushActivity });
    quick = require('./quick-tasks').installQuickTasks({
      BrowserWindow, ipcMain, screen, getPet: () => win, tasks, store, ui, sourceLabel,
      openConfirms, acknowledgeConfirm, wakeSnoozedConfirms, openStats, pushSettings,
      stopMotion: cancelMoveAnim
    });
    installCompanion({ tasks, ui, app, ipcMain, dialog, clipboard, nativeImage, BrowserWindow, screen, store, sessions, openConfirms,
      getWindow: () => win, getStatsWindow: () => statsWin, activityReport, settingsPayload,
      pushSettings, pushSprite, pushActivity, applyScale, savePosition, buildTrayMenu,
      acknowledgeConfirm, inQuietHours, getDiagnostics: () => diagnostics,
      effectiveToken, getPort: () => serverPort, stopFocus, isFocusing: () => !!focusState,
      showPet, hidePet: () => { if (win && win.isVisible()) togglePetVisible(); },
      notice, doTrick, clampToScreen, registerHotkeys, recordCare, openSettings, unlockedCosmetics,
      getFocus: () => focusState ? { phase: focusState.phase, endsAt: focusState.endsAt } : null,
      startFocus: () => startFocusPhase('work'),
      canPlay: () => !isDragging && !moveAnim && !petState.busy && !petState.confirm && !petState.reducedMotion
    });
    let quickTick = 0;
    let quietState = inQuietHours();
    setInterval(() => {
      sessions.tick(); wakeSnoozedConfirms();
      if (++quickTick % 15 === 0) quick?.refresh(); // leases can expire without an event
      const nextQuiet = inQuietHours();
      if(nextQuiet !== quietState) {quietState = nextQuiet;pushSettings();}
    }, 1000);
    if (powerMonitor.on) {
      powerMonitor.on('on-battery', pushSettings);
      powerMonitor.on('on-ac', pushSettings);
      powerMonitor.on('suspend', () => { sessions.suspend(); });
      powerMonitor.on('resume', () => {
        rescueOffscreenWindow(); pushSettings();
        if(focusState && focusState.endsAt <= Date.now()) startFocusPhase(focusState.phase === 'work' ? 'break' : 'work');
        if(win) win.webContents.send('ai-state',{mood:'idle'});
        for(const [key,c] of openConfirms) if(!c.acked) win?.webContents.send('ai-state',{...c,key,mood:'thinking',event:'confirm',attention:true,ttl:60000,suppressed:c.snoozedUntil>Date.now()});
      });
    }
    // Auth on by default: without a token the open CORS policy would let any
    // web page you have loaded drive the pet. Must run before the server starts.
    ensureToken();
    migrateConfig();
    migrateInlineSprite();
    syncLaunchAtLogin();

    createWindow();
    createTray();
    registerHotkeys();
    watchDisplays();
    scheduleWander();

    // Look for a new release shortly after launch, once the app has settled.
    if (store.get('autoUpdate') !== false) {
      setTimeout(() => checkForUpdates({ interactive: false }), 8000);
    }

    // Keep long-running sessions fresh: when the calendar day rolls over, the
    // renderer's "N today" line and the tray's Today submenu still show
    // yesterday until the next AI event — refresh them, and greet the new
    // morning. Also re-render the tray while a focus session is counting down
    // so its "~Nm — Stop" label stays roughly accurate.
    let lastSeenDate = todayStr();
    let lastQuiet = inQuietHours();
    setInterval(() => {
      if (focusState && tray) buildTrayMenu();
      // Quiet hours start and end on the clock, not on an event — tell the
      // renderer the moment they flip so it stops (or resumes) making noise.
      const quietNow = inQuietHours();
      if (quietNow !== lastQuiet) {
        lastQuiet = quietNow;
        pushSettings();
        if (tray) buildTrayMenu();
      }
      const today = todayStr();
      if (today === lastSeenDate) return;
      lastSeenDate = today;
      pushDailyStats();
      pushWeeklyStats();
      pushActivity();
      if (tray) buildTrayMenu();
      // No greeting here: pollPresence greets on the first activity of the day.
    }, 60000);
    setInterval(pollPresence, 15000);

    // Local control server: any AI / script POSTs a mood here. The auth token is
    // read live from the store so the Settings window can change it on the fly.
    startControlServer(
      PET_PORT,
      (state) => {
        if (state.event === 'session-end' || state.event === 'idle') state.mood = 'idle';
        state.event = eventOf(state);
        if (state.event === 'confirm') state.attention = true;
        if (state.mood === 'idle') state.mood = ({
          confirm:'thinking', start:'working', busy:'working', done:'happy', error:'error'
        })[state.event] || 'idle';
        diagnostics.lastEvent = { at: Date.now(), source: state.source, session: state.session, event: eventOf(state), eventId: state.eventId };
        const accepted = sessions.accept(state);
        if (accepted.duplicate) return;
        const session = sessions.get(accepted.key);
        if (session) {
          state.project = session.project;
          state.jumpId = session.jumpId;
          const target = tasks.describe(session);
          state.link = target.canJump ? session.link : '';
          state.linkText = target.jumpLabel;
        }
        const info = classify(state);
        notifyWhenHidden(state, info);
        recordStat(state, info);
        // The renderer tracks sessions by the same key, so hand it over rather
        // than have two places derive it.
        const prompt = openConfirms.get(info.key);
        const forwarded = { ...state, key: info.key, ttl: ['busy', 'start'].includes(eventOf(state)) ? leaseOf(state) : state.leaseMs || state.ttl,
          suppressed: info.repeat && !!(prompt?.acked || prompt?.snoozedUntil > Date.now()) };
        if (eventOf(state) === 'done') forwarded.mood = 'happy';
        pushActivity();
        // This fires async from an HTTP request, which can land while the app
        // is quitting and the window is being torn down — guard accordingly.
        if (win && !win.isDestroyed()) win.webContents.send('ai-state', forwarded);
      },
      {
        browserBridge,
        getToken: effectiveToken,
        // Persist wherever we actually landed so the hook can find the pet even
        // if 7337 was taken and the server fell back to another port.
        onListen: (boundPort) => {
          serverPort = boundPort;
          writeConnection();
          if (store.get('port') !== boundPort) {
            store.set('port', boundPort);
            store.flushNow();
          }
          if (tray) buildTrayMenu();
        },
        // No socket at all means the pet will sit there looking healthy while
        // reacting to nothing. Say so, loudly, in the two places the user looks.
        onFatal: (err) => {
          serverError = err.message;
          if (tray) {
            tray.setToolTip(ui(`Desktop Pet — offline (${err.message})`, `桌面宠物离线（${err.message}）`));
            buildTrayMenu();
          }
          notice(ui("can't listen for AI events — see the tray 😞", '无法接收助手消息，请查看桌宠菜单 😞'));
        }
      }
    );

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    if (store) sessions.tick();
    savePosition();
    if (store) store.flushNow();
  });

  app.on('will-quit', () => globalShortcut.unregisterAll());
}

// None of the app's windows ever navigates or opens new windows; block both, so
// a file dropped on the pet (or a stray link) can't replace its page.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

// Keep running with no windows (it's a tray/pet app).
app.on('window-all-closed', () => {});

if (process.platform === 'darwin' && app.dock) {
  app.dock.hide(); // no dock icon; live in the tray
}
