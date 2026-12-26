'use strict';

// Run the real switcher with a small DOM and a frozen clock. No Electron or IPC.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { queue } = require('./src/quick-tasks');
const read = file => fs.readFileSync(require.resolve('./src/renderer/' + file), 'utf8');
const html = read('quick.html'), script = read('quick.js');
const now = 100000;

function harness(lang) {
  let push, tick;
  const calls = [], keys = [], controls = new Map();
  const document = {};
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.attrs = {};
      this.dataset = {};
      this.className = this.value = this.text = '';
    }
    set textContent(s) { this.text = s; this.replaceChildren(); }
    get textContent() { return this.text + this.children.map(c => c.textContent).join(''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener(type, fn) { this['on' + type] = fn; }
    dispatchEvent(event) { this['on' + event.type](event); }
    append(child) { child.parent = this; this.children.push(child); }
    replaceChildren() { this.children = []; }
    matches(s) {
      if (s.endsWith(':not(:disabled)')) return !this.disabled && this.matches(s.split(':')[0]);
      return s.startsWith('.') ? this.className.split(' ').includes(s.slice(1)) : s === this.tag;
    }
    querySelectorAll(s) {
      return this.children.flatMap(c => (c.matches(s) ? [c] : []).concat(c.querySelectorAll(s)));
    }
    querySelector(s) { return this.querySelectorAll(s)[0]; }
    closest(s) { return this.matches(s) ? this : this.parent?.closest(s); }
    contains(node) { return node === this || this.children.some(c => c.contains(node)); }
    focus() { document.activeElement = this; }
    select() {}
    click() { if (!this.disabled) return this.onclick(); }
  }
  for (const [, tag, attrs] of html.matchAll(/<(\w+)\b([^>]*)>/g)) {
    const id = attrs.match(/\bid="([^"]+)"/)?.[1];
    if (id || tag === 'h1') controls.set(id ? '#' + id : tag, new Element(tag));
  }
  Object.assign(document, { documentElement: {}, activeElement: new Element('body'),
    createElement: tag => new Element(tag), querySelector: s => controls.get(s) });
  const window = {
    addEventListener: (type, fn) => { if (type === 'keydown') keys.push(fn); },
    quick: { listen(fn) { push = fn; }, async choose(...args) { calls.push(args); } }
  };
  vm.runInNewContext(script, {
    document, window, Event, URLSearchParams, location: { search: '?lang=' + lang },
    Date: class extends Date { static now() { return now; } }, setInterval: fn => { tick = fn; }
  }, { filename: 'quick.js' });
  function key(key, options = {}) {
    const e = { key, target: document.activeElement, preventDefault() { this.prevented = true; }, ...options };
    keys.forEach(fn => fn(e));
    return e.prevented;
  }
  return { document, key, push, tick, calls, get: id => controls.get('#' + id) };
}

function snapshot() {
  let n = 0;
  const task = (project, source, status, hint = '') => ({
    key: 'row-' + ++n, jumpId: n + 10, project, source, status, hint,
    canJump: true, jumpLabel: 'Open', startedAt: now, updatedAt: now, at: now
  });
  const later = project => ({ ...task(project, 'Gemini', 'confirm'), snoozedUntil: now + 60000 });
  return queue({
    sessions: [
      task('Demo', 'ChatGPT', 'busy', 'Terminal 012'), task('Demo', 'ChatGPT', 'busy', 'iTerm 004'),
      task('Demo', 'Claude', 'error', '#abcdef'), task('Demo', 'DeepSeek', 'done'),
      task('Demo', 'Gemini', 'detected'), task('Demo Lab', 'Claude', 'error'),
      task('Demo Lab', 'ChatGPT', 'busy')
    ],
    prompts: [task('Demo', 'Grok', 'confirm'), task('Demo Lab', 'Grok', 'confirm'),
      later('Demo'), later('Demo Lab'), later('休息室')]
  }, now, Infinity);
}

