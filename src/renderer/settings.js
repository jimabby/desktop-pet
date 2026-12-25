'use strict';

const $ = (id) => document.getElementById(id);
const nameInput = $('name');
const swatchesEl = $('swatches');
const skinsEl = $('skins');
const cosmeticsEl = $('cosmetics');
const lifetimeEl = $('lifetime');
const previewBlob = $('preview-blob');
const previewName = $('preview-name');

const zh = (new URLSearchParams(location.search).get('lang') || navigator.language).startsWith('zh');
const settingsText = (en, cn) => zh ? cn : en;
document.documentElement.lang = zh ? 'zh-CN' : 'en';
if (zh) {
  for (const el of document.querySelectorAll('[data-zh]')) el.textContent = el.dataset.zh;
  nameInput.placeholder = '例如，糯米';
  $('token').placeholder = '（无）';
  $('spriteCanvas').setAttribute('aria-label', '自定义动画预览');
}
const defaultHints = Object.fromEntries(
  ['model-hint', 'tokenHint', 'ctxMaxHint', 'spriteStatus', 'preview-name'].map(id => [id, $(id).textContent])
);
const previewError = settingsText(
  'Could not load the 3D preview. Try reopening Settings or choose Little Sprout.',
  '立体预览加载失败。请重新打开设置，或选择小豆芽。'
);
$('model-preview').addEventListener('model-error', () => {
  $('model-hint').textContent = previewError;
});

const COLOR_LABELS = zh ? {
  natural: '原色', peach: '蜜桃色', cream: '奶油色', cocoa: '可可色', green: '绿色',
  blue: '蓝色', pink: '粉色', purple: '紫色', yellow: '黄色', gray: '灰色'
} : {
  natural: 'Natural', peach: 'Peach', cream: 'Cream', cocoa: 'Cocoa', green: 'Green',
  blue: 'Blue', pink: 'Pink', purple: 'Purple', yellow: 'Yellow', gray: 'Gray'
};
let cfg = {};
let palette = {};
let selectedColor = 'green';
let selectedSkin = 'slime';
let selectedCosmetic = 'none';

const SKIN_LABELS = zh
  ? { slime: '小豆芽', kitten: '立体小猫', puppy: '立体小狗' }
  : { slime: 'Little Sprout', kitten: 'Kitten 3D', puppy: 'Puppy 3D' };
const COSMETIC_LABELS = zh ? {
  none: '无', glasses:'眼镜', scarf:'围巾', headphones:'耳机', crown:'王冠', bowtie:'领结', flower:'花朵', cap:'帽子'
} : {
  none: 'None', glasses: 'Glasses', scarf: 'Scarf', headphones: 'Headphones', crown: 'Crown', bowtie: 'Bow tie', flower: 'Flower', cap: 'Cap'
};

function blobGradient(stops) {
  return `linear-gradient(160deg, ${stops[0]} 0%, ${stops[1]} 100%)`;
}

// Make a clickable div usable from the keyboard too (Tab + Enter/Space).
function makePressable(el, onPress, { disabled = false, selected = false } = {}) {
  el.setAttribute('role', 'button');
  el.setAttribute('aria-pressed', String(selected));
  if (disabled) {
    el.setAttribute('aria-disabled', 'true');
    return;
  }
  el.tabIndex = 0;
  el.addEventListener('click', onPress);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onPress();
    }
  });
}

function renderPreview() {
  const stops = palette[selectedColor];
  if (stops) previewBlob.style.background = blobGradient(stops);
  const modelPreview = $('model-preview');
  modelPreview.style.setProperty('--model-fur', selectedColor === 'natural' ? 'natural' : stops?.[0] || 'natural');
  for (const cosmetic of Object.keys(COSMETIC_LABELS)) {
    modelPreview.classList.toggle('cosmetic-' + cosmetic, selectedCosmetic === cosmetic);
    previewBlob.classList.toggle('cosmetic-' + cosmetic, selectedCosmetic === cosmetic);
  }
  for (const skin of ['kitten', 'puppy']) modelPreview.classList.toggle('skin-' + skin, selectedSkin === skin);
  const animal = selectedSkin === 'kitten' || selectedSkin === 'puppy';
  $('model-hint').textContent = !animal ? defaultHints['model-hint']
    : modelPreview.dataset.modelStatus === 'unavailable' ? previewError
    : settingsText(
      'Choose a fur color or select Natural for the original coat. Accessories move with your pet. Custom animations replace its appearance on the desktop.',
      '选一种毛色，或选“原色”恢复默认毛色。装扮会跟着小伙伴一起动。启用自定义动画后，桌面上会显示你的动画。'
    );
  previewName.textContent = nameInput.value.trim() || defaultHints['preview-name'];
}

