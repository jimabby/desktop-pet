'use strict';
const zh = new URLSearchParams(location.search).get('lang') === 'zh-CN';
document.documentElement.lang = zh ? 'zh-CN' : 'en';
const ui = (a,b) => zh ? b : a;
const el = s => document.querySelector(s);
const titles = zh ? { confirm:'待确认', error:'出错', busy:'进行中', done:'已完成', detected:'已发现' }
  : { confirm:'Waiting', error:'Error', busy:'Working', done:'Done', detected:'Detected' };
const marks = { delayed:'◷', confirm:'!', error:'×', busy:'···', done:'✓', detected:'◎' };
const heading = el('h1'), list = el('#list'), compact = el('#compact'), notice = el('#alert');
heading.textContent = ui('Task switcher', '任务随身看');
el('#close').ariaLabel = ui('Close', '关闭');
compact.textContent = ui('Badge only', '仅角标提醒');
compact.title = ui('Silence task bubbles, chimes and system alerts', '关闭任务气泡、提示音和系统提醒，保留角标');
for (const action of ['inbox','compact','close']) {
  el('#' + action).onclick = () => window.quick.choose(action);
}
window.addEventListener('keydown', e => {
  if (e.key === 'Escape') window.quick.choose('close');
});
function node(tag, name, parent, value) {
  const n = document.createElement(tag);
  n.className = name;
  if (value) n.textContent = value;
  parent.append(n);
  return n;
}
function button(parent, name, action, row, text) {
  const btn = node('button', name, parent, text);
  btn.onclick = async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    notice.textContent = '';
    try {
      const error = await window.quick.choose(action, row.key, row.jumpId);
      if (error) notice.textContent = error;
    } catch { notice.textContent = ui('Reopen tasks to retry.', '请重新打开任务列表再试。'); }
    finally { btn.disabled = false; }
  };
  return btn;
}
function renderRow(r) {
  const row = node('div','row ' + r.status,list);
  const action = button(row,'switch','jump',r);
  const caption = r.project || r.source;
  node('span','icon',action,marks[r.status]).ariaHidden = 'true';
  const copy = node('span','copy',action);
  node('strong','',copy,caption);
  const meta = node('small','',copy);
  meta.dataset.tool = r.project ? r.source : '';
  meta.dataset.status = r.status;
  meta.dataset.time = String(r.until || r.since || 0);
  updateTime(meta);
  action.disabled = !r.jumpLabel;
  const shortLabel = zh && r.jumpLabel === '返回终端标签页' ? '回到终端页' : r.jumpLabel;
  const label = shortLabel ? shortLabel + ' ↗' : ui('No link', '无入口');
  node('span','action',action,label);
  action.title = caption + ' · ' + (r.jumpLabel || label);
  if (r.status === 'delayed') {
    const wake = button(row, 'later', 'wake', r, ui('Resume','恢复提醒'));
    wake.ariaLabel = caption + ' · ' + wake.textContent;
  }
  if (r.status === 'confirm') {
    const later = button(row,'later','later',r,ui('Later','稍后提醒'));
    later.title = ui('Remind me in 5 minutes', '5 分钟后提醒我');
    later.ariaLabel = caption + ' · ' + later.title;
  }
  return row;
}
function updateTime(meta) {
  const { tool, status, time } = meta.dataset;
  const minutes = (Date.now() - Number(time)) / 60000;
  let label = titles[status];
  if (status === 'delayed') {
    const m = Math.max(1, Math.ceil(-minutes));
    label = zh ? m + ' 分钟后提醒' : 'In ' + m + ' min';
  } else if (time !== '0' && minutes >= 1 && ['confirm','busy'].includes(status)) {
    const m = Math.floor(minutes);
    label += ' ' + (m >= 60 ? Math.floor(m / 60) + ui('h ', '小时 ') : '') + m % 60 + ui('m','分钟');
  }
  meta.textContent = [tool, label].filter(Boolean).join(status === 'delayed' ? '\n' : ' · ');
}
// Only this short-lived panel needs a clock. Never rescan processes on a timer.
setInterval(() => list.querySelectorAll('small').forEach(updateTime), 15000);
const tabs = ['all','attention','delayed'];
const names = zh ? ['近期任务','待处理','稍后'] : ['Recent','Needs you','Later'];
let view, filter = 'all', lastRows = '';
function select(id) {
  filter = id;
  list.scrollTop = 0;
  notice.textContent = '';
  render();
}
for (const id of tabs) el('#' + id).onclick = () => select(id);
function render() {
  if (!view) return;
  const summary = zh ? [view.count+' 项待确认',view.working+' 项进行中'] :
    [view.count+' waiting',view.working+' running'];
  if (view.errors) summary.push(view.errors + ui(' errors',' 项出错'));
  el('#summary').textContent = summary.join(' · ');
  const needs = view.count + view.errors;
  const counts = [view.rows.length + view.more, needs, view.delayedCount];
  tabs.forEach((id, i) => {
    const tab = el('#' + id);
    tab.setAttribute('aria-pressed', String(id === filter));
    tab.textContent = names[i] + ' ' + counts[i];
    tab.setAttribute('aria-controls','list');
  });
  const rows = filter === 'delayed' ? view.delayed : filter === 'attention'
    ? view.rows.filter(r => r.status === 'confirm' || r.status === 'error') : view.rows;
  const more = counts[tabs.indexOf(filter)] - rows.length;
  el('#inbox').textContent = ui('All tasks','全部任务') + (more ? ' (+' + more + ')' : '') + ' →';
  compact.setAttribute('aria-pressed', String(view.compact));
  const sig = JSON.stringify([filter, rows]);
  if (sig === lastRows) return;
  lastRows = sig;
  const focused = document.activeElement;
  const current = focused.closest('.row');
  const pos = list.scrollTop;
  list.replaceChildren();
  let nextFocus;
  for (const r of rows) {
    const row = renderRow(r);
    row.dataset.item = JSON.stringify([r.key, r.jumpId]);
    if (current && row.dataset.item === current.dataset.item) nextFocus = row.querySelector('.' + focused.className);
  }
  if (!rows.length) {
    const empty = filter === 'attention' ? ui('Nothing needs your attention.', '暂时没有需要处理的任务。') :
      filter === 'delayed' ? ui('No reminders snoozed.', '没有推迟的提醒。') :
      view.delayedCount ? ui('Check Later for snoozed reminders.', '推迟的提醒在「稍后」里。') :
      ui('All caught up. Open All tasks to connect your tools.', '现在没有待办。可以在「全部任务」里连接工具。');
    node('p','empty',list,empty);
  }
  list.scrollTop = pos;
  if (current) (nextFocus || el('#' + filter)).focus({ preventScroll:true });
}
window.quick.listen(snapshot => { view = snapshot; render(); });
window.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowUp','ArrowDown'].includes(e.key)) return;
  const targets = Array.from(list.querySelectorAll('.row'), row => row.querySelector('button:not(:disabled)')).filter(Boolean);
  if (!targets.length) return;
  e.preventDefault();
  const index = targets.findIndex(btn => btn.closest('.row').contains(document.activeElement));
  const dir = e.key === 'ArrowDown' ? 1 : -1;
  const next = index === -1 ? (dir > 0 ? 0 : targets.length - 1) : (index + dir + targets.length) % targets.length;
  targets[next].focus();
});