async function test(lang) {
  const { document, key, push, tick, calls, get } = harness(lang);
  const view = snapshot(), picker = get('projectFilter'), query = get('query');
  const rows = () => get('list').querySelectorAll('.row');
  const counts = () => ['all', 'attention', 'delayed'].map(id => Number(get(id).textContent.match(/\d+/)[0]));
  const type = value => { query.value = value; query.dispatchEvent(new Event('input')); };
  const pick = value => { picker.value = value; picker.onchange(); };
  const command = (action, row) => [action, row.key, row.jumpId];
  push(view);
  assert.equal(picker.tag, 'select');
  assert.deepEqual(picker.children.map(c => c.value).sort(), ['', 'Demo', 'Demo Lab', '休息室']);
  assert.equal(rows().length, 8);
  assert.deepEqual(counts(), [9, 4, 3]);
  picker.focus();
  assert(!key('ArrowDown'), 'Keep native select navigation');
  pick('Demo');
  assert.deepEqual(counts(), [6, 2, 1]);
  assert.deepEqual(get('summary').textContent.match(/\d+/g), ['1', '2', '1']);
  for (const name of ['ChatGPT', 'Claude', 'Grok', 'DeepSeek', 'Gemini']) {
    const row = rows().find(r => r.textContent.includes(name));
    assert.equal(row.querySelector('.icon').dataset.ai, name.toLowerCase());
    assert(row.querySelector('.switch').attrs['aria-label'].includes(name));
  }
  get('attention').click();
  assert.equal(rows().length, 2);
  await get('list').querySelector('.later').click();
  assert.deepEqual(calls.pop(), command('later', view.rows.find(r => r.project === 'Demo' && r.status === 'confirm')));
  get('delayed').click();
  pick('休息室');
  assert.deepEqual(counts(), [0, 0, 1]);
  await get('list').querySelector('.later').click();
  assert.deepEqual(calls.pop(), command('wake', view.delayed.find(r => r.project === '休息室')));
  pick('Demo');
  get('all').click();
  get('all').focus();
  key('/');
  assert.equal(document.activeElement, query);
  type('Lab');
  assert.equal(rows().length, 0, 'Search must stay in the selected project');
  type(' Demo CHATGPT ');
  tick();
  assert.equal(rows().length, 2);
  key('Enter');
  assert.equal(calls.length, 0, 'Ambiguous Enter must not choose a window');
  key('ArrowDown');
  assert.equal(document.activeElement, rows()[1].querySelector('.switch'));
  for (const hint of ['Terminal 012', 'iTerm 004']) {
    const item = view.rows.find(r => r.hint === hint);
    const row = rows().find(r => r.textContent.includes(hint));
    assert(row.querySelector('.switch').attrs['aria-label'].includes(hint));
    await row.querySelector('.switch').click();
    assert.deepEqual(calls.pop(), command('jump', item));
  }
  key('f', { metaKey: true });
  type('#abcdef');
  key('Enter', { isComposing: true });
  assert.equal(calls.length, 0);
  key('Enter');
  assert.deepEqual(calls.pop(), command('jump', view.rows.find(r => r.hint === '#abcdef')));

  // Removing the project mid-search must not send Return to another Claude.
  type('Claude');
  push({ ...view, rows: view.rows.filter(r => r.project === 'Demo Lab'), delayed: [] });
  assert.equal(picker.value, 'Demo');
  assert.deepEqual(counts(), [0, 0, 0]);
  key('Enter');
  assert.equal(calls.length, 0);
  key('Escape');
  assert.equal(query.value, '');
  push({ ...view, rows: [], delayed: [] });
  const message = get('list').textContent;
  key('Escape');
  assert.equal(picker.value, '');
  assert(picker.hidden);
  assert.notEqual(get('list').textContent, message, 'All-projects view still points to a hidden picker');
  push(view);
  assert.deepEqual(counts(), [9, 4, 3]);
  key('Escape');
  assert.deepEqual(calls.pop(), ['close']);
  console.log('PASS quick panel', lang, 'project scope, duplicate AI targets, shortcuts and refresh');
}

test('en').then(() => test('zh-CN')).catch(err => { console.error(err); process.exitCode = 1; });
