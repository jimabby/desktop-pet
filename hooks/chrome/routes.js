'use strict';

// The worker and the top-level page both use this canonical identity. The
// ChatGPT project scope is for local validation only, never a return link.
{
  const api = (() => {
    const sites = new Map([
      ['chatgpt.com','chatgpt'], ['chat.openai.com','chatgpt'], ['claude.ai','claude'],
      ['grok.com','grok'], ['gemini.google.com','gemini'], ['chat.deepseek.com','deepseek']
    ]);
    const patterns = [...sites.keys()].map(host => 'https://' + host + '/*');
    // Also identify unsaved pages, such as a new-chat screen that later
    // navigates to a saved conversation without loading a new document.
    function provider(raw) {
      if (typeof raw !== 'string') return;
      try {
        const url = new URL(raw);
        if (url.protocol === 'https:' && !url.port && !url.username && !url.password) return sites.get(url.hostname);
      } catch {}
    }
    const uuid = '([a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12})';
    const routes = {
      chatgpt: new RegExp('^/(?:g/g-[^/]+/)?(c/)' + uuid + '/?$', 'i'),
      claude: new RegExp('^/(chat/)' + uuid + '/?$', 'i'),
      grok: new RegExp('^/(c/|chat/)' + uuid + '/?$'),
      deepseek: new RegExp('^/(a/chat/s/)' + uuid + '/?$'),
      gemini: /^\/((?:u\/\d{1,2}\/)?app\/)([0-9a-f]{16})\/?$/i
    };
    function route(raw) {
      if (typeof raw !== 'string') return null;
      let url;
      try { url = new URL(raw); } catch { return null; }
      const source = sites.get(url.hostname);
      if (!source || url.protocol !== 'https:' || url.port || url.username || url.password) return null;
      const match = routes[source].exec(url.pathname);
      if (!match) return null;
      const scope = source === 'chatgpt' ? /^\/g\/g-p-([a-z0-9]{6,64})(?:-[^/]+)?\//i.exec(url.pathname)?.[1] || '' : '';
      return { source, link: url.origin + '/' + match[1].toLowerCase() + match[2], scope };
    }
    function same(a,b) {
      return !!(a && b && a.link === b.link && a.scope === b.scope);
    }
    // The extension can check a scoped page response without passing the
    // raw ChatGPT project ID or slug through the messaging channel.
    async function scopeTag(scope) {
      if (!scope) return '';
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
      return Array.from(new Uint8Array(digest)).join('-');
    }
    // Keep route() for saved links. The optional guest card has no URL.
    const guestPath = new RegExp('^/uc/' + uuid + '/?$');
    // Treat explicit access gates as landing pages, including a challenge
    // that leaves the conversation path in place. Never inspect form data.
    function gated(raw) {
      if (!provider(raw)) return false;
      const url = new URL(raw);
      return /^\/(?:auth|oauth|login|log-in|sign[_-]?in|sign[_-]?up|verify|challenge|captcha|cdn-cgi)(?:\/|$)/i.test(url.pathname) ||
        [...url.searchParams.keys()].some(key => /^__cf_chl_/i.test(key));
    }
    function tabRoute(raw) {
      if (gated(raw)) return null;
      const saved = route(raw);
      if (saved || provider(raw) !== 'chatgpt') return saved;
      const url = new URL(raw);
      if (url.origin !== 'https://chatgpt.com') return null;
      const match = guestPath.exec(url.pathname);
      return match ? { source:'chatgpt', link:url.origin + '/uc/' + match[1], scope:'', guest:true } : null;
    }
    function chat(tab) {
      if (!tab || tab.incognito || !Number.isInteger(tab.id) || tab.id < 0) return null;
      const current = tabRoute(tab.url);
      // Activating a discarded guest would reload it and may lose the chat.
      if (current?.guest && tab.discarded) return null;
      return tab.pendingUrl && !same(current, tabRoute(tab.pendingUrl)) ? null : current;
    }
    // A candidate only. The current top frame must also attest that a
    // signed-out conversation (not a challenge or account menu) is visible.
    function guestCandidate(raw) {
      const r = tabRoute(raw);
      if (!r || (r.source === 'chatgpt' && !r.guest)) return null;
      const url = new URL(raw);
      if (r.source === 'gemini' && !/^\/app\//.test(url.pathname)) return null;
      if ([...url.searchParams.keys()].some(k => /^(authuser|account|login_hint|session|token|code|access_token)$/i.test(k))) return null;
      return r;
    }
    function projectName(raw, token) {
      if (typeof raw !== 'string') return '';
      const value = raw.trim().replace(/[ \t]+/g,' ');
      if (token && value.includes(token)) return '';
      return /^(?:(?:项目|Project) #[0-9a-f]{8}|[\p{L}\p{N}][\p{L}\p{M}\p{N} ._+&()（）·'’-]{0,47})$/u.test(value) ? value : '';
    }
    return { route, same, chat, projectName, patterns, provider, scopeTag, gated, guestCandidate };
  })();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.PetChats = api;
}
