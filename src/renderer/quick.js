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
const projectFilter = el('#projectFilter');
projectFilter.setAttribute('aria-label',ui('Filter by project', '按项目筛选'));
let project = '', lastProjects = '';
projectFilter.onchange = () => {
  project = projectFilter.value;
  select(filter);
};
const brands = new Map([['chatgpt','GPT'],['claude','C'],['grok','Gr'],['gemini','Gem'],['deepseek','D']]);
const search = el('#query');
search.placeholder = ui('Find project or tool', '搜索项目或 AI 工具');
search.setAttribute('aria-label', search.placeholder);
search.addEventListener('input', () => {
  notice.textContent = '';
  list.scrollTop = 0;
  render();
});
window.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229 || e.target === projectFilter) return;
  if ((e.key === '/' && e.target !== search && !e.metaKey && !e.ctrlKey && !e.altKey) ||
      ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f')) {
    e.preventDefault();
    search.focus();
    search.select();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (!search.value && project) {
      projectFilter.value = '';
      projectFilter.onchange();
      return;
    }
    if (!search.value) { window.quick.choose('close'); return; }
    search.value = '';
    search.dispatchEvent(new Event('input'));
    search.focus();
  } else if (e.key === 'Enter' && e.target === search && search.value.trim()) {
    e.preventDefault();
    const matches = list.querySelectorAll('.row');
    // Never choose between similarly named projects on the user's behalf.
    if (matches.length === 1) matches[0].querySelector('.switch:not(:disabled)')?.click();
    else if (matches.length > 1) list.querySelector('.switch:not(:disabled)')?.focus();
  }
});
const identity = new WeakMap();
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
  const brand = r.source.toLowerCase();
  const icon = node('span','icon',action,brands.get(brand) || marks[r.status]);
  icon.ariaHidden = 'true';
  if (brands.has(brand)) icon.dataset.ai = brand;
  const copy = node('span','copy',action);
  node('strong','',copy,caption);
  const meta = node('small','',copy);
  meta.dataset.tool = [r.project ? r.source : '', r.hint].filter(Boolean).join(' · ');
  meta.dataset.status = r.status;
  meta.dataset.origin = r.status === 'detected' ? ({auto:ui('Project','网页项目'),
    group:ui('Tab group','标签组'),guest:r.project ? ui('Guest group','访客标签组') : ui('Guest','访客'),none:ui('Chat only','仅对话')})[r.projectSource] || '' : '';
  meta.dataset.time = String(r.until || r.since || 0);
  updateTime(meta);
  action.disabled = !r.jumpLabel;
  const shortLabel = zh && r.jumpLabel === '返回终端标签页' ? '回到终端页' : r.jumpLabel;
  const label = shortLabel ? shortLabel + ' ↗' : ui('No link', '无入口');
  node('span','action',action,label);
  action.title = [caption, r.project ? r.source : '', r.hint, titles[r.status], r.jumpLabel || label].filter(Boolean).join(' · ');
  const origin = { group:ui('Tab group','Chrome 标签组'), auto:ui('Detected project','自动识别的项目'),
    guest:r.project ? ui('Guest · Chrome tab group','访客 · Chrome 标签组') : ui('Guest · only while this tab stays open','访客 · 仅限当前打开的标签页'),
    manual:ui('Nickname','自定别名'), none:ui('No project detected','未识别到项目') }[r.projectSource];
  if (origin) action.title += ' · ' + origin;
  action.setAttribute('aria-label',action.title);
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
  let label = meta.dataset.origin || titles[status];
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
  const projects = [...new Set([...view.rows,...view.delayed].map(r => r.project).filter(Boolean))].sort();
  // Keep an emptied project selected. A late update must never silently
  // redirect Return to a different project while the user is typing.
  if (project && !projects.includes(project)) projects.push(project);
  const projectSignature = JSON.stringify(projects);
  if (lastProjects !== projectSignature) {
    lastProjects = projectSignature;
    projectFilter.replaceChildren();
    node('option','',projectFilter,ui('All projects','全部项目')).value = '';
    for (const name of projects) node('option','',projectFilter,name).value = name;
    projectFilter.value = project;
  }
  projectFilter.hidden = !project && projects.length < 2;
  const active = project ? view.rows.filter(r => r.project === project) : view.rows;
  const waiting = project ? view.delayed.filter(r => r.project === project) : view.delayed;
  const count = active.filter(r => r.status === 'confirm').length;
  const errors = active.filter(r => r.status === 'error').length;
  const working = active.filter(r => r.status === 'busy').length;
  const summary = zh ? [count+' 项待确认',working+' 项进行中'] :
    [count+' waiting',working+' running'];
  const paired = active.filter(r => r.status === 'detected' && r.projectSource).length;
  if (!count && !errors && !working && paired) {
    const scoped = active.filter(r => r.status === 'detected' && r.projectSource && r.project).length;
    summary.splice(0, 2, ui(paired+' tabs',paired+' 个对话'),ui(scoped+' grouped',scoped+' 个已归组'));
  }
  if (errors) summary.push(errors + ui(' errors',' 项出错'));
  el('#summary').textContent = summary.join(' · ');
  const counts = [active.length + (project ? 0 : view.more), count + errors, waiting.length];
  tabs.forEach((id, i) => {
    const tab = el('#' + id);
    tab.setAttribute('aria-pressed', String(id === filter));
    tab.textContent = names[i] + ' ' + counts[i];
    tab.setAttribute('aria-controls','list');
  });
  const eligible = filter === 'delayed' ? waiting : filter === 'attention'
    ? active.filter(r => r.status === 'confirm' || r.status === 'error') : active;
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = words.length ? eligible.filter(r => {
    const text = [r.project, r.source, r.hint].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  }) : eligible.slice(0, 8);
  const more = words.length ? 0 : counts[tabs.indexOf(filter)] - rows.length;
  if (words.length) el('#summary').textContent = zh ? '找到 ' + rows.length + ' 项任务' : rows.length + ' matches';
  el('#inbox').textContent = ui('All tasks','全部任务') + (more ? ' (+' + more + ')' : '') + ' →';
  compact.setAttribute('aria-pressed', String(view.compact));
  const sig = JSON.stringify([filter, project, !!waiting.length, !!words.length, rows]);
  if (sig === lastRows) return;
  lastRows = sig;
  const focused = document.activeElement;
  const current = focused.closest('.row');
  const pos = list.scrollTop;
  list.replaceChildren();
  let nextFocus;
  for (const r of rows) {
    const row = renderRow(r);
    identity.set(row, JSON.stringify([r.key, r.jumpId]));
    if (current && identity.get(row) === identity.get(current)) nextFocus = row.querySelector('.' + focused.className);
  }
  if (!rows.length) {
    const empty = words.length ? ui('No match in this tab. Esc clears the search.', '本栏没有匹配任务。按 Esc 清除搜索。') :
      filter === 'attention' ? ui('Nothing needs your attention.', '暂时没有需要处理的任务。') :
      filter === 'delayed' ? ui('No reminders snoozed.', '没有推迟的提醒。') :
      project && !waiting.length ? ui('No more tasks in this project. Choose All projects to switch.', '这个项目暂无任务，选「全部项目」可切换。') :
      waiting.length ? ui('Check Later for snoozed reminders.', '推迟的提醒在「稍后」里。') :
      ui('All caught up. Open All tasks to connect your tools.', '现在没有待办。可以在「全部任务」里连接工具。');
    node('p','empty',list,empty);
  }
  list.scrollTop = pos;
  if (current) (nextFocus || el('#' + filter)).focus({ preventScroll:true });
}
window.quick.listen(snapshot => { view = snapshot; render(); });
window.addEventListener('keydown', e => {
  if (e.target === projectFilter || e.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey || !['ArrowUp','ArrowDown'].includes(e.key)) return;
  const targets = Array.from(list.querySelectorAll('.row'), row => row.querySelector('button:not(:disabled)')).filter(Boolean);
  if (!targets.length) return;
  e.preventDefault();
  const index = targets.findIndex(btn => btn.closest('.row').contains(document.activeElement));
  const dir = e.key === 'ArrowDown' ? 1 : -1;
  const next = index === -1 ? (dir > 0 ? 0 : targets.length - 1) : (index + dir + targets.length) % targets.length;
  targets[next].focus();
});
