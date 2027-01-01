'use strict';

importScripts('routes.js');
const { route, same, chat, projectName, patterns, provider } = globalThis.PetChats;
const sites = [...new Set(patterns.map(provider))];
const siteKeys = sites.map(site => 'allow.' + site);
const session = chrome.storage.session;
const local = chrome.storage.local;
let bridge;

// A label and a manual workset belong to a particular tab in this browser session.
// A restarted worker must confirm the same chat, scope and project before
// displaying it. Don't store another copy of the chat URL or group title.
const noteTag = row => PetChats.scopeTag(JSON.stringify([row.link,row.scope,row.groupId,row.project]));

// Exclude common URLs, credentials, control characters and overlong text
// from temporary previews and from user-entered next steps.
function checkedText(value, token) {
  if (typeof value !== 'string' || value.length > 512 || (token && value.includes(token))) return '';
  const text = value.normalize('NFKC').replace(/\s+/g,' ').trim();
  if (/[\p{Cc}\p{Cf}]/u.test(text) || /(?:[a-z]+:\/\/|mailto:|data:|javascript:|www\.|[\w.-]+\.[a-z]{2,}\/|\S+@\S+\.\S+)/i.test(text) ||
      /(?:\b(?:token|password|secret|api[_-]?key)\s*[:=]|\bbearer\s+|[a-z0-9_-]{32,})/i.test(text) ||
      (token && text.includes(token))) return '';
  return text;
}

// Titles are display text only, never an initial task or a destination.
function previewTitle(value, token) {
  const text = checkedText(value,token);
  const chars = Array.from(text);
  return chars.length > 84 ? chars.slice(0,83).join('') + '…' : text;
}

// Never expose the token to the scripts that identify a project's name.
let configured = local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// Stop existing observers, including those on a provider's new-chat screen.
// Never scan the document or read a group title to disable a provider.
async function stopObservers(url) {
  if (!url.length) return;
  for (const tab of await chrome.tabs.query({url})) {
    if (!tab.incognito && !bridge?.allows(tab.url)) {
      chrome.tabs.sendMessage(tab.id,{type:'pet-project-off'},{frameId:0}).catch(() => {});
    }
  }
}

async function request(connection, path, body, controller = new AbortController()) {
  const timeout = setTimeout(() => controller.abort(), body ? 4000 : 24000);
  try {
    const response = await fetch('http://127.0.0.1:' + connection.port + '/browser/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-Pet-Token': connection.token, ...(body && { 'Content-Type': 'application/json' }) },
      body: body ? JSON.stringify({ client: connection.client, ...body }) : undefined,
      cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: controller.signal
    });
    if (!response.ok) throw new Error('Desktop Pet unavailable');
    if (!body || path === 'sync') return await response.json();
  } finally { clearTimeout(timeout); }
}

class Bridge {
  constructor(port, token, state, prefs) {
    this.port = port;
    this.token = token;
    this.client = state.client;
    this.names = state.names || {};
    this.notes = state.notes || {};
    // A rule is one explicit choice for one live Chrome group. Its
    // assignments are derived at display time, never copied into notes.
    this.follows = state.follows || {};
    this.hadTabs = !!state.hadTabs;
    this.probed = false;
    this.sent = new Map();
    this.listVersion = crypto.randomUUID();
    // Keep tab IDs only in memory for closing or navigating away from
    // landing pages. Never send a login, settings or new-chat URL to the pet.
    this.landing = new Map();
    this.reads = new Map();
    this.rescan = true;
    // A URL proves the tab can be focused. Only a report from the current
    // top frame proves that the page's project labels have been checked.
    this.checked = new Map();
    this.revision = 0;
    this.allowed = new Set(sites.filter(site => prefs['allow.' + site] !== false));
    this.guestOnly = prefs.guestOnly === true;
    this.visitorSupport = state.visitorSupport === true;
    this.visitorAccepted = false;
    this.guestCards = prefs.guestCards === true;
    this.guestAccepted = false;
    this.applySelection();
  }

  allows(url) {
    return this.allowed.has(provider(url));
  }

  applySelection() {
    this.urls = patterns.filter(url => this.allows(url));
    for (const map of [this.sent, this.checked, this.landing]) {
      for (const [id, identity] of map) if (!this.allowed.has(identity.source)) map.delete(id);
    }
    let changed = false;
    for (const [id, identity] of Object.entries(this.names)) {
      if (!this.allows(identity.link)) { delete this.names[id]; changed = true; }
    }
    if (changed) this.saveNames();
    this.removeNotes(Object.keys(this.notes).filter(id => !this.allowed.has(this.notes[id].source)));
    this.rescan = true;
  }

  changeSites(changes) {
    // Invalidate any pending label reads, even on a quick off/on cycle.
    this.allowed = new Set(this.allowed);
    this.reads.clear();
    if (changes.guestCards) {
      this.guestCards = changes.guestCards.newValue === true;
      this.guestAccepted = false;
      // A quick off/on cycle must not revive an earlier desktop button.
      for (const row of this.sent.values()) if (row.guest) row.binding = crypto.randomUUID();
    }
    for (const site of sites) {
      const change = changes['allow.' + site];
      if (!change) continue;
      if (change.newValue === false) this.allowed.delete(site);
      else this.allowed.add(site);
    }
    // Drop only the disabled bindings before another click or late message.
    this.applySelection();
    this.statusKey = null;
    session.remove(['status','lastFocus']).catch(() => {});
    this.refresh(0);
    stopObservers(patterns.filter(url => changes['allow.' + provider(url)]?.newValue === false)).catch(() => {});
  }

  stop() {
    clearTimeout(this.timer);
    this.syncing?.abort();
    this.waiting?.abort();
  }

