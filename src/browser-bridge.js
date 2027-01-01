'use strict';

// A paired extension can report saved chats, plus optional linkless guest
// tabs. Guest tabs have no conversation ID or generic fallback URL.
// A click only selects a tab which the same client has already reported.
// No URL from a renderer, request parameter or chat message can select a tab.
const { randomUUID } = require('node:crypto');
// electron-builder ships hooks under Resources, beside app.asar.
const path = require('node:path');
const root = path.dirname(__dirname);
const distribution = path.basename(root) === 'app.asar' ? path.dirname(root) : root;
const { route, projectName } = require(path.join(distribution, 'hooks', 'chrome', 'routes.js'));
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function createBrowserBridge({ changed = () => {}, clock = Date.now } = {}) {
  const clients = new Map();
  let serial = 0, tokenReader, pairedWith;
  function invalidate() {
    if (tokenReader && pairedWith !== tokenReader()) {
      close();
      pairedWith = tokenReader = null;
    }
  }
  function respond(res, status, payload = {}) {
    if (!res || res.destroyed || res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
  }
  function finish(client, ok) {
    const job = client.job;
    if (!job) return;
    clearTimeout(job.timer);
    client.job = null;
    job.resolve(!!ok);
  }
  function release(client) {
    clearTimeout(client.expiry);
    finish(client, false);
    if (client.waiter) respond(client.waiter, 200);
    clients.delete(client.id);
  }
  function expire() {
    invalidate();
    for (const c of clients.values()) if (clock() - c.at >= 55000) release(c);
  }
  function list() {
    expire();
    return [...clients.values()].flatMap(c => [...c.tabs.values()].map(t => t.row));
  }
  function sendJob(client) {
    const { job, waiter } = client;
    if (!waiter || !job || job.sent || waiter.destroyed || waiter.writableEnded) return;
    client.waiter = null;
    job.sent = true;
    const target = job.row.projectSource === 'guest' ? { guest:true } : { link:job.row.link };
    respond(waiter, 200, { id:job.id, tab:job.tab, binding:job.binding, ...target });
  }
  async function jump(key, expected) {
    expire();
    for (const c of clients.values()) for (const [tab, { row, binding }] of c.tabs) {
      if (row.key !== key) continue;
      if (expected !== row.jumpId || c.job) return false;
      return new Promise(resolve => {
        c.job = { resolve, id:randomUUID(), row, tab, binding, timer:setTimeout(() => finish(c,false), 3700) };
        sendJob(c);
      });
    }
    return false;
  }
  function sync(id, tabs, token, guestTabs = [], visitorTabs = []) {
    expire();
    if (!Array.isArray(tabs) || tabs.length > 128 || !Array.isArray(guestTabs) ||
        !Array.isArray(visitorTabs) || guestTabs.length + visitorTabs.length > 128 ||
        (!clients.has(id) && clients.size >= 12)) return false;
    const c = clients.get(id) || { id, tabs:new Map() };
    const next = new Map();
    for (const t of tabs) {
      if (!t || !Number.isSafeInteger(t.tab) || t.tab < 0 || next.has(t.tab) ||
          typeof t.link !== 'string' || t.link.length > 512) return false;
      const match = route(t.link);
      if (!match || match.link !== t.link || match.source !== t.source) return false;
      const project = projectName(t.project,token);
      const origin = project && ['auto','group'].includes(t.projectSource) ? t.projectSource : 'none';
      const binding = t.binding;
      if (binding !== undefined && (typeof binding !== 'string' || !uuid.test(binding))) return false;
      const previous = c.tabs.get(t.tab);
      const old = previous?.binding === binding ? previous?.row : null;
      if (old && old.link === t.link && old.projectSource === origin && old.project === project) {
        next.set(t.tab, previous);
      } else {
        const uid = ++serial;
        next.set(t.tab, {binding,row:{ key:'browser:' + uid, jumpId:'b' + uid, source:t.source,
          project:origin === 'none' ? '' : project, projectSource:origin, link:t.link,
          session:'', status:'detected', detected:true, browser:true, updatedAt:clock() }});
      }
    }
    // The original ChatGPT card permits only a tab and binding. Other
    // signed-out sites have a separate schema with an optional group label.
    // No guest card ever has a URL or participates in userscript matching.
    function addGuest(t, source, group) {
      const { tab, binding } = t;
      if (!Number.isSafeInteger(tab) || tab < 0 || next.has(tab) ||
          typeof binding !== 'string' || !uuid.test(binding)) return false;
      const previous = c.tabs.get(tab);
      if (previous?.binding === binding && previous.row.projectSource === 'guest' &&
          previous.row.source === source && previous.row.project === group) {
        next.set(tab, previous);
      } else {
        const uid = ++serial;
        next.set(tab, {binding,row:{ key:'browser:' + uid, jumpId:'b' + uid, source,
          project:group, projectSource:'guest', hint:'#' + binding.slice(0,6),
          session:'', status:'detected', detected:true, browser:true, updatedAt:clock() }});
      }
      return true;
    }
    for (const t of guestTabs) {
      if (!t || Object.keys(t).length !== 2 || !addGuest(t,'chatgpt','')) return false;
    }
    for (const t of visitorTabs) {
      if (!t || Object.keys(t).length !== 4 || !['claude','grok','gemini','deepseek'].includes(t.source) ||
          typeof t.group !== 'string' || projectName(t.group,token) !== t.group ||
          !addGuest(t,t.source,t.group)) return false;
    }
    const revised = c.tabs.size !== next.size || [...next].some(([k,v]) => c.tabs.get(k)?.row !== v.row);
    if (c.job && next.get(c.job.tab)?.row !== c.job.row) finish(c,false);
    clearTimeout(c.expiry);
    if (next.size) {
      c.at = clock();
      c.tabs = next;
      c.expiry = setTimeout(() => { release(c); changed(); },55000);
      c.expiry.unref();
      clients.set(id,c);
    } else release(c);
    if (revised) changed();
    return true;
  }
  async function handle(req,res,getToken) {
    const token = getToken();
    const origin = req.headers.origin;
    if (!token || req.headers['x-pet-token'] !== token ||
        (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin))) {
      return respond(res,401);
    }
    invalidate();
    tokenReader = getToken;
    pairedWith = token;
    try {
      const url = new URL(req.url,'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/browser/wait') {
        expire();
        const c = clients.get(url.searchParams.get('client'));
        if (!c) return respond(res,409);
        if (c.waiter) respond(c.waiter,200);
        c.waiter = res;
        const timer = setTimeout(() => respond(res,200),19000);
        res.once('close', () => {
          clearTimeout(timer);
          if (c.waiter === res) c.waiter = null;
        });
        sendJob(c);
        return;
      }
      if (req.method !== 'POST') return respond(res,405);
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        if (body.length + chunk.length > 96000) return respond(res,413);
        body += chunk;
      }
      const data = JSON.parse(body);
      if (!data || !uuid.test(data.client) || typeof data.client !== 'string' || token !== getToken())
        return respond(res,400);
      if (url.pathname === '/browser/sync') {
        if (!sync(data.client,data.tabs,token,data.guestTabs,data.visitorTabs)) return respond(res,400);
        return respond(res,200,{ ok:true, guestTabs:true, visitorTabs:true });
      } else if (url.pathname === '/browser/ack') {
        expire();
        const c = clients.get(data.client);
        if (!c?.job?.sent || c.job.id !== data.id || typeof data.ok !== 'boolean') return respond(res,409);
        finish(c,data.ok);
      } else return respond(res,404);
      respond(res,200,{ok:true});
    } catch { respond(res,400); }
  }
  function close() {
    for (const c of clients.values()) release(c);
  }
  return { list, jump, handle, close };
}
module.exports = { createBrowserBridge };
