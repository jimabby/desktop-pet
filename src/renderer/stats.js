'use strict';

// The activity window. Everything it shows is data main already collects for
// the tray submenus — this just renders it as something you can actually read.
//
// All text here (assistant names, event messages) originates from whatever
// POSTed to the control server, so it is built with textContent and never
// interpolated into markup.

const $ = (id) => document.getElementById(id);
const EVENT_ICON = { confirm: '👀', error: '⚠️', done: '✅' };
// Shared with the companion panels. Keep protocol values, user messages and
// assistant names intact, translating only the application's own defaults.
const activityLocale = (() => {
  const zh = /^zh/i.test((new URLSearchParams(location.search).get('lang') || navigator.language));
  const t = (en, cn) => zh ? cn : en;
  const locale = t('en-US', 'zh-CN');
  const defaults = {
    confirm: ['needs you to confirm', '需要你确认'],
    done: ['finished a task', '完成了一项任务'],
    error: ['hit an error', '遇到了错误']
  };
  // Integration labels are user-supplied. Never use a raw path, URL, or
  // credential as a window title, session name or reminder preview.
  function safeLabel(value, fallback = '') {
    if (typeof value !== 'string') return fallback;
    const s = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
    if (!s || /[\\/]|(?:mailto|file|data|javascript|tel|ssh):|\bwww\.|\b[\w-]+\.(?:com|net|org|dev|app|io|ai|cn)\b/i.test(s)) return fallback;
    if (/\b(?:bearer|password|token|secret|api[-_ ]?key)\b|\b(?:sk-|gh[pousr]_)\S+|[A-Za-z0-9_=-]{32,}/i.test(s)) return fallback;
    return s;
  }
  function eventText(kind, text) {
    const pair = defaults[kind];
    const fallback = Array.isArray(pair) ? t(...pair) : '';
    return Array.isArray(pair) && pair.includes(text) ? fallback : safeLabel(text, fallback);
  }
  document.documentElement.lang = t('en', 'zh-CN');
  document.title = t('Companion center', '伙伴中心');
  document.querySelector('nav').setAttribute('aria-label', document.title);
  if (zh) {
    for (const el of document.querySelectorAll('[data-zh]')) el.textContent = el.dataset.zh;
  }
  function sourceName(source) {
    if (source === 'setup-check') return t(source, '连接测试');
    return safeLabel(source, t('AI', '助手'));
  }
  return { zh, t, locale, eventText, sourceName, safeLabel };
})();
const { t: activityText, locale: activityLanguage } = activityLocale;
const weekday = new Intl.DateTimeFormat(activityLanguage, { weekday: 'short' });
const relativeTime = new Intl.RelativeTimeFormat(activityLanguage, { style: 'short' });

function timeSince(at) {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 60) return relativeTime.format(-seconds, 'second');
  if (seconds < 3600) return relativeTime.format(-Math.floor(seconds / 60), 'minute');
  if (seconds < 86400) return relativeTime.format(-Math.floor(seconds / 3600), 'hour');
  return relativeTime.format(-Math.floor(seconds / 86400), 'day');
}

function fmtDur(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return activityText(`${s}s`, `${s}秒`);
  const m = Math.floor(s / 60);
  if (m < 60) return activityText(`${m}m`, `${m}分钟`);
  const hours = Math.floor(m / 60);
  return activityText(`${hours}h ${m % 60}m`, `${hours}小时${m % 60}分`);
}

function renderChart(days) {
  const chart = $('chart');
  chart.replaceChildren();
  // Scale to the busiest day so a quiet week still reads as a shape, with a
  // floor of 1 so a week of zeroes doesn't divide by zero.
  const peak = Math.max(1, ...days.map((d) => d.tasks));
  const today = days.length ? days[days.length - 1].date : '';

  days.forEach((d) => {
    const col = document.createElement('div');
    col.className = 'day' + (d.date === today ? ' today' : '');
    col.title = activityText(
      `${d.date}: ${d.tasks} task${d.tasks === 1 ? '' : 's'}, ${fmtDur(d.activeMs)} active`,
      `${d.date}，完成 ${d.tasks} 项任务，工作 ${fmtDur(d.activeMs)}`
    );

    const n = document.createElement('div');
    n.className = 'n';
    n.textContent = d.tasks ? String(d.tasks) : '';

    const wrap = document.createElement('div');
    wrap.className = 'bar-wrap';
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.style.height = `${Math.round((d.tasks / peak) * 100)}%`;
    wrap.appendChild(bar);

    const label = document.createElement('div');
    label.className = 'd';
    // A calendar date must use local time, even west of UTC.
    const day = new Date(d.date + 'T12:00:00');
    label.textContent = Number.isNaN(day.getTime()) ? d.date : weekday.format(day);

    col.append(n, wrap, label);
    chart.appendChild(col);
  });
}

function renderPerAi(rows) {
  const host = $('per-ai');
  host.replaceChildren();
  if (!rows.length) {
    const p = document.createElement('div');
    p.className = 'empty';
    p.textContent = activityText('No activity yet today.', '今天还没有活动记录。');
    host.appendChild(p);
    return;
  }

  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  [
    [activityText('Assistant', '助手'), ''],
    [activityText('Done', '已完成'), 'num'],
    [activityText('Active', '工作时长'), 'num'],
    [activityText('Confirms', '确认请求'), 'num'],
    [activityText('Errors', '错误'), 'num']
  ].forEach(([text, cls]) => {
    const th = document.createElement('th');
    if (cls) th.className = cls;
    th.textContent = text;
    hr.appendChild(th);
  });
  thead.appendChild(hr);

  const tbody = document.createElement('tbody');
  rows.forEach((r) => {
    const tr = document.createElement('tr');
    const cells = [
      [activityLocale.sourceName(r.name), ''],
      [String(r.tasks), 'num'],
      [fmtDur(r.activeMs), 'num'],
      [String(r.confirms), 'num'],
      [String(r.errors), 'num']
    ];
    cells.forEach(([text, cls]) => {
      const td = document.createElement('td');
      if (cls) td.className = cls;
      td.textContent = text;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  table.append(thead, tbody);
  host.appendChild(table);
}

function renderEvents(events) {
  const list = $('events');
  list.replaceChildren();
  if (!events.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = activityText('Nothing yet.', '暂无动态。');
    list.appendChild(li);
    return;
  }
  events.forEach((e) => {
    const li = document.createElement('li');
    const who = document.createElement('span');
    who.className = 'who';
    const name = activityLocale.sourceName(e.source && e.name);
    who.textContent = `${EVENT_ICON[e.kind] || '•'} ${name}`;
    const what = document.createElement('span');
    what.className = 'what';
    what.textContent = activityLocale.eventText(e.kind, e.text);
    what.title = what.textContent;
    const ago = document.createElement('span');
    ago.className = 'ago';
    ago.textContent = timeSince(e.at);
    li.append(who, what, ago);
    list.appendChild(li);
  });
}

function render(data) {
  if (!data) return;
  $('week-tasks').textContent = String(data.totals.tasks);
  $('week-active').textContent = fmtDur(data.totals.activeMs);
  $('lifetime').textContent = String(data.lifetimeTasks);
  renderChart(data.days);
  renderPerAi(data.perAi);
  renderEvents(data.events);
}

window.statsAPI.onActivity(render);

window.statsAPI.get().then(render).catch(() => {
  $('companion-status').textContent = activityText(
    'Activity could not be loaded. Retrying…', '暂时无法加载活动记录，正在重试…'
  );
});

window.addEventListener('activity-refresh', e => render(e.detail));