  // Coalesce tab and group events. Do not leave the wait endpoint open on
  // an empty browser, or run a page scan on each token of a streaming reply.
  refresh(delay = 150) {
    if (bridge !== this) return;
    this.revision++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), delay);
  }

  forget(tabId) {
    this.reads.delete(tabId);
    this.landing.delete(tabId);
    this.sent.delete(tabId);
    if (this.notes[tabId]) this.removeNotes([tabId]);
    this.listVersion = crypto.randomUUID();
    this.checked.delete(tabId);
    if (this.names[tabId]) {
      delete this.names[tabId];
      this.saveNames();
    }
  }

  saveNames() {
    session.set({ names: this.names }).catch(() => {});
  }

  removeNotes(ids) {
    if (!ids.length) return;
    for (const id of ids) delete this.notes[id];
    this.saveNotes().catch(() => {});
  }

  saveNotes() {
    return Object.keys(this.notes).length ? session.set({notes:this.notes}) : session.remove('notes');
  }

  saveFollows() {
    return Object.keys(this.follows).length ? session.set({follows:this.follows}) : session.remove('follows');
  }

  // Invalidate reviews and edits without changing the desktop's tab target.
  // A stop and restart with the same workset must not revive a stale button.
  changeFollow(id,rule) {
    if (rule) this.follows[id] = rule;
    else delete this.follows[id];
    for (const row of this.sent.values()) if (row.type === 'group' && row.groupId === id) {
      const ticket = crypto.randomUUID();
      if (row.ticket === this.lastTicket || row.ticket === this.previousTicket) this.backId = crypto.randomUUID();
      if (this.lastTicket === row.ticket) this.lastTicket = ticket;
      if (this.previousTicket === row.ticket) this.previousTicket = ticket;
      row.ticket = ticket;
    }
    this.listVersion = crypto.randomUUID();
  }

  groupChanged(group,removed) {
    if (group && this.follows[group.id]) {
      const old = [...this.sent.values()].find(r => r.type === 'group' && r.groupId === group.id);
      if (removed || (old && projectName(group.title,this.token) !== old.project)) {
        this.changeFollow(group.id,null);
        this.saveFollows().catch(() => {});
      }
    }
    this.refresh();
  }

  // Only the worker may initiate this read. Do not use a rejected push's
  // project value or permit it to choose a tab, URL, scope or destination.
  async readProject(id, review = false) {
    if (this.guestOnly) return false;
    const expected = this.sent.get(id) || this.checked.get(id);
    if (!expected || expected.guest || !this.allowed.has(expected.source)) return false;
    const marker = {};
    this.reads.set(id,marker);
    const current = () => bridge === this && this.reads.get(id) === marker &&
      (expected.access === 'blocked' ? this.checked.get(id) === expected : this.sent.get(id)?.binding === expected.binding);
    let timeout;
    const expired = new Promise(resolve => {
      timeout = setTimeout(() => {
        if (current()) this.reads.delete(id);
        resolve(null);
      }, 3000);
    });
    try {
      const before = await chrome.tabs.get(id);
      if (!current() || before.id !== id || !same(expected,chat(before))) return false;
      if (review && (before.status === 'loading' || before.discarded || before.pendingUrl)) return false;
      const reply = await Promise.race([
        chrome.tabs.sendMessage(id,{type:'pet-project-rescan'},{frameId:0}), expired
      ]);
      if (!current() || reply?.link !== expected.link || typeof reply.project !== 'string' ||
          reply.tag !== await PetChats.scopeTag(expected.scope)) return false;
      const after = await chrome.tabs.get(id);
      if (!current() || after.id !== id || !same(expected,chat(after))) return false;
      if (review && (after.status === 'loading' || after.discarded || after.pendingUrl)) return false;
      return this.recordProject(id,expected,reply.project,reply.access);
    } catch { return false; }
    finally {
      clearTimeout(timeout);
      if (this.reads.get(id) === marker) this.reads.delete(id);
    }
  }

  async setProject(message, sender) {
    if (this.guestOnly) return false;
    if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
        (sender.documentLifecycle && sender.documentLifecycle !== 'active')) return false;
    const selection = this.allowed;
    if (!this.allows(sender.url) || !sender.tab || sender.tab.incognito) return false;
    const identity = chat(sender.tab);
    const id = sender.tab.id;
    if (identity?.guest) return false;
    if (!identity || !same(identity, route(sender.url))) {
      // Single-page navigation can leave sender.url at the landing page.
      // Treat this only as an invalidation for a known same-origin chat.
      const expected = this.sent.get(id) || this.checked.get(id);
      if (!expected || expected.link !== message.link || this.reads.has(id) ||
          new URL(expected.link).origin !== new URL(sender.url).origin) return false;
      return this.readProject(id);
    }
    if (message.link !== identity.link) return false;
    const fresh = await chrome.tabs.get(id);
    if (bridge !== this || selection !== this.allowed || !same(identity, chat(fresh))) return false;
    this.reads.delete(id);
    return this.recordProject(id,identity,message.project,message.access);
  }

  recordProject(id,identity,name,signal) {
    const access = signal === 'blocked' || signal === 'ready' ? signal : 'page';
    if (!same(this.checked.get(id),identity) || this.checked.get(id).access !== access) {
      if (access === 'blocked') this.forget(id);
      this.checked.set(id,{source:identity.source,link:identity.link,scope:identity.scope,access});
      this.refresh();
    }
    const project = access === 'blocked' ? '' : projectName(name, this.token);
    if (project === this.names[id]?.project && same(identity, this.names[id])) return true;
    if (!project && !this.names[id]) return true;
    if (project) this.names[id] = { link: identity.link, scope: identity.scope, project };
    else delete this.names[id];
    this.saveNames();
    this.refresh();
    return true;
  }

  status(value) {
    if (bridge !== this) return;
    const key = JSON.stringify(value);
    if (key === this.statusKey) return;
    this.statusKey = key;
    session.set({ status: value }).catch(() => {});
  }

  // No cached evidence: each publication, popup read and switch needs a
  // fresh reply from the current top frame for this exact browser address.
  async guestProof(tab) {
    const identity = chat(tab);
    if (!this.guestOnly || bridge !== this || !identity || !this.allowed.has(identity.source) ||
        !PetChats.guestCandidate(tab.url) || tab.pendingUrl || tab.discarded || tab.status !== 'complete') return '';
    let timer;
    try {
      const signal = await Promise.race([
        chrome.tabs.sendMessage(tab.id,{type:'pet-guest-check'},{frameId:0}),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1600)})
      ]);
      if (!signal || signal.tag !== await PetChats.scopeTag(tab.url)) return 'silent';
      const fresh = await chrome.tabs.get(tab.id);
      if (bridge !== this || !this.allowed.has(identity.source) || fresh.pendingUrl || fresh.discarded ||
          fresh.status !== 'complete' || fresh.groupId !== tab.groupId || fresh.url !== tab.url ||
          !same(identity,chat(fresh))) return '';
      return ['guest','blocked','overlay','input','signin'].includes(signal.signal) ? signal.signal : 'silent';
    } catch { return 'silent'; }
    finally { clearTimeout(timer); }
  }

  async guestList() {
    const rows = Array.from(this.sent);
    const verdicts = await Promise.all(rows.map(async ([id,row]) => {
      try {
        const tab = await chrome.tabs.get(id);
        return same(row,chat(tab)) && tab.groupId === row.groupId &&
          await this.guestProof(tab) === 'guest' && this.sent.get(id)?.ticket === row.ticket;
      } catch { return false; }
    }));
    if (bridge !== this) return [];
    let expired = false;
    rows.forEach(([id,row],i)=>{
      if (!verdicts[i] && this.sent.get(id)?.ticket === row.ticket) { this.forget(id); expired=true; }
    });
    if (expired) this.refresh(0);
    const allowed = new Set(rows.filter((_,i)=>verdicts[i]).map(([,row])=>row.ticket));
    return this.cards().filter(card=>allowed.has(card.ticket));
  }

  async sync() {
    if (bridge !== this) return;
    if (this.syncing) { this.dirty = true; return; }
    const controller = this.syncing = new AbortController();
    const revision = this.revision;
    try {
      // Matching host permissions suffice. Do not request global tabs access.
      const tabs = this.urls.length ? await chrome.tabs.query({url:this.urls}) : [];
      if (bridge !== this || revision !== this.revision) return;
      const found = new Map(), landing = new Map();
      const verdicts = new Map();
      if (this.guestOnly) {
        // No project or group probes until the page clears the guest gate.
        const candidates = tabs.filter(t=>!t.incognito && this.allows(t.url) && PetChats.guestCandidate(t.url)).slice(0,128);
        await Promise.all(candidates.map(async t=>verdicts.set(t.id,await this.guestProof(t))));
        if (bridge !== this || revision !== this.revision) return;
      }
      const groups = new Map();
      let saved = 0, guests = 0;
      for (const tab of tabs) {
        const identity = chat(tab);
        if (!identity) {
          if (!tab.incognito && !tab.pendingUrl && Number.isInteger(tab.id) && tab.id >= 0 && this.allows(tab.url))
            landing.set(tab.id, {source:provider(tab.url),blocked:PetChats.gated(tab.url)});
          continue;
        }
        if (!this.allowed.has(identity.source)) continue;
        if (this.guestOnly && verdicts.get(tab.id) !== 'guest') {
          landing.set(tab.id,{source:identity.source,blocked:verdicts.get(tab.id)==='blocked',reason:verdicts.get(tab.id)||'route'});
          continue;
        }
        const check = this.checked.get(tab.id);
        if (check?.access === 'blocked' && same(check,identity)) {
          landing.set(tab.id,{source:identity.source,blocked:true,checked:true});
          continue;
        }
        identity.target = identity.guest || this.guestOnly ? 'guest' :
          !tab.discarded && tab.status !== 'loading' && same(check,identity) && check.access === 'ready' ? 'ready' : 'page';
        if (identity.guest ? guests++ >= 128 : saved++ >= 128) continue;
        // Bind clicks to this observed route, including private project
        // scope. Only the random revision leaves the extension.
        const old = this.sent.get(tab.id);
        identity.binding = same(old,identity) ? old.binding : crypto.randomUUID();
        found.set(tab.id, identity);
        if (!identity.guest && tab.groupId >= 0 && !groups.has(tab.groupId)) {
          groups.set(tab.groupId, chrome.tabGroups.get(tab.groupId)
            .then(group => projectName(group.title, this.token)).catch(() => ''));
        }
      }
      await Promise.all(groups.values());
      if (bridge !== this || revision !== this.revision) return;
      // Membership is re-established from actual allowed, saved chats on
      // every scan, including the first scan after a worker restart.
      const expired = [];
      for (const [key,rule] of Object.entries(this.follows)) {
        const id = Number(key), title = await groups.get(id);
        if (!title || rule.tag !== await PetChats.scopeTag(title)) expired.push(id);
      }
      if (bridge !== this || revision !== this.revision) return;
      if (expired.length) {
        for (const id of expired) this.changeFollow(id,null);
        this.saveFollows().catch(() => {});
      }
      let changed = false;
      for (const id of Object.keys(this.names)) {
        if (!same(found.get(Number(id)), this.names[id])) { delete this.names[id]; changed = true; }
      }
      if (changed) this.saveNames();
      for (const [id, identity] of this.checked) {
        if (!landing.get(id)?.checked && !same(found.get(id),identity)) this.checked.delete(id);
      }
      const rows = [], guestTabs = [], visitorTabs = [], scans = [];
      for (const tab of tabs) {
        const identity = found.get(tab.id);
        if (!identity) continue;
        if (bridge !== this || revision !== this.revision) return;
        if (!this.guestOnly && !identity.guest && (this.rescan || !same(this.sent.get(tab.id),identity))) scans.push(tab.id);
        const group = identity.guest ? '' : await groups.get(tab.groupId);
        const project = identity.guest ? '' : group || this.names[tab.id]?.project || '';
        // A display action expires when its tab or project changes, even
        // when the number of chats from this provider stays the same.
        const previous = this.sent.get(tab.id);
        // Two Chrome groups can have the same name. Invalidate desktop
        // buttons on moves too, even when the canonical URL is unchanged.
        if (!identity.guest && previous && (previous.groupId !== tab.groupId ||
            previous.project !== project || (previous.type === 'group') !== !!group)) {
          identity.binding = crypto.randomUUID();
        }
        identity.groupId = tab.groupId;
        identity.project = project;
        identity.ticket = previous?.binding === identity.binding && previous.groupId === tab.groupId &&
          previous.project === project ? previous.ticket : crypto.randomUUID();
        // Strict-mode guest URLs stay here. ChatGPT keeps its original
        // opt-in, linkless protocol. Other sites need explicit support.
        identity.type = identity.guest ? 'guest' : group ? 'group' : project ? 'auto' : 'none';
        if (identity.guest && this.guestCards) guestTabs.push({ tab:tab.id, binding:identity.binding });
        if (!identity.guest && this.guestOnly) {
          visitorTabs.push({tab:tab.id, binding:identity.binding, source:identity.source, group});
        } else if (!identity.guest) rows.push({ tab:tab.id, binding:identity.binding, source:identity.source, link:identity.link, project,
          projectSource:identity.type });
      }
      if (bridge !== this || revision !== this.revision) return;
      const stale = [];
      for (const [id,note] of Object.entries(this.notes)) {
        const row = found.get(Number(id));
        if (row && row.ticket === this.sent.get(Number(id))?.ticket) continue;
        if (!row || row.source !== note.source || note.tag !== await noteTag(row)) stale.push(id);
      }
      if (bridge !== this || revision !== this.revision) return;
      this.removeNotes(stale);
      if (!rows.length && !guestTabs.length && !(visitorTabs.length && this.visitorSupport) && this.waiting) {
        // This cancellation is intentional. Do not re-arm the heartbeat
        // while the empty snapshot is being acknowledged.
        const old = this.waiting;
        this.waiting = null;
        old.abort();
      }
      // Verify the credentials once even when no matching chats are open.
      let accepted = false, visitorAccepted = false;
      if (rows.length || guestTabs.length || visitorTabs.length || this.hadTabs || !this.probed) {
        const sendVisitors = visitorTabs.length > 0 && this.visitorSupport;
        const reply = await request(this, 'sync', { tabs: rows, ...(guestTabs.length && {guestTabs}),
          ...(sendVisitors && {visitorTabs}) }, controller);
        accepted = !!guestTabs.length && reply?.guestTabs === true;
        this.visitorSupport = reply?.visitorTabs === true;
        visitorAccepted = sendVisitors && this.visitorSupport;
        // A pet upgrade may add support without reloading the extension.
        // Recheck the live pages before sending the first new snapshot.
        if (!sendVisitors && visitorTabs.length && this.visitorSupport) this.dirty = true;
        this.probed = true;
      }
      if (bridge !== this) return;
      const hasTabs = !!rows.length || accepted || visitorAccepted;
      if (this.hadTabs !== hasTabs) {
        this.hadTabs = hasTabs;
        await session.set({ hadTabs: this.hadTabs });
      }
      if (revision !== this.revision || bridge !== this) return;
      this.guestAccepted = accepted;
      this.visitorAccepted = visitorAccepted;
      if (found.size !== this.sent.size || [...found].some(([id,row]) => this.sent.get(id)?.ticket !== row.ticket))
        this.listVersion = crypto.randomUUID();
      this.sent = found;
      this.landing = landing;
      const retryBlocked = this.rescan;
      this.rescan = false;
      for (const id of scans) void this.readProject(id);
      for (const [id,item] of landing) if (item.checked && retryBlocked) void this.readProject(id);
      // A group controls the display name, but its presence proves nothing
      // about a site's own project. Keep only the evidence category for the
      // second signal. Neither that label nor a tab id belongs in status.
      const sources = [...found].map(([tab,identity]) => {
        const { source } = identity;
        if (identity.guest || this.guestOnly) return identity.type === 'group' ? [source,'group','guest'] : [source,'guest'];
        const name = this.names[tab]?.project;
        const pageType = !same(this.checked.get(tab),identity) ? 'pending' :
          !name ? 'none' : /^(项目|Project) #[0-9a-f]{8}$/.test(name) ? 'code' : 'auto';
        if (identity.type === 'group') {
          identity.pageType = pageType;
          return [source,'group',pageType];
        }
        identity.type = pageType;
        return [source,pageType];
      });
      const named = sources.filter(([,type]) => type === 'group' || type === 'auto').length;
      const openSites = [...new Set([...landing.values()].map(item => item.source))];
      const blocked = [...new Set([...landing.values()].filter(item=>item.blocked).map(item=>item.source))];
      const targets = [...found.values()].map(row=>[row.source,row.target]);
      // Only fixed reason codes per site, never tab IDs, addresses or page fields.
      const excluded = this.guestOnly ? openSites.map(site=>[site,...new Set([...landing.values()].filter(item=>item.source===site).map(item=>item.reason||(item.blocked?'blocked':'route')))]) : [];
      this.status({ ...(this.guestOnly && {guestOnly:true,excluded,visitorAccepted}), count: found.size, named, sources, targets, blocked, openSites, listVersion:this.listVersion, guestAccepted:accepted });
      if (hasTabs && !this.waiting) void this.wait();
    } catch {
      this.status({ error: true });
      this.refresh(10000);
    } finally {
      this.syncing = null;
      if (this.dirty) { this.dirty = false; this.refresh(); }
    }
  }

  // Only remember two successful, distinct returns while the worker lives.
  // This is not a history of browsing or tab activation. A stale back button
  // cannot act on a newer pair, even if its destination is still available.
  rememberReturn(ticket) {
    if (this.lastTicket === ticket) return;
    this.previousTicket = this.lastTicket;
    this.lastTicket = ticket;
    this.backId = crypto.randomUUID();
  }

  canGoBack(ticket,id) {
    return !!id && id === this.backId && ticket === this.previousTicket &&
      [...this.sent.values()].some(row => row.ticket === this.lastTicket);
  }

  // Opt-in popup view. Never send URLs, raw tab IDs or page text. Group
  // titles and random tickets live in this worker, not in the status report.
  cards() {
    // Reuse a live ticket as an opaque marker for a single named group.
    // Never send a raw Chrome group ID or associate guests by tab group.
    const groups = new Map();
    for (const row of this.sent.values()) if (row.type === 'group' && !groups.has(row.groupId))
      groups.set(row.groupId,row.ticket);
    return [...this.sent].map(([id,{source, link, ticket, project, type, binding, groupId, pageType, target}]) => {
      if (this.guestOnly) return {
        source, target:'guest', suffix:binding.slice(0,6), ticket, type:'guest', project, verifiedGuest:true,
        ...(type === 'group' && {groupKey:groups.get(groupId)}),
        ...(this.canGoBack(ticket,this.backId) && {backId:this.backId}),
        recent:this.lastTicket===ticket, editId:''
      };
      const note = this.notes[id];
      const rule = type === 'group' && this.follows[groupId];
      const automatic = !!rule && !note?.workset && note?.excluded !== rule.id;
      return {
        ...(this.canGoBack(ticket,this.backId) && { backId:this.backId }),
        ...(type === 'group' && { groupKey:groups.get(groupId), pageType }),
        ...(rule && { following:rule.folder,automatic }),
        ...(note?.step && { step:note.step, done:!!note.done }),
        source, target, suffix:type === 'guest' ? binding.slice(0,6) : link.slice(-6), ticket, type, project:type === 'pending' ? '' : project,
        note:note?.label || '', workset:automatic ? rule.folder : note?.workset || '',
        editId:note?.editId || '', recent:this.lastTicket === ticket
      };
    });
  }

  // Request scoped, trusted options page only. Never attach previews to
  // this.sent, to the status report, to storage or to the desktop bridge.
  async previewCards() {
    const allowed = this.allowed;
    const tabs = this.urls.length ? await chrome.tabs.query({url:this.urls}) : [];
    if (bridge !== this || allowed !== this.allowed) return false;
    const cards = this.cards();
    const byTicket = new Map(cards.map(c => [c.ticket,c]));
    const windows = new Map();
    for (const tab of tabs) {
      const row = this.sent.get(tab.id);
      if (!row || row.guest || tab.incognito || tab.discarded || tab.pendingUrl || tab.status === 'loading' ||
          !this.allowed.has(row.source) || row.groupId !== tab.groupId || !same(row,chat(tab)) ||
          !Number.isSafeInteger(tab.index) || tab.index < 0 || !Number.isSafeInteger(tab.windowId)) continue;
      if (!windows.has(tab.windowId)) windows.set(tab.windowId,windows.size + 1);
      byTicket.get(row.ticket).preview = {caption:previewTitle(tab.title,this.token),
        window:windows.get(tab.windowId), position:tab.index + 1};
    }
    return cards.sort((a,b) => ((a.preview?.window || Infinity) - (b.preview?.window || Infinity)) ||
      ((a.preview?.position || 0) - (b.preview?.position || 0)));
  }

  // One explicit snapshot, one write. Do not pick up newly arrived chats,
  // replace an assigned workset, or infer membership from matching names.
  async fileGroup({members,workset}, action = 'file') {
    if (!Array.isArray(members) || members.length < (action === 'file' ? 2 : 1) || members.length > 128 ||
        typeof workset !== 'string' || workset.length > 32) return false;
    const folder = projectName(workset,this.token);
    if (!folder) return false;
    const expected = new Map(members.map(m => [m.ticket,m.editId]));
    if (expected.size !== members.length) return false;
    const anchor = [...this.sent.values()].find(r => expected.has(r.ticket));
    if (anchor?.type !== 'group' || !(anchor.groupId >= 0)) return false;
    const prior = this.follows[anchor.groupId];
    if (action === 'stop' ? prior?.folder !== folder : !!prior) return false;
    const group = [...this.sent].filter(([,r]) => r.type === 'group' && r.groupId === anchor.groupId);
    const revision = this.revision;
    const current = () => bridge === this && revision === this.revision && group.length === members.length &&
      group.every(([id,r]) => r.project === anchor.project && this.allowed.has(r.source) &&
        this.sent.get(id)?.ticket === r.ticket && expected.get(r.ticket) === (this.notes[id]?.editId || ''));
    if (!current()) return false;
    const pending = action === 'file' ? group.filter(([id]) => !this.notes[id]?.workset) : [];
    if (action === 'file' && !pending.length) return false;
    const rule = action === 'follow' ? {id:crypto.randomUUID(),folder,tag:await PetChats.scopeTag(anchor.project)} : null;
    const tags = await Promise.all(pending.map(([,r]) => noteTag(r)));
    if (!current()) return false;
    const [meta,tabs] = await Promise.all([chrome.tabGroups.get(anchor.groupId),
      chrome.tabs.query({groupId:anchor.groupId,url:this.urls})]);
    if (!current() || projectName(meta.title,this.token) !== anchor.project) return false;
    let count = 0;
    for (const tab of tabs) {
      if (tab.groupId !== anchor.groupId || !this.allows(tab.url)) continue;
      const actual = chat(tab);
      if (!actual || actual.guest) continue;
      if (this.checked.get(tab.id)?.access==='blocked' && same(this.checked.get(tab.id),actual)) continue;
      const old = this.sent.get(tab.id);
      if (old?.groupId !== anchor.groupId || !same(old,actual) || !expected.has(old.ticket)) return false;
      count++;
    }
    if (count !== group.length) return false;
    if (action !== 'file') {
      this.changeFollow(anchor.groupId,rule);
      this.refresh(0);
      try {
        await this.saveFollows();
        return bridge === this && (this.follows[anchor.groupId] || null) === rule;
      } catch {
        if (bridge === this && (this.follows[anchor.groupId] || null) === rule) {
          this.changeFollow(anchor.groupId,prior);
          this.refresh(0);
        }
        return false;
      }
    }
    const edits = pending.map(([id,row],i) => {
      const previous = this.notes[id];
      const note = {...previous,source:row.source,label:previous?.label || '',workset:folder,tag:tags[i],editId:crypto.randomUUID()};
      this.notes[id] = note;
      return {id,note,previous};
    });
    try {
      await this.saveNotes();
      return bridge === this && edits.every(({id,note}) => this.notes[id] === note) && edits.length;
    } catch {
      for (const {id,note,previous} of edits) if (this.notes[id] === note) {
        if (previous) this.notes[id] = previous;
        else delete this.notes[id];
      }
      return false;
    }
  }

  // Keep manual worksets separate from page reports, tab groups and desktop
  // sync. A concurrent edit in a different popup invalidates the old card.
  async setNote({ticket, text, workset = '', editId = '', step, done}, toggle = false) {
    if (typeof ticket !== 'string') return false;
    let label, folder;
    if (toggle) {
      if (typeof done !== 'boolean' || !editId) return false;
    } else {
      if (typeof text !== 'string' || text.length > 20 ||
          typeof workset !== 'string' || workset.length > 32) return false;
      label = projectName(text, this.token);
      folder = projectName(workset, this.token);
      if ((!label && text.trim()) || (!folder && workset.trim())) return false;
      if (step !== undefined && (typeof step !== 'string' || step.length > 48 ||
          /[\p{Cc}\p{Cf}]/u.test(step) || (step.trim() && !checkedText(step,this.token)))) return false;
    }
    for (const [tab,row] of this.sent) {
      if (row.ticket !== ticket) continue;
      const current = () => bridge === this && this.sent.get(tab)?.ticket === ticket;
      const unchanged = () => current() && (this.notes[tab]?.editId || '') === editId;
      const tag = await noteTag(row);
      if (!unchanged() || !await this.verifyCard(tab,row,unchanged) || !unchanged()) return false;
      const previous = this.notes[tab];
      if (toggle) {
        // A click carries no text. Only the current task can change state.
        if (!previous?.step || previous.done === done) return false;
        this.notes[tab] = {...previous,done,editId:crypto.randomUUID()};
      } else {
        const rule = row.type === 'group' && this.follows[row.groupId];
        // Editing a label or task must not pin an automatic assignment.
        const inherited = rule && folder === rule.folder && previous?.workset !== folder;
        const excluded = rule && !folder ? rule.id : '';
        const manual = inherited ? '' : folder;
        const todo = step === undefined ? previous?.step : step.trim();
        const finished = todo === previous?.step && previous?.done === true;
        if (label || manual || excluded || todo) this.notes[tab] = {source:row.source,label,workset:manual,
          ...(todo && {step:todo,done:finished}),...(excluded && {excluded}),tag,editId:crypto.randomUUID()};
        else delete this.notes[tab];
      }
      const pending = this.notes[tab];
      try {
        await this.saveNotes();
        return current() && this.notes[tab] === pending;
      } catch {
        if (current() && this.notes[tab] === pending) {
          if (previous) this.notes[tab] = previous;
          else delete this.notes[tab];
        }
        return false;
      }
    }
    return false;
  }

  async verifyCard(tab,original,current,position) {
    const target = await chrome.tabs.get(tab);
    if (position !== undefined && (original.guest || target.index + 1 !== position)) return false;
    if (!current() || !same(original,chat(target)) || target.groupId !== original.groupId) return false;
    const group = !original.guest && target.groupId >= 0
      ? projectName((await chrome.tabGroups.get(target.groupId)).title, this.token) : '';
    if (!current() || !!group !== (original.type === 'group') ||
        (group || this.names[tab]?.project || '') !== original.project) return false;
    const fresh = await chrome.tabs.get(tab);
    if (this.guestOnly && (!same(original,chat(fresh)) || await this.guestProof(fresh) !== 'guest')) {
      if (current()) { this.forget(tab); this.refresh(0); }
      return false;
    }
    return current() && fresh.groupId === original.groupId && same(original,chat(fresh)) &&
      (position === undefined || (fresh.windowId === target.windowId && fresh.index + 1 === position));
  }

  // A focused check is read-only. The popup receives a verdict, never a
  // URL or project label. Even a successful read cannot authorize a focus.
  async reviewCard({ticket, editId = '', position}) {
    if (typeof ticket !== 'string') return false;
    for (const [tab,row] of this.sent) {
      if (row.ticket !== ticket) continue;
      if (row.guest || row.target !== 'page') return false;
      const current = () => bridge === this && this.allowed.has(row.source) &&
        this.sent.get(tab)?.ticket === ticket && (this.notes[tab]?.editId || '') === editId;
      if (!await this.verifyCard(tab,row,current,position) || !current()) return false;
      const before = await chrome.tabs.get(tab);
      if (!current() || !same(row,chat(before)) || before.groupId !== row.groupId) return false;
      if (before.pendingUrl || before.status === 'loading') return 'loading';
      if (before.discarded) return 'sleeping';
      const answered = await this.readProject(tab,true);
      const check = this.checked.get(tab);
      if (answered && same(row,check) && check.access === 'blocked') return 'blocked';
      if (!current()) return false;
      const after = await chrome.tabs.get(tab);
      if (!current() || !same(row,chat(after)) || after.groupId !== row.groupId ||
          after.pendingUrl || after.status === 'loading' || after.discarded ||
          (position !== undefined && (after.windowId !== before.windowId || after.index + 1 !== position))) return false;
      if (!answered) return 'silent';
      return same(row,check) ? check.access : false;
    }
    return false;
  }

  async returnToCard(ticket, editId = '', position, backId) {
    if (typeof ticket !== 'string' || (backId !== undefined && !this.canGoBack(ticket,backId))) return false;
    for (const [tab,row] of this.sent) {
      if (row.ticket !== ticket) continue;
      const ok = await this.focus({tab, link:row.link, binding:row.binding, ticket, editId, position, backId});
      if (bridge === this && this.allowed.has(row.source)) {
        await session.set({lastFocus:{source:row.source,ok,at:Date.now()}});
        if (!ok) this.refresh(0);
      }
      return ok;
    }
    return false;
  }

  async focus(command) {
    const { tab, link, binding } = command;
    const original = this.sent.get(tab);
    const guest = !command.ticket && command.guest === true;
    const current = () => bridge === this && this.sent.get(tab)?.binding === binding &&
      (command.backId === undefined || this.canGoBack(command.ticket,command.backId)) &&
      (!guest || (original?.guest ? this.guestCards && this.guestAccepted : this.guestOnly && this.visitorAccepted)) &&
      (!command.ticket || (this.sent.get(tab)?.ticket === command.ticket &&
        (this.notes[tab]?.editId || '') === command.editId));
    if (!original || !current()) return false;
    if (guest ? link !== undefined : original.link !== link || ((this.guestOnly || original.guest) && !command.ticket)) return false;
    try {
      // The desktop and popup both reject intervening group/project changes.
      if (!await this.verifyCard(tab,original,current,command.position) || !current()) return false;
      // Never navigate, open a new URL, submit input or match by tab title.
      const active = await chrome.tabs.update(tab, { active: true });
      if (!current() || active.groupId !== original.groupId || !same(original, chat(active)) || active.id !== tab) return false;
      await chrome.windows.update(active.windowId, { focused: true });
      const confirmed = await chrome.tabs.get(tab);
      const ok = current() && confirmed.active && confirmed.groupId === original.groupId && confirmed.windowId === active.windowId &&
        same(original,chat(confirmed)) && same(original,this.sent.get(tab));
      if (ok) this.rememberReturn(original.ticket);
      return ok;
    } catch { return false; }
  }

  async wait() {
    const controller = this.waiting = new AbortController();
    const start = Date.now();
    let delay = 10000;
    try {
      const command = await request(this, 'wait?client=' + encodeURIComponent(this.client), null, controller);
      if (bridge !== this || controller.signal.aborted) return;
      if (typeof command?.id === 'string' && command.id.length && command.id.length <= 128) {
        const ok = await this.focus(command);
        if (bridge !== this) return;
        await request(this, 'ack', { id: command.id, ok }, controller);
        const source = command.guest === true ? this.sent.get(command.tab)?.source : route(command.link)?.source;
        if (bridge === this && this.allowed.has(source)) await session.set({ lastFocus:{ source,ok,at:Date.now() } });
        delay = 120;
      } else {
        // An empty result is the heartbeat. Throttle a broken early responder.
        delay = Math.max(0, 2000 - (Date.now() - start));
      }
    } catch {
      // The local app may have quit. Never log URLs, labels or credentials.
    } finally {
      if (this.waiting === controller) {
        this.waiting = null;
        this.refresh(delay);
      }
    }
  }
}

