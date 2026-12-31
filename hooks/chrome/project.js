'use strict';

// The isolated content script never receives an app token or a destination.
// Keep this detector in sync with the standalone userscript.
(() => {
  const zh = /^zh\b/i.test(chrome.i18n?.getUILanguage?.() || navigator.language);
  const source = location.hostname === 'chatgpt.com' || location.hostname === 'chat.openai.com' ? 'chatgpt' : '';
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
  // Only presence and visibility of controls. Never read their values,
  // accessible names, titles, message text or challenge contents.
  function accessKind() {
    const shown = selector => {
      const node = document.querySelector?.(selector);
      return !!node?.getClientRects().length && !node.closest('[hidden],[inert],[aria-hidden="true"]') &&
        node.checkVisibility?.({visibilityProperty:true,opacityProperty:true}) !== false;
    };
    if (PetChats.gated(location.href) ||
        shown('#challenge-form,#challenge-running,#challenge-stage,[data-testid="login-form"],form input[type="password"],input[autocomplete="one-time-code"],iframe[src*="challenges.cloudflare.com/"]')) return 'blocked';
    if (shown('#prompt-textarea,rich-textarea [contenteditable="true"],[data-testid="chat-input"],[data-testid="chat-input-box"],main textarea:not([disabled]),form textarea:not([disabled]),[role="textbox"][contenteditable="true"],.ProseMirror[contenteditable="true"]')) return 'ready';
    return 'page';
  }
  let last, timer, enabled = false;
  const observer = new MutationObserver(schedule);
  function schedule() {
    if (enabled && !timer) timer = setTimeout(check, 420);
  }
  function check(reply) {
    timer = null;
    if (!enabled) return;
    markProjectNavigation();
    const page = PetChats.route(location.href);
    if (!page) { last = null; reply?.(null); return; }
    const access = accessKind();
    const project = access === 'blocked' ? '' : detectedProject(page);
    const value = JSON.stringify([page.link,page.scope,project,access]);
    if (reply) {
      // A response to a top-frame request follows the current location
      // even when this document was originally loaded at a new-chat URL.
      const current = revision;
      last = value;
      PetChats.scopeTag(page.scope).then(tag => {
        if (revision !== current || last !== value || !PetChats.same(page,PetChats.route(location.href))) return reply(null);
        reply({link:page.link,tag,project,access});
      }, () => reply(null));
      return;
    }
    if (value === last) return;
    last = value;
    try {
      chrome.runtime.sendMessage({type:'pet-project',link:page.link,project,access})
        .then(ok => { if (!ok && value === last) last = null; })
        .catch(() => { if (value === last) last = null; });
    } catch { observer.disconnect(); }
  }
  function listen(on,reply) {
    enabled = !!on;
    last = null;
    clearTimeout(timer);
    timer = null;
    observer.disconnect();
    if (!enabled) {
      oldFields = new WeakMap();
      projectPage = location.pathname;
      return;
    }
    observer.observe(document.body, { childList:true, subtree:true, attributes:true,
      attributeFilter:['href','data-project-name','data-chat-id','data-conversation-id','aria-hidden','hidden','contenteditable','disabled','inert'] });
    check(reply);
  }
  let revision = 0;
  function ready() {
    const current = ++revision;
    chrome.runtime.sendMessage({type:'pet-ready'}).then(on => {
      if (current === revision) listen(on);
    }).catch(() => {});
  }
  chrome.runtime.onMessage.addListener((message,sender,reply) => {
    if (sender?.id !== chrome.runtime.id) return;
    if (!['pet-project-rescan','pet-project-off'].includes(message?.type)) return;
    // A delayed initial reply must not restart an observer just turned off.
    revision++;
    const scan = message.type === 'pet-project-rescan';
    listen(scan,scan ? reply : undefined);
    return scan;
  });
  ready();
  window.addEventListener('popstate',schedule);
  window.addEventListener('pagehide',event => {
    if (event.persisted) { revision++; listen(false); }
  });
  window.addEventListener('pageshow',event => event.persisted ? ready() : schedule());
})();
