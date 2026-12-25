(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const t = settingsText;
  const moodLabels = {
    idle: t('Idle', '待机'), thinking: t('Thinking', '思考'), working: t('Working', '工作'),
    happy: t('Happy', '开心'), stressed: t('Stressed', '紧张'), sleeping: t('Sleeping', '睡眠'),
    error: t('Error', '出错')
  };
  const moods = Object.keys(moodLabels);
  const controlsSpec = [
    ['row', t('Row (1-based)', '行号（从 1 起）'), 64],
    ['frames', t('Frames', '帧数'), 64],
    ['fps', t('FPS', '每秒帧数'), 60]
  ];
  const loading = t('Loading image…', '正在加载图片…');
  const loadError = t('The image could not be loaded. Choose another image.', '无法加载图片，请重新选择。');
  const invalidGrid = t('Use 1–64 columns and rows, and 1–60 FPS.', '行数和列数应为 1 至 64，每秒帧数应为 1 至 60。');
  class DraftError extends Error {}
  function saveError(error) {
    if (error instanceof DraftError) return error.message;
    const message = error?.message || '';
    if (message === 'Choose an image first') return t('Choose an image first.', '请先选择图片。');
    if (/^Invalid (cols|rows|fps)$/.test(message)) return invalidGrid;
    const mood = /^Invalid (\w+) animation$/.exec(message)?.[1];
    if (moods.includes(mood)) return t(`Check the ${moodLabels[mood]} animation.`, `请检查“${moodLabels[mood]}”的动画设置。`);
    return t('Could not save the animations. Check the settings and try again.', '无法保存动画，请检查设置后重试。');
  }
  const canvas = $('spriteCanvas'), context = canvas.getContext('2d');
  let imageStatus = loading;
  let image = null, generation = 0, timer = null, frame = 0;
  const fields = new Map();
  for (const mood of moods) {
    const option = document.createElement('option');
    option.value = mood;
    option.textContent = moodLabels[mood];
    $('spriteMood').append(option);
    const row = document.createElement('p');
    const controls = {};
    for (const [key, label, max] of controlsSpec) {
      const text = moodLabels[mood] + ' · ' + label;
      const wrapper = document.createElement('label'); wrapper.textContent = text;
      const input = document.createElement('input'); input.type = 'number'; input.min = 1; input.max = max;
      input.dataset.mood = mood;
      input.dataset.field = key;
      input.setAttribute('aria-label', text);
      input.addEventListener('input', preview); wrapper.append(input); row.append(wrapper); controls[key] = input;
    }
    fields.set(mood, controls); $('spriteMappings').append(row);
  }
  function draft() {
    const cols = Number($('spriteCols').value), rows = Number($('spriteRows').value), fps = Number($('spriteFps').value);
    if (![cols, rows, fps].every(Number.isInteger) || cols < 1 || rows < 1 || fps < 1 || cols > 64 || rows > 64 || fps > 60)
      throw new DraftError(invalidGrid);
    if (!image) throw new DraftError(imageStatus);
    if (image.naturalWidth < cols || image.naturalHeight < rows || image.naturalWidth % cols || image.naturalHeight % rows)
      throw new DraftError(t('The image dimensions must divide evenly into the selected grid.',
        '图片宽度必须能被列数整除，高度必须能被行数整除。'));
    const mapping = {};
    for (const [mood, f] of fields) {
      const row = Number(f.row.value) - 1, frames = Number(f.frames.value), speed = Number(f.fps.value);
      if (![row, frames, speed].every(Number.isInteger) || row < 0 || row >= rows || frames < 1 || frames > cols || speed < 1 || speed > 60)
        throw new DraftError(t(
          `${moodLabels[mood]} needs a row from 1 to ${rows}, 1–${cols} frames, and 1–60 FPS.`,
          `“${moodLabels[mood]}”的行号应为 1 至 ${rows}，帧数应为 1 至 ${cols}，每秒帧数应为 1 至 60。`
        ));
      mapping[mood] = {row, frames, fps:speed};
    }
    return {cols, rows, fps, moods:mapping};
  }
  function preview() {
    clearTimeout(timer); frame = 0;
    context.clearRect(0, 0, canvas.width, canvas.height);
    let config;
    try {
      config = draft();
      $('spriteValidation').textContent = t('Preview ready. Select Save animations to keep your changes.', '预览已就绪。点击“保存动画”即可保留修改。');
      $('spriteApply').disabled = false;
    } catch (e) {
      $('spriteValidation').textContent = saveError(e);
      $('spriteApply').disabled = true;
      return;
    }
    const mood = config.moods[$('spriteMood').value];
    const width = image.naturalWidth / config.cols, height = image.naturalHeight / config.rows;
    const scale = Math.min(canvas.width / width, canvas.height / height);
    function draw() {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingEnabled = false;
      context.drawImage(image, (frame++ % mood.frames) * width, mood.row * height, width, height,
        (canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2, width * scale, height * scale);
      if (!document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        timer = setTimeout(draw, 1000 / mood.fps);
    }
    draw();
  }
  async function load() {
    const id = ++generation; clearTimeout(timer); image = null; $('spriteApply').disabled = true;
    context.clearRect(0, 0, canvas.width, canvas.height);
    imageStatus = loading;
    $('spriteValidation').textContent = loading;
    function failed() {
      if (id !== generation) return;
      imageStatus = loadError;
      $('spriteEditor').hidden = $('spriteGeom').hidden;
      $('spriteValidation').textContent = loadError;
      $('spriteApply').disabled = true;
    }
    try {
      const sp = await window.settingsAPI.spritePreview();
      if (id !== generation) return;
      $('spriteEditor').hidden = !sp;
      if (!sp) { image = null; return; }
      for (const k of ['cols', 'rows', 'fps']) $('sprite' + k[0].toUpperCase() + k.slice(1)).value = sp[k];
      moods.forEach((m, i) => {
        const value = sp.moods?.[m] || {row:Math.min(i, sp.rows - 1),frames:sp.cols};
        const f = fields.get(m); f.row.value = value.row + 1; f.frames.value = value.frames; f.fps.value = value.fps || sp.fps;
      });
      const next = new Image();
      next.onload = () => { if (id === generation) { image = next; preview(); } };
      next.onerror = failed;
      next.src = sp.url;
    } catch { failed(); }
  }
  $('spriteApply').onclick = async () => {
    try {
      const result = await window.settingsAPI.applySprite(draft());
      if (!result.ok) throw new Error(result.error);
      $('spriteValidation').textContent = t('Animations saved.', '动画已保存。');
    } catch (error) { $('spriteValidation').textContent = saveError(error); }
  };
  $('spriteReset').onclick = load;
  $('spriteMood').onchange = preview;
  for (const id of ['spriteCols', 'spriteRows', 'spriteFps']) $(id).addEventListener('input', preview);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else if (image) preview(); });
  window.addEventListener('sprite-metadata', load);
  window.addEventListener('pagehide', () => { ++generation; clearTimeout(timer); });
  load();
})();