async function configure() {
  const previous = bridge;
  bridge = null;
  previous?.stop();
  await session.remove(['status','lastFocus']);
  const prefs = await local.get(['enabled', 'port', 'token', 'pairingId', 'guestCards', 'guestOnly', ...siteKeys]);
  const { enabled, port, token, pairingId } = prefs;
  const valid = enabled === true && Number.isInteger(port) && port > 0 && port <= 65535 &&
    typeof token === 'string' && /^[!-~]{1,512}$/.test(token);
  if (previous?.hadTabs && (!valid || previous.port !== port || previous.token !== token)) {
    await request(previous, 'sync', { tabs: [] }).catch(() => {});
  }
  if (!valid) {
    if (previous) await stopObservers(patterns).catch(() => {});
    await session.remove(['names','notes','follows','hadTabs','lastFocus','client']);
    await local.remove('pairingId');
    return;
  }
  if (prefs.guestOnly === true || previous?.guestOnly) {
    await session.remove(['names','notes','follows']);
    await stopObservers(patterns).catch(()=>{});
  } else if (previous) await session.remove(['notes','follows']);
  const state = await session.get(['client','names','notes','follows','hadTabs']);
  // A Chrome extension reload discards session storage. Reuse only this
  // pairing's random id so our first sync replaces the old rows immediately.
  // Names, links, click bindings and tab ids never enter persistent storage.
  const validId = value => typeof value === 'string' &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
  const client = validId(pairingId) ? pairingId : validId(state.client) ? state.client : crypto.randomUUID();
  if (client !== pairingId) await local.set({ pairingId:client });
  if (client !== state.client) await session.set({ client });
  state.client = client;
  if (prefs.guestOnly === true) {
    // Immediately retire the desktop's previous snapshot before probing
    // any tab. On an offline pet the next ordinary sync retries this.
    const capabilities = await request({client,port,token},'sync',{tabs:[]}).catch(()=>null);
    state.visitorSupport = capabilities?.visitorTabs === true;
  }
  bridge = new Bridge(port, token, state, prefs);
  bridge.refresh(0);
  stopObservers(patterns.filter(url => !bridge.allows(url))).catch(() => {});
}

