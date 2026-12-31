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
  // Strict mode never runs project detection. A signed-out ChatGPT header
  // sometimes renders plain buttons without links or test IDs. Compare only
  // two exact labels inside eligible header buttons. Neither button text nor
  // account, title, body or form data is returned or stored.
  const signIn = {
    gemini:'a[href^="https://accounts.google.com/ServiceLogin"],a[href^="https://accounts.google.com/InteractiveLogin"],a[href^="https://accounts.google.com/v3/signin/"],a[href^="https://accounts.google.com/signin/"]',
    claude:'header a[href="/login"],[data-testid="login-button"]',
    grok:'header a[href^="https://accounts.x.ai/sign-in"],header a[href="/login"],[data-testid="sign-in-button"]',
    deepseek:'header a[href="/sign_in"],[data-testid="login-button"]'
  };
  function guestVisible(node) {
    return !node.closest('article,[role="article"],[role="log"],[data-message-id],[data-message-author-role],[data-testid^="conversation-turn-"],[hidden],[aria-hidden="true"],[inert],model-response,user-query,message-content,[data-message],[data-testid^="message-"]:not([data-testid="message-composer"])') &&
      node.getClientRects().length && node.checkVisibility?.({visibilityProperty:true,opacityProperty:true}) !== false;
  }
  function eligibleControls(sel) {
    return Array.from(document.querySelectorAll(sel)).filter(node=>guestVisible(node) &&
      !node.closest('[role="dialog"],[aria-modal="true"],[aria-disabled="true"],[disabled]'));
  }
  // Reject account menus, editable fields and chat bubbles before
  // comparisons. The page returns one boolean per fixed control label.
  function authControl(node,test) {
    if (node.closest('form,[contenteditable],[aria-haspopup],[role="menu"],[data-account-id],[data-testid*="profile"],[data-testid*="account"],.conversation-container,.response-container,.query-content')) return false;
    return document.evaluate?.('boolean(descendant-or-self::*[not(*) and ('+test+')])',node,null,3,null)?.booleanValue === true;
  }
  const loginTest = 'normalize-space(.)="登录" or normalize-space(.)="登入" or normalize-space(.)="Log in" or normalize-space(.)="Sign in"';
  function geminiHeader() {
    if (eligibleControls(signIn.gemini).length) return true;
    // Some anonymous Gemini tabs use a local hash link plus a separate
    // sign-in button. A hash link or a single label alone proves nothing.
    const hasLogin = node=>authControl(node,loginTest) ||
      (!node.closest('form,[contenteditable],[aria-haspopup],[role="menu"]') &&
       !!node.matches?.('[aria-label="登录"],[aria-label="登入"],[aria-label="Sign in" i],[aria-label="Log in" i]'));
    const links = eligibleControls('a[href="#"],a[href="/#"],a[href="https://gemini.google.com/#"]').filter(hasLogin);
    if (!links.length) return false;
    return eligibleControls('button,[role="button"]').some(node=>!links.includes(node) && hasLogin(node));
  }
  function chatGPTHeader() {
    const login = eligibleControls('[data-testid="login-button"],header a[href^="/auth/login"],header button:is([aria-label="登录"],[aria-label="登入"],[aria-label="Log in" i],[aria-label="Sign in" i])');
    const join = eligibleControls('[data-testid="signup-button"],[data-testid="sign-up-button"],header a[href^="/auth/signup"],header button:is([aria-label="免费注册"],[aria-label="免費註冊"],[aria-label="Sign up" i],[aria-label="Sign up for free" i])');
    const pair = () => login.some(a=>join.some(b=>a!==b));
    if (pair()) return true;
    if (!document.evaluate) return false;
    for (const node of eligibleControls(':is(header,#page-header,#conversation-header-actions,[role="banner"]) button')) {
      if (authControl(node,loginTest)) login.push(node);
      else if (authControl(node,'normalize-space(.)="免费注册" or normalize-space(.)="免費註冊" or normalize-space(.)="Sign up for free" or normalize-space(.)="Sign up"')) join.push(node);
    }
    return pair();
  }
  function guestSignal() {
    const r = PetChats.guestCandidate(location.href);
    if (!r || document.readyState !== 'complete') return 'unknown';
    const veto = '[data-testid="profile-button"],[data-testid="accounts-profile-button"],[data-testid="account-menu-button"],[data-testid="user-menu"],[data-test-id="account-switcher"],[data-account-id],a[href*="accounts.google.com/SignOutOptions"],a[href^="https://myaccount.google.com/"],a[href^="/logout"],a[href^="/settings/account"]';
    if (document.querySelector(veto) || accessKind() === 'blocked') return 'blocked';
    if (Array.from(document.querySelectorAll('[aria-modal="true"],dialog[open]')).some(guestVisible)) return 'overlay';
    const composer = '#prompt-textarea:not([disabled]),:is(textarea,[contenteditable="true"],[role="textbox"]):is([aria-label="为 Gemini 输入提示"],[aria-label="Enter a prompt for Gemini" i]),rich-textarea [contenteditable="true"],[data-testid="chat-input"]:not([disabled]),[data-testid="chat-input-box"]:not([disabled]),main textarea:not([disabled]),[role="textbox"][contenteditable="true"],.ProseMirror[contenteditable="true"]';
    if (!eligibleControls(composer+(r.source==='chatgpt'?',:is(textarea,[contenteditable="true"],[role="textbox"]):is([aria-label="与 ChatGPT 聊天"],[aria-label="與 ChatGPT 聊天"],[aria-label="Chat with ChatGPT" i])':'')).length) return 'input';
    const signedOut = r.source==='chatgpt' ? chatGPTHeader() : r.source==='gemini' ? geminiHeader() : eligibleControls(signIn[r.source]).length;
    return signedOut ? 'guest' : 'signin';
  }
  let activeProof = '', proofTimer;
  const guard = new MutationObserver(() => {
    if (!activeProof || proofTimer) return;
    proofTimer = setTimeout(() => {
      proofTimer = null;
      const signal = guestSignal();
      if (!activeProof || activeProof === signal) return;
      activeProof = signal;
      try { chrome.runtime.sendMessage({type:'pet-guest-changed'}).catch(()=>guard.disconnect()); }
      catch { guard.disconnect(); }
    },160);
  });
  function stopGuard() {
    guard.disconnect();
    activeProof = '';
    clearTimeout(proofTimer);
    proofTimer = null;
  }
  function prove(reply,current) {
    const url = location.href;
    if (!PetChats.guestCandidate(url)) { reply(null); return; }
    PetChats.scopeTag(url).then(tag => {
      if (revision !== current || url !== location.href) return reply(null);
      const signal = guestSignal();
      activeProof = signal;
      guard.observe(document.body,{subtree:true,childList:true,attributes:true,
        attributeFilter:['hidden','aria-hidden','contenteditable','disabled','href','data-testid','data-account-id','aria-modal','inert','aria-disabled','aria-label','open']});
      reply({tag,signal});
    }).catch(()=>reply(null));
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
    if (!['pet-project-rescan','pet-project-off','pet-guest-check'].includes(message?.type)) return;
    stopGuard();
    if (message.type === 'pet-guest-check') {
      listen(false);
      prove(reply,++revision);
      return true;
    }
    // A delayed initial reply must not restart an observer just turned off.
    revision++;
    const scan = message.type === 'pet-project-rescan';
    listen(scan,scan ? reply : undefined);
    return scan;
  });
  ready();
  window.addEventListener('popstate',schedule);
  window.addEventListener('pagehide',event => {
    if (event.persisted) { revision++; stopGuard(); listen(false); }
  });
  window.addEventListener('pageshow',event => event.persisted ? ready() : schedule());
})();
