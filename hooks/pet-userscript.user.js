// ==UserScript==
// @name         Desktop Pet — ChatGPT, Claude, Gemini, Grok & DeepSeek
// @namespace    desktop-pet
// @version      1.3.0
// @description  Show local AI tasks and open the matching chat from Desktop Pet.
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @match        https://claude.ai/*
// @match        https://gemini.google.com/*
// @match        https://grok.com/*
// @match        https://chat.deepseek.com/*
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
 * only. A saved chat's canonical URL and explicit project label or nickname
 * go to Desktop Pet. No page/chat titles, messages, form values, query strings
 * or fragments are collected.
 * Use the userscript menu on a saved chat to set or remove its nickname.
 * If there is no recognizable stop button, use Mark working, then Mark done.
 * 在脚本管理器中安装，更新时保留下方端口和令牌。可在已保存的对话里通过
 * 脚本菜单设置本地别名。脚本优先使用别名，其次识别明确的项目名。
 * 桌宠收到的链接仅含站点和会话路径。
 * 若页面没有可识别的停止按钮，可在菜单手动标记生成中和回复完成。
 */
(function () {
  'use strict';

  const PORT = 7337; // pet Settings ▸ Advanced ▸ Connection shows the real one
  const TOKEN = ''; // REQUIRED — copy from pet Settings ▸ Advanced ▸ token
  const ENDPOINT = `http://127.0.0.1:${PORT}/state`;
  const host = location.hostname;
  const source = new Map([
    ['chatgpt.com', 'chatgpt'], ['chat.openai.com', 'chatgpt'],
    ['claude.ai', 'claude'], ['gemini.google.com', 'gemini'],
    ['grok.com', 'grok'], ['chat.deepseek.com', 'deepseek']
  ]).get(host);
  if (!source || location.protocol !== 'https:' || (location.port && location.port !== '443') ||
      window.top !== window) return;

  const zh = /^zh\b/i.test(navigator.language);
  const tab = crypto.randomUUID().slice(-12);
  const heartbeat = 8000, lease = 90000, resultTime = 5 * 60 * 1000;
  const uuid = '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})';
  const chatGPT = new RegExp('^/(?:g/g-[^/]+/)?c/' + uuid + '/?$', 'i');
  const claude = new RegExp('^/chat/' + uuid + '/?$', 'i');
  const grok = new RegExp('^/(c|chat)/' + uuid + '/?$');
  const deepseek = new RegExp('^/a/chat/s/' + uuid + '/?$');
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
    } else if (source === 'grok') {
      const match = grok.exec(path);
      if (!match) return null;
      id = match[2];
      prefix = '/' + match[1] + '/';
    } else if (source === 'deepseek') {
      id = deepseek.exec(path)?.[1];
      if (!id) return null;
      prefix = '/a/chat/s/';
    } else {
      const match = /^\/(u\/\d{1,2}\/)?app(?:\/([0-9a-f]{16}))?\/?$/i.exec(path);
      if (!match) return null;
      id = match[2];
      prefix = '/' + (match[1] || '') + 'app/';
    }
    const link = id ? 'https://' + host + prefix + id : '';
    return { key: link || path, link, short: id ? id.slice(-8) : tab.slice(-6) };
  }

  // BEGIN PROJECT DETECTION
  // Read explicit project labels only. Generic titles, workspace names,
  // GPT/Gem names, sidebar entries and conversation content are not projects.
  const headerRoots = ['header', '[role="banner"]', '#page-header'];
  const projectFields = ['[data-project-name]', '[data-testid="project-name"]',
    '[data-test-id="project-name"]', '[data-testid="project-title"]'];
  const projectLinks = ['a[href^="/project/"]', 'a[href^="/projects/"]',
    'a[href^="/g/g-p-"][href$="/project"]', 'a[href^="/g/g-p-"][href$="/project/"]',
    'a[href^="/u/"][href*="/project/"]', 'a[href^="/u/"][href*="/projects/"]'];
  const crumbs = ['[aria-label="breadcrumb" i]', '[aria-label="面包屑"]',
    '[data-testid="breadcrumb"]', '[data-testid="project-breadcrumb"]'];
  const projectSelector = [
    ...headerRoots.flatMap(root => [...projectFields, ...projectLinks].map(s => root + ' ' + s)),
    ...crumbs.flatMap(root => projectLinks.map(s => root + ' ' + s))
  ].join(',');
  const excluded = 'article,aside,form,[role="article"],[role="log"],[contenteditable],'+
    '[data-message-id],[data-message-author-role],[data-testid^="conversation-turn-"],'+
    '[hidden],[aria-hidden="true"],[inert]';
  const projectPath = /^\/g\/g-p-([a-z0-9]{6,64})(?:-[^/]+)?\/(?:project|c\/[a-f\d-]+)\/?$/i;
  let projectPage = location.pathname;
  let oldFields = new WeakMap();

  function fieldValue(node) {
    if (node.closest(excluded) || !node.getClientRects().length ||
        node.checkVisibility?.({visibilityProperty: true, opacityProperty: true}) === false) return '';
    const raw = node.getAttribute('data-project-name') || node.textContent || '';
    const value = raw.trim().replace(/[ \t]+/g, ' ');
    if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._+&()（）·'’-]{0,47}$/u.test(value) ||
        /^(?:projects?|new project|all projects|项目|所有项目|新建项目)$/i.test(value) ||
        (typeof TOKEN === 'string' && TOKEN && value.includes(TOKEN))) return '';
    return value;
  }
  // A URL change can precede the header update. Reject surviving or
  // ambiguous labels until they change or explicitly match this chat.
  function markProjectNavigation() {
    if (projectPage === location.pathname) return;
    projectPage = location.pathname;
    oldFields = new WeakMap();
    for (const node of document.querySelectorAll(projectSelector)) {
      oldFields.set(node, fieldValue(node));
    }
  }
  function detectedProject(r) {
    if (!r?.link) return '';
    markProjectNavigation();
    const scope = source === 'chatgpt' ? projectPath.exec(location.pathname)?.[1] : null;
    const chatId = r.link.split('/').pop();
    const labels = new Set();
    for (const node of document.querySelectorAll(projectSelector)) {
      const bound = node.closest('[data-chat-id],[data-conversation-id]');
      const id = bound && (bound.getAttribute('data-chat-id') || bound.getAttribute('data-conversation-id'));
      if (id && id !== chatId) continue;
      const href = node.closest('a[href]')?.getAttribute('href');
      let linked = false;
      if (href) {
        if (source === 'chatgpt') {
          const projectId = projectPath.exec(href)?.[1];
          if (!projectId || !/\/project\/?$/.test(href) || (scope && projectId !== scope)) continue;
          linked = projectId === scope;
        } else {
          const match = /^\/(u\/\d{1,2}\/)?projects?\/[a-z0-9_-]{6,64}\/?$/i.exec(href);
          if (!match || (match[1] && !location.pathname.startsWith('/' + match[1]))) continue;
        }
      }
      const name = fieldValue(node);
      if (!name || (!id && !linked && oldFields.get(node) === name)) continue;
      labels.add(name);
    }
    if (labels.size === 1) return labels.values().next().value;
    if (!scope) return '';
    // Display hint only. Neither the project ID nor its slug leaves this tab.
    // Never use this short code as the key for a switch or permission.
    let hint = 2166136261;
    for (const char of scope) hint = Math.imul(hint ^ char.charCodeAt(0), 16777619);
    return (zh ? '项目 #' : 'Project #') + (hint >>> 0).toString(16).padStart(8, '0');
  }
  // END PROJECT DETECTION

  const aliasKey = r => 'petAlias:' + r.link;
  function project(r) {
    const alias = r.link && GM_getValue(aliasKey(r), '');
    if (alias) return { project: alias, projectSource: 'manual' };
    const name = detectedProject(r);
    if (name) return { project: name, projectSource: 'auto' };
    return { project: (zh ? '对话 ' : 'Chat ') + r.short, projectSource: 'none' };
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
    const { project: label, projectSource } = project(task.route);
    const status = busy ? (zh ? '正在回复…' : 'Working…') : (zh ? '回复完成' : 'Done!');
    send(task, {
      event, mood: busy ? 'working' : 'happy', project: label, projectSource,
      text: label + ' · ' + status, ttl: busy ? lease : 15000,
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
  if (source === 'grok' || source === 'deepseek') {
    // Some composers use ARIA buttons. Match generation controls only,
    // never message text, SVG paths or generated CSS class names.
    for (const kind of ['button', '[role="button"]']) {
      for (const id of ['stop-generation', 'stop-generation-button', 'stop-generating',
        'stop-response-button', 'composer-stop-button', 'stop-streaming']) {
        selectors.push(kind + '[data-testid="' + id + '"]');
      }
      for (const label of ['Stop generation', 'Stop generating', 'Stop generating response',
        'Stop streaming', 'Stop response', 'Stop answering', '停止生成', '停止回答', '停止回复', '停止回覆']) {
        selectors.push(kind + '[aria-label="' + label + '" i]');
      }
      for (const label of ['Stop', '停止']) {
        selectors.push('form ' + kind + '[aria-label="' + label + '" i]',
          '[role="form"] ' + kind + '[aria-label="' + label + '" i]');
      }
    }
  }
  const selector = selectors.join(',');
  let matchedControl = null;
  function visibleButton(node) {
    const button = node.closest('button,[role="button"]') || node;
    if (button.closest('[hidden],[aria-hidden="true"],[aria-disabled="true"],[disabled]')) return null;
    return button.getClientRects().length ? button : null;
  }

  function stopButton() {
    // During streaming, recheck the same live control instead of repeatedly
    // running the full selector list over a growing conversation.
    if (matchedControl?.isConnected && matchedControl.matches(selector)) {
      const active = visibleButton(matchedControl);
      if (active) return active;
    }
    matchedControl = null;
    for (const node of document.querySelectorAll(selector)) {
      const button = visibleButton(node);
      if (button) {
        matchedControl = node;
        return button;
      }
    }
    return null;
  }

  let current = null, stale = null, suspended = false;
  // Retain saved results across in-page chat switches, independently of
  // the short celebration animation. Never recycle another chat's link.
  const recent = new Map();
  function resume(task) {
    clearTimeout(task.expiry);
    if (recent.get(task.route.link) === task) recent.delete(task.route.link);
  }
  function retire(task) {
    resume(task);
    if (task.phase !== 'idle') publish(task, 'idle');
  }
  function begin(r) {
    const previous = recent.get(r.link);
    if (previous) {
      resume(previous);
      previous.route = r;
      return previous;
    }
    return { route: r, session: `web:${host}:${tab}:${++serial}:${r.short}` };
  }

  function detach(keepSaved = false) {
    if (!current) return;
    if (!(keepSaved && current.phase === 'done' && current.route.link)) retire(current);
    current = null;
  }

  function finish(task) {
    task.button = null;
    task.manual = false;
    publish(task, 'done');
    if (task.route.link) {
      recent.set(task.route.link, task);
      if (recent.size > 32) retire(recent.values().next().value);
    }
    task.expiry = setTimeout(() => {
      if (task.phase === 'done') retire(task);
    }, task.route.link ? resultTime : 15000);
  }

  function check() {
    if (suspended) return;
    const r = route();
    if (!r) {
      projectPage = location.pathname;
      matchedControl = null;
      if (current?.button) stale = current.button;
      detach();
      return;
    }
    markProjectNavigation();
    const button = stopButton();
    if (button !== stale) stale = null;
    if (current && current.route.key !== r.key) {
      // A first prompt often starts on /new before the app assigns an ID.
      // Keep that turn only if its actual stop button survives the promotion.
      if (current.phase === 'busy' && !current.manual && !current.route.link && r.link &&
          button && button === current.button) {
        // A draft may reopen a recently completed chat. The old session
        // and its timeout must not survive alongside the promoted turn.
        const previous = recent.get(r.link);
        if (previous) retire(previous);
        current.route = r;
        publish(current, 'busy');
      } else {
        if (button && button === current.button) stale = button;
        detach(true);
      }
    }
    if (button && !stale) {
      current ??= begin(r);
      current.manual = false;
      current.button = button;
      current.missing = null;
      if (current.phase !== 'busy' || Date.now() - current.sent >= heartbeat) {
        resume(current);
        publish(current, 'busy');
      }
    } else if (current?.manual) {
      if (Date.now() - current.sent >= heartbeat) publish(current, 'busy');
    } else if (current?.phase === 'busy') {
      // Streaming controls briefly disappear when a page swaps DOM nodes.
      current.missing ??= Date.now();
      if (Date.now() - current.missing < 650) return;
      finish(current);
    }
  }

  // Manual status uses the same tab session, lease and queue. An actual
  // stop button always takes over. A menu click never ends an automatic turn.
  GM_registerMenuCommand(zh ? '桌宠 · 手动标记生成中' : 'Desktop Pet · Mark working', () => {
    if (suspended) return;
    check();
    const r = route();
    if (!r) return alert(zh ? '请先打开支持的对话。' : 'Open a supported chat first.');
    if (current?.phase === 'busy') return;
    current ??= begin(r);
    resume(current);
    current.manual = true;
    publish(current, 'busy');
  });
  GM_registerMenuCommand(zh ? '桌宠 · 手动标记回复完成' : 'Desktop Pet · Mark done', () => {
    if (suspended) return;
    check();
    if (current?.manual) finish(current);
  });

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
    attributeFilter: ['href', 'aria-label', 'aria-hidden', 'aria-disabled', 'disabled', 'hidden', 'role', 'data-testid', 'data-test-id']
  });
  setInterval(check, 1000);
  window.addEventListener('popstate', check);
  window.addEventListener('pagehide', () => {
    suspended = true;
    matchedControl = stale = null;
    detach();
    for (const task of recent.values()) retire(task);
  });
  window.addEventListener('pageshow', () => { suspended = false; check(); });
  check();
})();
