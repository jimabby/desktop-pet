// ==UserScript==
// @name         Desktop Pet — ChatGPT, Claude & Gemini bridge
// @namespace    desktop-pet
// @version      1.1.0
// @description  Show local AI tasks and open the matching chat from Desktop Pet.
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @match        https://claude.ai/*
// @match        https://gemini.google.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @connect      127.0.0.1
// ==/UserScript==

/*
 * Paste into Tampermonkey / Violentmonkey. Keep your existing PORT and TOKEN
 * from Settings > Advanced when updating. The manager can contact loopback
 * only. A saved chat's canonical URL and optional nickname go to Desktop Pet.
 * No titles, messages, form data, query strings or fragments are collected.
 * Use the userscript menu on a saved chat to set or remove its nickname.
 * 在脚本管理器中安装，更新时保留下方端口和令牌。可在已保存的对话里通过
 * 脚本菜单设置本地别名。桌宠收到的链接仅含站点和会话路径。
 */
(function () {
  'use strict';

  const PORT = 7337; // pet Settings ▸ Advanced ▸ Connection shows the real one
  const TOKEN = ''; // REQUIRED — copy from pet Settings ▸ Advanced ▸ token
  const ENDPOINT = `http://127.0.0.1:${PORT}/state`;
  const host = location.hostname;
  const source = new Map([
    ['chatgpt.com', 'chatgpt'], ['chat.openai.com', 'chatgpt'],
    ['claude.ai', 'claude'], ['gemini.google.com', 'gemini']
  ]).get(host);
  if (!source || location.protocol !== 'https:' || window.top !== window) return;

  const zh = /^zh\b/i.test(navigator.language);
  const tab = crypto.randomUUID().slice(-12);
  const heartbeat = 8000, lease = 90000, resultTime = 15000;
  const uuid = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
  const chatGPT = new RegExp('^/(?:g/g-[^/]+/)?c/' + uuid + '/?$', 'i');
  const claude = new RegExp('^/chat/' + uuid + '/?$', 'i');
  let serial = 0, lastWarning = -Infinity;

  // Only build links from recognized IDs. A project slug can contain a name,
  // so even custom GPT / project chats use the plain /c/<id> route.
  function route() {
    const path = location.pathname;
    let id, prefix;
    if (source === 'chatgpt') {
      id = chatGPT.exec(path)?.[1];
      prefix = '/c/';
      if (!id && path !== '/' && !/^\/g\/g-[^/]+(?:\/project)?\/?$/.test(path)) return null;
    } else if (source === 'claude') {
      id = claude.exec(path)?.[1];
      prefix = '/chat/';
      if (!id && path !== '/' && !/^\/new\/?$/.test(path)) return null;
    } else {
      const match = /^\/(u\/\d{1,2}\/)?app(?:\/([0-9a-f]{16}))?\/?$/i.exec(path);
      if (!match) return null;
      id = match[2];
      prefix = '/' + (match[1] || '') + 'app/';
    }
    const link = id ? 'https://' + host + prefix + id : '';
    return { key: link || path, link, short: id ? id.slice(-8) : tab.slice(-6) };
  }

  const aliasKey = r => 'petAlias:' + r.link;
  function project(r) {
    return (r.link && GM_getValue(aliasKey(r), '')) ||
      (zh ? '对话 ' : 'Chat ') + r.short;
  }

  function warn() {
    if (Date.now() - lastWarning < 60000) return;
    lastWarning = Date.now();
    console.warn(zh ? '[Desktop Pet] 请检查桌宠、端口和令牌。' :
      '[Desktop Pet] Check that the pet is running and the port and token match.');
  }

  // Serialize each session's messages. A delayed heartbeat must never land
  // after a completion or clear a newer task in another tab.
  function send(task, state) {
    if (!TOKEN) return warn();
    if (task.sending) { task.next = state; return; }
    task.sending = true;
    function settled(response) {
      if (!(response?.status >= 200 && response.status < 300)) warn();
      task.sending = false;
      const next = task.next;
      task.next = null;
      if (next) send(task, next);
    }
    try {
      GM_xmlhttpRequest({
        method: 'POST', url: ENDPOINT, anonymous: true, redirect: 'error', timeout: 4000,
        headers: { 'Content-Type': 'application/json', 'X-Pet-Token': TOKEN },
        data: JSON.stringify({ source, session: task.session, ...state }),
        onload: settled, onerror: settled, ontimeout: settled, onabort: settled
      });
    } catch { settled(); }
  }

  function publish(task, event) {
    task.phase = event;
    task.sent = Date.now();
    if (event === 'idle') return send(task, { event, mood: 'idle' });
    const busy = event === 'busy', { link } = task.route;
    const label = project(task.route);
    const status = busy ? (zh ? '正在回复…' : 'Working…') : (zh ? '回复完成' : 'Done!');
    send(task, {
      event, mood: busy ? 'working' : 'happy', project: label,
      text: label + ' · ' + status, ttl: busy ? lease : resultTime,
      ...(link ? { link, linkText: zh ? '返回对话' : 'Open chat' } : {})
    });
  }

  const selectors = [
    '[data-testid="stop-button"]', '[data-testid="stop-response"]', '[data-test-id="stop-button"]',
    'button[aria-label*="Stop streaming" i]', 'button[aria-label*="Stop generating" i]',
    'button[aria-label*="Stop response" i]', 'button[aria-label*="Stop generating response" i]',
    'button[aria-label*="停止生成"]', 'button[aria-label*="停止回答"]',
    'button[aria-label*="停止回复"]', 'button[aria-label*="停止回覆"]',
    'form button[aria-label="Stop" i]', 'form button[aria-label="停止"]'
  ];
  if (source === 'gemini') selectors.push('button mat-icon[data-mat-icon-name="stop"]');
  const selector = selectors.join(',');
  function stopButton() {
    for (const node of document.querySelectorAll(selector)) {
      const button = node.closest('button') || node;
      if (!button.closest('[hidden],[aria-hidden="true"]') && button.getClientRects().length) return button;
    }
    return null;
  }

  let current = null, stale = null, suspended = false;
  function detach() {
    if (current?.phase === 'busy') publish(current, 'idle');
    current = null;
  }

  function check() {
    if (suspended) return;
    const r = route();
    const button = stopButton();
    if (button !== stale) stale = null;
    if (current && current.route.key !== r?.key) {
      // A first prompt often starts on /new before the app assigns an ID.
      // Keep that turn only if its actual stop button survives the promotion.
      if (current.phase === 'busy' && !current.route.link && r?.link &&
          button && button === current.button) {
        current.route = r;
        publish(current, 'busy');
      } else {
        if (button && button === current.button) stale = button;
        detach();
      }
    }
    if (!r || stale) return;
    if (button) {
      if (!current) {
        current = { route: r, session: `web:${host}:${tab}:${++serial}:${r.short}` };
      }
      current.button = button;
      current.missing = null;
      if (current.phase !== 'busy' || Date.now() - current.sent >= heartbeat) {
        clearTimeout(current.expiry);
        publish(current, 'busy');
      }
    } else if (current?.phase === 'busy') {
      // Streaming controls briefly disappear when a page swaps DOM nodes.
      current.missing ??= Date.now();
      if (Date.now() - current.missing < 650) return;
      const finished = current;
      finished.button = null;
      publish(finished, 'done');
      finished.expiry = setTimeout(() => {
        if (finished.phase === 'done') publish(finished, 'idle');
      }, resultTime);
    }
  }

  GM_registerMenuCommand(zh ? '桌宠 · 设置此对话的项目别名' : 'Desktop Pet · Name this chat', () => {
    const r = route();
    if (!r?.link) return alert(zh ? '保存对话后再设置别名。' : 'Save a chat before naming it.');
    const key = aliasKey(r);
    const value = prompt(zh ? '项目别名会显示在桌宠里。留空可清除。' :
      'Project nickname shown on Desktop Pet. Leave blank to clear.', GM_getValue(key, ''));
    if (value === null || route()?.key !== r.key) return;
    const name = value.trim();
    if (!name) GM_deleteValue(key);
    else if (/^[\p{L}\p{N} _.-]{1,24}$/u.test(name) && !(TOKEN && name.includes(TOKEN))) GM_setValue(key, name);
    else return alert(zh ? '请用 1 至 24 个字母、汉字、数字、空格或 . _ -' :
      'Use 1–24 letters, numbers, spaces or . _ -');
    if (current?.phase === 'busy' && current.route.key === r.key) publish(current, 'busy');
  });

  // Coalesce changes during token streaming. Polling also catches pushState
  // navigation and renews busy sessions when the DOM stays unchanged.
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; check(); }, 120);
  });
  observer.observe(document.body, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-label', 'aria-hidden', 'hidden', 'data-testid', 'data-test-id']
  });
  setInterval(check, 1000);
  window.addEventListener('popstate', check);
  window.addEventListener('pagehide', () => { suspended = true; detach(); });
  window.addEventListener('pageshow', () => { suspended = false; check(); });
  check();
})();