function renderSwatches() {
  swatchesEl.replaceChildren();
  Object.entries(palette).forEach(([key, stops]) => {
    const sw = document.createElement('div');
    sw.className = 'swatch' + (key === selectedColor ? ' selected' : '');
    sw.style.background = blobGradient(stops);
    sw.dataset.color = key;
    sw.title = COLOR_LABELS[key] || key;
    sw.setAttribute('aria-label', sw.title);
    makePressable(sw, () => {
      selectedColor = key;
      renderSwatches();
      swatchesEl.querySelector('[aria-pressed="true"]')?.focus();
      renderPreview();
      save({ color: key });
    }, { selected: key === selectedColor });
    swatchesEl.appendChild(sw);
  });
}

function renderSkins() {
  skinsEl.replaceChildren();
  (cfg.skins || ['slime']).forEach((key) => {
    const chip = document.createElement('div');
    chip.className = 'chip' + (key === selectedSkin ? ' selected' : '');
    chip.dataset.skin = key;
    chip.textContent = SKIN_LABELS[key] || key;
    makePressable(chip, () => {
      selectedSkin = key;
      renderSkins();
      skinsEl.querySelector('[aria-pressed="true"]')?.focus();
      renderPreview();
      save({ skin: key });
    }, { selected: key === selectedSkin });
    skinsEl.appendChild(chip);
  });
}

function renderCosmetics() {
  cosmeticsEl.replaceChildren();
  const unlocks = cfg.cosmeticUnlocks || { none: 0 };
  const unlocked = cfg.unlocked || ['none'];
  Object.keys(unlocks).forEach((key) => {
    const isUnlocked = unlocked.includes(key);
    const chip = document.createElement('div');
    chip.className =
      'chip' + (key === selectedCosmetic ? ' selected' : '') + (isUnlocked ? '' : ' locked');
    chip.dataset.cosmetic = key;
    chip.textContent = COSMETIC_LABELS[key] || key;
    if (!isUnlocked) {
      const lock = document.createElement('span');
      lock.className = 'lock';
      const flowers = cfg.bloomUnlocks?.[key];
      lock.textContent = '🔒 ' + taskCount(unlocks[key]) +
        (flowers ? settingsText(' or ', ' 或 ') + bloomCount(flowers) : '');
      chip.appendChild(lock);
    }
    makePressable(chip, () => {
      selectedCosmetic = key;
      renderCosmetics();
      cosmeticsEl.querySelector('[aria-pressed="true"]')?.focus();
      renderPreview();
      save({ cosmetic: key });
    }, { disabled: !isUnlocked, selected: key === selectedCosmetic });
    cosmeticsEl.appendChild(chip);
  });
  lifetimeEl.textContent = '· ' + taskCount(cfg.lifetimeTasks || 0) + ' · ' + bloomCount(cfg.blooms || 0);
}

function taskCount(n) {
  return n + settingsText(n === 1 ? ' task' : ' tasks', ' 个任务');
}

function bloomCount(n) {
  return n + settingsText(n === 1 ? ' flower' : ' flowers', ' 朵花');
}

// Each control saves only its own value. Sending the whole form would let a
// Settings window left open write stale values over a change made from the
// tray (e.g. un-muting the pet again).
function save(fields) {
  window.settingsAPI.set(fields);
}