function reload() {
  configured = configured.then(configure).catch(() => {});
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if ('guestOnly' in changes) {
    // Revoke every ticket and stop a late sync before awaiting storage.
    if (bridge) { bridge.stop(); bridge.sent.clear(); bridge.reads.clear(); bridge.revision++; }
    reload();
  } else if (['enabled','port','token'].some(key => key in changes)) reload();
  else if ('guestCards' in changes || siteKeys.some(key => key in changes)) {
    if (bridge) bridge.changeSites(changes);
    else reload();
  }
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (['pet-chat-list','pet-chat-preview','pet-chat-review','pet-chat-focus','pet-chat-note','pet-chat-task','pet-group-workset','pet-group-follow'].includes(message?.type)) {
    configured.then(() => {
      if (!bridge || sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('options.html') ||
          sender.tab?.incognito || (sender.frameId != null && sender.frameId !== 0)) return false;
      if (bridge.guestOnly) {
        if (message.type==='pet-chat-list') return bridge.guestList();
        if (message.type!=='pet-chat-focus') return false;
      }
      if (message.type === 'pet-chat-preview') return bridge.previewCards();
      if (message.type === 'pet-chat-review') return bridge.reviewCard(message);
      if (message.type === 'pet-chat-note' || message.type === 'pet-chat-task')
        return bridge.setNote(message,message.type === 'pet-chat-task');
      if (message.type === 'pet-group-workset') return bridge.fileGroup(message);
      if (message.type === 'pet-group-follow')
        return typeof message.follow === 'boolean' && bridge.fileGroup(message,message.follow ? 'follow' : 'stop');
      return message.type === 'pet-chat-list' ? bridge.cards() :
        bridge.returnToCard(message.ticket,message.editId,message.position,message.backId);
    }).then(reply, () => reply(false));
    return true;
  }
  if (message?.type === 'pet-check-sites') {
    // Only the popup/options page, never content scripts or a website.
    configured.then(() => {
      if (!bridge || sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('options.html')) return reply(false);
      bridge.rescan = true;
      bridge.refresh(0);
      reply(true);
    }, () => reply(false));
    return true;
  }
  if (message?.type === 'pet-guest-changed' || message?.type === 'pet-ready') {
    configured.then(()=>{
      if (!bridge || sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab ||
          sender.tab.incognito || !bridge.allows(sender.url)) return reply(false);
      if (bridge.guestOnly) {
        if (message.type==='pet-guest-changed') bridge.forget(sender.tab.id);
        bridge.refresh();
        return reply(false);
      }
      reply(message.type==='pet-ready' && !chat(sender.tab)?.guest);
    },()=>reply(false));
    return true;
  }
  if (message?.type !== 'pet-project') return;
  configured.then(() => bridge?.setProject(message, sender)).then(ok => reply(!!ok), () => reply(false));
  return true;
});
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (!bridge || tab.incognito) return;
  if (!bridge.allows(tab.url)) {
    if (bridge.landing.has(id) || bridge.sent.has(id) || bridge.names[id] || bridge.checked.has(id)) {
      bridge.forget(id);
      bridge.refresh();
    }
    return;
  }
  if (bridge.guestOnly) {
    if (change.status || 'url' in change || 'groupId' in change || 'discarded' in change) {
      if (change.status === 'loading' || 'url' in change || 'groupId' in change || tab.discarded) bridge.forget(id);
      bridge.refresh();
    }
    return;
  }
  if (change.status === 'loading') {
    bridge.reads.delete(id);
    if (bridge.checked.delete(id)) bridge.refresh();
  }
  const identity = chat(tab);
  const old = bridge.sent.get(id) || bridge.names[id];
  if (!identity && !old) {
    if (!bridge.landing.has(id) || 'url' in change || change.status === 'complete') bridge.refresh();
    return;
  }
  // A quick move away and back can finish inside the coalescing window.
  // Invalidate the old click immediately, even if the next scan sees the
  // same URL and group again.
  const moved = old && 'groupId' in change && old.groupId !== change.groupId;
  if (old && (moved || !same(old, identity))) {
    bridge.forget(id);
    bridge.refresh();
  } else if ('url' in change || 'groupId' in change || 'discarded' in change || change.status === 'complete') {
    if (identity && ('url' in change || change.status === 'complete')) void bridge.readProject(id);
    bridge.refresh();
  }
});
function removed(id) {
  if (bridge && (bridge.landing.has(id) || bridge.sent.has(id) || bridge.names[id] || bridge.checked.has(id) || bridge.syncing)) {
    bridge.forget(id);
    bridge.refresh();
  }
}
// A background tab may not render its input until it becomes visible.
// Retry just this page on activation. No polling, injection or navigation.
chrome.tabs.onActivated?.addListener(({tabId}) => {
  const owner = bridge, row = owner?.sent.get(tabId);
  if (owner?.guestOnly) { if (row || owner.landing.has(tabId)) owner.refresh(); return; }
  if (!row || row.guest || row.target !== 'page') return;
  setTimeout(() => {
    if (bridge === owner && owner.sent.get(tabId)?.ticket === row.ticket &&
        owner.sent.get(tabId)?.target === 'page' && !owner.reads.has(tabId))
      void owner.readProject(tabId,true);
  },200);
});
chrome.tabs.onCreated.addListener(tab => { if (!tab.incognito && bridge?.allows(tab.url)) bridge.refresh(); });
chrome.tabs.onRemoved.addListener(removed);
chrome.tabs.onReplaced.addListener((_newId, oldId) => { removed(oldId); bridge?.refresh(); });
chrome.tabs.onAttached.addListener(() => bridge?.refresh());
chrome.tabGroups.onUpdated.addListener(group => configured.then(() => bridge?.groupChanged(group,false)));
chrome.tabGroups.onRemoved.addListener(group => configured.then(() => bridge?.groupChanged(group,true)));
chrome.runtime.onStartup.addListener(() => bridge?.refresh());
chrome.runtime.onInstalled.addListener(() => bridge?.refresh());
reload();
