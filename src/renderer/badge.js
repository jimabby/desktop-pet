'use strict';
(() => {
  const badge = document.getElementById('quick-badge');
  const label = badge.querySelector('span');
  const zh = new URLSearchParams(location.search).get('lang') === 'zh-CN';
  window.petAPI.onBadge(({ count, working, errors, compact }) => {
    const n = count || errors || working;
    label.textContent = n ? n > 99 ? '99+' : n : '';
    const state = count ? 'waiting' : errors ? 'issue' : working ? 'busy' : 'idle';
    const titles = zh ? { waiting:'项待确认', issue:'项出错', busy:'项进行中', idle:'查看任务' }
      : { waiting:' waiting', issue:' errors', busy:' running', idle:'Show tasks' };
    badge.hidden = false;
    badge.dataset.state = state;
    badge.dataset.quiet = String(compact);
    badge.title = (n || '') + titles[state] + (compact ? zh ? ' · 仅角标' : ' · Badge only' : '');
    badge.setAttribute('aria-label', badge.title);
  });
  badge.addEventListener('click', () => window.petAPI.openQuick());
})();