const FIELD_SAVERS = {
  lowPower: () => ({lowPower: $('lowPower').checked}),
  lowPowerOnBattery: () => ({lowPowerOnBattery: $('lowPowerOnBattery').checked}),
  sound: () => ({ muted: !$('sound').checked }), // UI shows "Sound effects" (inverse of muted)
  timeOfDay: () => ({ timeOfDay: $('timeOfDay').checked }),
  wander: () => ({ wander: $('wander').checked }),
  physics: () => ({ physics: $('physics').checked }),
  notifyWhenHidden: () => ({ notifyWhenHidden: $('notifyWhenHidden').checked }),
  autoUpdate: () => ({ autoUpdate: $('autoUpdate').checked }),
  hotkey: () => ({ hotkey: $('hotkey').value.trim() }),
  confirmHotkey: () => ({ confirmHotkey: $('confirmHotkey').value.trim() }),
  stress: () => ({ stressTokens: Math.max(0, Number($('stress').value) || 0) * 1000 }),
  ctxMax: () => ({ ctxMax: Math.max(1, Number($('ctxMax').value) || 200) * 1000 }),
  token: () => ({ token: $('token').value }),
  quietEnabled: () => ({ quiet: { enabled: $('quietEnabled').checked } }),
  quietFrom: () => ({ quiet: { from: $('quietFrom').value } }),
  quietTo: () => ({ quiet: { to: $('quietTo').value } }),
  focusWork: () => ({ focus: { work: Number($('focusWork').value) || 0 } }),
  focusBreak: () => ({ focus: { break: Number($('focusBreak').value) || 0 } })
};

// ---------------------------------------------------------------------------
// Sprite art. Picking runs in main (native dialog); we only ever hold metadata.
// ---------------------------------------------------------------------------
function renderSprite(sprite) {
  const has = !!sprite;
  $('spriteGeom').hidden = !has;
  $('spriteHint').hidden = !has;
  $('spriteClear').disabled = !has;
  window.dispatchEvent(new CustomEvent('sprite-metadata', {detail:sprite}));
  if (has) {
    const name = sprite.name && sprite.name !== 'sprite sheet'
      ? sprite.name : settingsText('Sprite sheet', '自定义动画');
    $('spriteStatus').textContent = settingsText(
      `Using ${name} · ${sprite.cols} × ${sprite.rows} · ${sprite.fps} fps`,
      `正在使用 ${name} · ${sprite.cols} 列 × ${sprite.rows} 行 · 每秒 ${sprite.fps} 帧`
    );
    $('spriteCols').value = sprite.cols;
    $('spriteRows').value = sprite.rows;
    $('spriteFps').value = sprite.fps;
  } else {
    $('spriteStatus').textContent = defaultHints.spriteStatus;
  }
}

