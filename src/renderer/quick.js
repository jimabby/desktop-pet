'use strict';
const zh = new URLSearchParams(location.search).get('lang') === 'zh-CN';
document.documentElement.lang = zh ? 'zh-CN' : 'en';
const ui = (a,b) => zh ? b : a;
const el = s => document.querySelector(s);
const titles = zh ? { confirm:'待确认', error:'出错', busy:'进行中', done:'已完成', detected:'已发现' }
  : { confirm:'Waiting', error:'Error', busy:'Working', done:'Done', detected:'Detected' };
const marks = { confirm:'!', error:'×', busy:'···', done:'✓', detected:'◎' };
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
  node('small','',copy,[r.project ? r.source : '', titles[r.status]].filter(Boolean).join(' · '));
  action.disabled = !r.jumpLabel;
  const shortLabel = zh && r.jumpLabel === '返回终端标签页' ? '回到终端页' : r.jumpLabel;
  const label = shortLabel ? shortLabel + ' ↗' : ui('No link', '无入口');
  node('span','action',action,label);
  action.title = caption + ' · ' + (r.jumpLabel || label);
  if (r.status === 'confirm') {
    const later = button(row,'later','later',r,ui('Later','稍后提醒'));
    later.title = ui('Remind me in 5 minutes', '5 分钟后提醒我');
    later.ariaLabel = caption + ' · ' + later.title;
  }
  return row;
}
let lastRows = '';
window.quick.listen(view => {
  const summary = zh ? [view.count+' 项待确认',view.working+' 项进行中'] :
    [view.count+' waiting',view.working+' running'];
  if (view.errors) summary.push(view.errors + ui(' errors',' 项出错'));
  el('#summary').textContent = summary.join(' · ');
  el('#inbox').textContent = ui('All tasks','全部任务') + (view.more ? ' (+' + view.more + ')' : '') + ' →';
  compact.setAttribute('aria-pressed', String(view.compact));
  const sig = JSON.stringify(view.rows);
  if (sig === lastRows) return;
  lastRows = sig;
  const focused = document.activeElement;
  const current = focused.closest('.row');
  const pos = list.scrollTop;
  list.replaceChildren();
  let nextFocus;
  for (const r of view.rows) {
    const row = renderRow(r);
    row.dataset.item = JSON.stringify([r.key, r.jumpId]);
    if (current && row.dataset.item === current.dataset.item) nextFocus = row.querySelector('.' + focused.className);
  }
  if (!view.rows.length) node('p','empty',list,ui('All caught up. Open All tasks to connect your tools.', '现在没有待办。可以在「全部任务」里连接工具。'));
  list.scrollTop = pos;
  if (current) (nextFocus || el('#inbox')).focus({ preventScroll:true });
});