// IPC and filesystem errors may contain system-language prose or private paths.
// Keep the actionable part in the same language as the settings window.
function fileError(error, fallback) {
  const message = String(error?.message || error || '');
  if (/EACCES|EPERM|EROFS/.test(message))
    return settingsText('Check the file and folder permissions.', '请检查文件和文件夹的读写权限。');
  if (/ENOSPC/.test(message)) return settingsText('Free up some disk space and try again.', '请腾出磁盘空间后重试。');
  if (/ENOENT/.test(message)) return settingsText('The file or folder was not found.', '找不到文件或文件夹。');
  if (/unsupported image type/i.test(message))
    return settingsText('Choose a PNG, GIF or WebP image.', '请选择 PNG、GIF 或 WebP 图片。');
  if (/larger than 4 MB/i.test(message)) return settingsText('Choose an image up to 4 MB.', '请选择不超过 4 MB 的图片。');
  if (/could not be decoded/i.test(message))
    return settingsText('The image could not be decoded. Try a different file.', '无法解码这张图片，请换一张。');
  if (/couldn't read|JSON/i.test(message))
    return settingsText('Check that ~/.claude/settings.json is readable and contains valid JSON.',
      '请检查 ~/.claude/settings.json 是否可读，以及文件格式是否正确。');
  return fallback;
}

$('spritePick').addEventListener('click', async () => {
  const failed = error => {
    $('spriteStatus').textContent = fileError(error, settingsText(
      'Could not import this image. Try choosing another file.', '无法导入这张图片，请换一个文件。'
    ));
  };
  try {
    const res = await window.settingsAPI.pickSprite();
    if (res?.ok) renderSprite(res.sprite);
    else if (res?.error) failed(res.error);
  } catch (error) { failed(error); }
});

$('spriteClear').addEventListener('click', () => {
  window.settingsAPI.clearSprite();
  renderSprite(null);
});

// Geometry and per-mood edits are previewed and applied together by sprite-editor.js.

nameInput.addEventListener('input', () => {
  renderPreview();
  save({ name: nameInput.value.trim() });
});

// Save the rest of the controls on change.
Object.entries(FIELD_SAVERS).forEach(([id, fields]) =>
  $(id).addEventListener('change', () => {
    if (id === 'token' && !$('token').value.trim()) {
      // Refused by main; put the real one back rather than show a blank.
      $('token').value = cfg.token || '';
      $('tokenHint').classList.add('warn');
      $('tokenHint').textContent = settingsText(
        'The token cannot be empty. Your previous token is still in use.',
        '令牌不能为空，已恢复原来的令牌。'
      );
      return;
    }
    if (id === 'token') {
      $('tokenHint').classList.remove('warn');
      $('tokenHint').textContent = defaultHints.tokenHint;
    }
    save(fields());
  })
);

$('regenToken').addEventListener('click', async () => {
  try {
    const token = await window.settingsAPI.regenToken();
    cfg.token = token;
    $('token').value = token;
    $('tokenHint').classList.remove('warn');
    $('tokenHint').textContent = settingsText(
      'New token saved. The Claude Code hook picks it up automatically. Update the browser userscript if you use it.',
      '新令牌已保存。Claude Code 钩子会自动读取。若使用浏览器用户脚本，请同步更新其中的令牌。'
    );
  } catch {
    $('tokenHint').classList.add('warn');
    $('tokenHint').textContent = settingsText('Could not regenerate the token. Please try again.', '无法重新生成令牌，请重试。');
  }
});

$('installHooks').addEventListener('click', async () => {
  const status = $('hooksStatus');
  $('installHooks').disabled = true;
  try {
    const res = await window.settingsAPI.installHooks();
    if (res.cancelled) return;
    if (!res.ok) throw new Error(res.error);
    cfg.hooksInstalled = true;
    status.textContent = res.changed
      ? settingsText(
        `Installed in ${res.file}. New Claude Code sessions will connect to your pet.`,
        `已安装到 ${res.file}。新开的 Claude Code 会话将自动连接桌宠。`
      )
      : settingsText('Already installed. No changes needed.', '已经安装，无需更改。');
  } catch (error) {
    status.textContent = settingsText('Installation failed. ', '安装失败。') +
      fileError(error, settingsText('Check the Claude Code settings and try again.', '请检查 Claude Code 设置后重试。'));
  } finally {
    $('installHooks').disabled = false;
  }
});

function shortcutError(error) {
  const key = String(error).match(/^(.+) is already used by another app$/);
  if (key) return settingsText(`${key[1]} is already in use. Choose another shortcut.`, `${key[1]} 已被其他应用占用，请换一组快捷键。`);
  const invalid = String(error).match(/^"(.+)" isn't a valid shortcut$/);
  if (invalid) return settingsText(`“${invalid[1]}” is not a valid shortcut. Try another combination.`, `“${invalid[1]}”不是有效的快捷键，请换一组按键。`);
  return settingsText('Could not register this shortcut. Try another combination.', '无法注册这组快捷键，请换一组按键。');
}

function serverStatus(error, port) {
  if (!error && !port) return settingsText('Waiting for a local connection…', '等待本地连接…');
  if (!error) return settingsText(`Listening on 127.0.0.1:${port}.`, `正在监听 127.0.0.1:${port}。`);
  const ports = String(error).match(/^ports (\d+-\d+) are all in use$/);
  if (ports) return settingsText(`Offline. Ports ${ports[1]} are all in use.`, `离线。端口 ${ports[1]} 均被占用。`);
  if (/EACCES|EPERM/.test(error)) return settingsText('Offline. Permission to open the port was denied.', '离线。没有权限打开本地端口。');
  return settingsText('Offline. Could not start the local server. Try restarting the pet.', '离线。无法启动本地服务，请尝试重启桌宠。');
}

$('done').addEventListener('click', () => window.settingsAPI.close());

// Fill the form from a settings payload. Used on open and whenever settings
// change elsewhere; a text field being edited is left alone so live updates
// never yank the caret out from under you.
function applyConfig(next) {
  $('settingsError').hidden = true;
  const focused = document.activeElement;
  const focusGroup = focused?.parentElement?.id;
  const focusIndex = ['swatches','skins','cosmetics'].includes(focusGroup) ? [...focused.parentElement.children].indexOf(focused) : -1;
  cfg = next;
  palette = cfg.palette || {};
  selectedColor = cfg.color && palette[cfg.color] ? cfg.color : Object.keys(palette)[0];
  selectedSkin = cfg.skin || 'slime';
  selectedCosmetic = (cfg.unlocked || ['none']).includes(cfg.cosmetic) ? cfg.cosmetic : 'none';

  const setValue = (el, value) => {
    if (document.activeElement !== el) el.value = value;
  };
  setValue(nameInput, cfg.name || '');
  $('lowPower').checked = !!cfg.lowPower;
  $('lowPowerOnBattery').checked = !!cfg.lowPowerOnBattery;
  $('sound').checked = !cfg.muted;
  $('timeOfDay').checked = cfg.timeOfDay !== false;
  $('wander').checked = cfg.wander !== false;
  $('physics').checked = cfg.physics !== false;
  $('notifyWhenHidden').checked = cfg.notifyWhenHidden !== false;
  $('autoUpdate').checked = cfg.autoUpdate !== false;
  setValue($('hotkey'), cfg.hotkey || '');
  setValue($('confirmHotkey'), cfg.confirmHotkey || '');
  setValue($('stress'), Math.round((cfg.stressTokens || 0) / 1000));
  setValue($('ctxMax'), Math.round((cfg.ctxMax || 200000) / 1000));
  setValue($('token'), cfg.token || '');
  $('token').disabled = !!cfg.tokenLocked;
  $('regenToken').disabled = !!cfg.tokenLocked;
  if (cfg.tokenLocked) $('tokenHint').textContent = settingsText(
    'Set by PET_TOKEN. Change the environment variable and restart to edit it.',
    '当前令牌由环境变量 PET_TOKEN 指定。修改变量后请重启桌宠。'
  );
  setValue($('focusWork'), (cfg.focus && cfg.focus.work) || 25);
  setValue($('focusBreak'), (cfg.focus && cfg.focus.break) || 5);

  const quiet = cfg.quiet || {};
  $('quietEnabled').checked = !!quiet.enabled;
  setValue($('quietFrom'), quiet.from || '22:00');
  setValue($('quietTo'), quiet.to || '08:00');

  // A shortcut that failed to register does nothing, so say why.
  const errors = cfg.hotkeyErrors || {};
  for (const id of ['hotkey', 'confirmHotkey']) {
    const hint = $(id + 'Hint');
    if (!hint.dataset.base) hint.dataset.base = hint.textContent;
    hint.textContent = errors[id] ? '⚠️ ' + shortcutError(errors[id]) : hint.dataset.base;
    hint.classList.toggle('warn', !!errors[id]);
  }

  // PET_CTX_MAX in the environment overrides whatever is saved here, so say so
  // rather than letting the field look editable but have no effect.
  $('ctxMax').disabled = !!cfg.ctxMaxLocked;
  $('ctxMaxHint').textContent = cfg.ctxMaxLocked
    ? settingsText('Set by the PET_CTX_MAX environment variable.', '上限已由环境变量 PET_CTX_MAX 指定。')
    : defaultHints.ctxMaxHint;

  $('serverStatus').textContent = serverStatus(cfg.serverError, cfg.port);
  $('autoUpdate').disabled = !cfg.canAutoUpdate;
  if (!cfg.canAutoUpdate) $('autoUpdate').checked = false;
  $('autoUpdateHint').textContent = cfg.canAutoUpdate ? '' : settingsText(
    'Automatic updates are disabled in preview and development builds.',
    '预览版和开发版不支持自动更新。'
  );

  $('hooksStatus').textContent = cfg.hooksInstalled
    ? settingsText('✓ Installed in ~/.claude/settings.json.', '✓ 已安装到 ~/.claude/settings.json。')
    : settingsText(
      `Backs up ~/.claude/settings.json before adding the pet. Requires Node.js. Script location: ${cfg.hooksPath || 'pet-notify.js'}`,
      `安装前会备份 ~/.claude/settings.json。需要安装 Node.js。脚本位置：${cfg.hooksPath || 'pet-notify.js'}`
    );

  if (JSON.stringify(cfg.sprite) !== JSON.stringify(window.savedSpriteMetadata)) {
    window.savedSpriteMetadata = cfg.sprite; renderSprite(cfg.sprite);
  }
  renderSwatches();
  renderSkins();
  renderCosmetics();
  renderPreview();
  if (focusIndex >= 0) $(focusGroup).children[focusIndex]?.focus();
}

window.settingsAPI.onChanged(applyConfig);

(async () => {
  try { applyConfig(await window.settingsAPI.get()); }
  catch {
    $('settingsError').textContent = settingsText(
      'Could not load your settings. Close this window and try again.', '设置加载失败，请关闭窗口后重试。'
    );
    $('settingsError').hidden = false;
  }
})();
