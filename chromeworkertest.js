'use strict';
// Run the extension's real service worker against the real loopback app.
// Only Chrome's tabs, windows, settings and events are in-memory fixtures.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');
const vm = require('node:vm');
const { startControlServer } = require('./src/server');
const { createBrowserBridge } = require('./src/browser-bridge');

const event = () => ({ addListener(fn) { this.emit = fn; } });
async function until(test, label) {
  const deadline = Date.now() + 4000;
  while (!test()) {
    if (Date.now() > deadline) assert.fail(label);
    await pause(15);
  }
}

async function run() {
  const token = randomUUID(), bridge = createBrowserBridge();
  const links = ['chatgpt.com/c/' + randomUUID(), 'claude.ai/chat/' + randomUUID(),
    'grok.com/c/' + randomUUID(), 'gemini.google.com/u/2/app/1234567890abcdef',
    'chat.deepseek.com/a/chat/s/' + randomUUID(), 'chatgpt.com/c/' + randomUUID()]
    .map(path => 'https://' + path);
  const tabs = links.map((url,i) => ({ id:10+i, windowId:20+i, url, active:false,
    index:i, title:'private title', groupId:i === 0 || i === 5 ? 8 : -1 }));
  tabs[0].url = links[0].replace('/c/', '/g/g-p-abcdef-private/c/') + '?private=1#ignored';
  tabs.push({ id:30, incognito:true, url:links[1] }, { id:31, url:'https://claude.ai/new' });
  const state = {}, prefs = { enabled:true, token }, calls = [];
  const find = id => tabs.find(tab => tab.id === id);
  let unavailable = false, groupTitle = '同名项目', renamed = '';
  const pageMessages = [];
  const receivers = new Map();
  const chrome = {
    storage: {
      local: {
        async setAccessLevel(o) { assert.equal(o.accessLevel, 'TRUSTED_CONTEXTS'); },
        async get() { return { ...prefs }; },
        async set(data) { Object.assign(prefs,structuredClone(data)); },
        async remove(key) { delete prefs[key]; }
      },
      session: {
        async get() { return structuredClone(state); },
        async set(data) { Object.assign(state, structuredClone(data)); },
        async remove(keys) { for (const key of [keys].flat()) delete state[key]; }
      },
      onChanged:event()
    },
    runtime:{ id:'test', getURL:path=>'chrome-extension://test/'+path, onStartup:event(), onInstalled:event(), onMessage:event() },
    tabs:{
      onActivated:event(), onUpdated:event(), onCreated:event(), onRemoved:event(), onAttached:event(), onReplaced:event(),
      async query() { return structuredClone(tabs); },
      async sendMessage(id,message,options) {
        pageMessages.push([id,message.type]);
        if (receivers.has(id)) return receivers.get(id)(message,options);
      },
      async get(id) {
        if (unavailable || !find(id)) throw new Error('Tab unavailable');
        return { ...find(id) };
      },
      async update(id, change) {
        assert.deepEqual({ ...change }, { active:true });
        calls.push(['tab',id]);
        find(id).active = true;
        return { ...find(id) };
      }
    },
    tabGroups:{
      onUpdated:event(), onRemoved:event(),
      async get(id) { assert.ok(id===8 || id===9); return { title:id===9 && renamed || groupTitle }; }
    },
    windows:{ async update(id, change) {
      assert.deepEqual({ ...change }, { focused:true });
      calls.push(['window',id]);
    } }
  };
  const script = name => readFileSync(join(__dirname, 'hooks', 'chrome', name), 'utf8');
  function startWorker() {
    const context = vm.createContext({ chrome, URL, fetch, AbortController, TextEncoder, crypto:require('node:crypto').webcrypto,
      setTimeout, clearTimeout, importScripts: name => vm.runInContext(script(name), context, { filename:name }) });
    vm.runInContext(script('worker.js'), context, { filename:'worker.js' });
    return context;
  }
  function closeTab(tab) {
    const index = tabs.indexOf(tab);
    assert.ok(index >= 0);
    tabs.splice(index,1);
    chrome.tabs.onRemoved.emit(tab.id, { windowId:tab.windowId, isWindowClosing:true });
  }
  function setToken(value) {
    const oldValue = prefs.token;
    prefs.token = value;
    chrome.storage.onChanged.emit({ token:{ oldValue, newValue:value } }, 'local');
  }
  const jump = row => bridge.jump(row.key, row.jumpId);
  const project = name => new Promise(resolve => chrome.runtime.onMessage.emit(
    { type:'pet-project', project:name, link:links[1] },
    { id:'test', frameId:0, tab:tabs[1], url:tabs[1].url }, resolve));
  const ready = tab => new Promise(resolve => chrome.runtime.onMessage.emit(
    {type:'pet-ready'}, {id:'test',frameId:0,tab,url:tab.url},resolve));
  function allow(source, value) {
    const key = 'allow.' + source;
    if (value === undefined) delete prefs[key];
    else prefs[key] = value;
    chrome.storage.onChanged.emit({[key]:{newValue:value}},'local');
  }
  let server, env;
  const waiting = () => vm.runInContext('bridge?.waiting', env);
  async function testSinglePageChat() {
    // This document started on /app. Chrome can keep the landing URL in
    // sender.url after the address bar and location.href have both changed.
    const landing = 'https://gemini.google.com/app';
    const url = landing + '/234567890abcdef1';
    const tab = {id:32,windowId:87,url:landing,groupId:-1};
    tabs.push(tab);
    const send = (message,frameId=0) => new Promise(resolve => chrome.runtime.onMessage.emit(
      message,{ id:'test',frameId,tab:{...tab},url:landing },resolve));
    let receive, label = '';
    const location = new URL(landing);
    const content = vm.createContext({
      location,URL,TextEncoder,crypto:require('node:crypto').webcrypto,
      navigator:{language:'en'},window:{addEventListener(){}},setTimeout,clearTimeout,
      document:{body:{},querySelectorAll:() => !label ? [] : [{
        closest:() => null, getClientRects:() => [{}], getAttribute:() => null, textContent:label
      }]},
      MutationObserver:class { observe() {} disconnect() {} },
      chrome:{runtime:{id:'test',onMessage:{addListener(fn){ receive=fn; }},sendMessage:send}}
    });
    vm.runInContext(script('routes.js'),content);
    vm.runInContext(script('project.js'),content);
    let scans = 0;
    receivers.set(tab.id,(message,options) => new Promise(resolve => {
      if (message.type === 'pet-project-rescan') {
        if (options.frameId !== 0 || Object.keys(message).length !== 1) return resolve(null);
        scans++;
      }
      if (!receive(message,{id:'test'},resolve)) resolve(null);
    }));
    tab.url = location.href = url;
    chrome.tabs.onUpdated.emit(tab.id,{url},tab);
    const source = () => state.status?.sources?.findLast(([site]) => site === 'gemini')?.[1];
    await until(() => state.status?.count === 7 && source() === 'none','SPA chat without label');
    assert.equal(scans,1);
    const nudge = {type:'pet-project',link:url,project:'Untrusted value'};
    assert.equal(await send(nudge,1),false);
    assert.equal(scans,1);
    label = 'Test project';
    assert.equal(await send(nudge),true);
    await until(() => source() === 'auto','Fresh label from the top frame');
    assert.equal(scans,2);
    assert.equal(bridge.list().at(-1).project,label);
    assert.ok(!JSON.stringify(state).includes('Untrusted value'));
    const row = bridge.list().at(-1);
    assert.equal(await jump(row),true);
    assert.deepEqual(calls.splice(0),[['tab',tab.id],['window',tab.windowId]]);
    // Reject mismatches and navigation between the scan and its reply.
    receivers.set(tab.id,async () => ({link:url,tag:'wrong scope',project:'Wrong'}));
    assert.equal(await send(nudge),false);
    receivers.set(tab.id,async () => ({link:links[3],tag:'',project:'Wrong'}));
    assert.equal(await send(nudge),false);
    receivers.set(tab.id,async () => {
      tab.pendingUrl = landing;
      return {link:url,tag:'',project:'Wrong'};
    });
    assert.equal(await send(nudge),false);
    assert.equal(bridge.list().at(-1).project,label);
    assert.equal(await jump(row),false);
    assert.deepEqual(calls,[]);
    receivers.delete(tab.id);
    closeTab(tab);
    await until(() => state.status?.count === 6,'SPA chat removed');
  }
  try {
    prefs.port = await new Promise((resolve,reject) => {
      server = startControlServer(0, () => assert.fail('Unexpected state event'), {
        browserBridge:bridge, getToken:() => token, onListen:resolve, onFatal:reject
      });
    });
    env = startWorker();
    await until(() => state.status?.count === 6, 'Six saved chats should be synced');
    assert.deepEqual(state.status.openSites, ['claude']);
    const check = url => new Promise(resolve => chrome.runtime.onMessage.emit({type:'pet-check-sites'}, {id:'test',url},resolve));
    assert.equal(await check(tabs[1].url),false);
    assert.equal(await check(chrome.runtime.getURL('options.html')),true);
    const guest = {id:40,url:'https://grok.com/?secret=anonymous',groupId:91};
    tabs.push(guest);
    chrome.tabs.onCreated.emit(guest);
    await until(()=>state.status?.openSites.includes('grok'),'Landing page detected');
    assert.equal(bridge.list().length,6);
    assert.ok(!JSON.stringify(state).includes('anonymous'));
    guest.url = 'https://example.org/';
    chrome.tabs.onUpdated.emit(guest.id,{url:guest.url},guest);
    await until(()=>!state.status?.openSites.includes('grok'),'Navigation clears guest');
    guest.url = 'https://chat.deepseek.com/sign_up';
    chrome.tabs.onUpdated.emit(guest.id,{url:guest.url},guest);
    await until(()=>state.status?.openSites.includes('deepseek'),'Signup is not a conversation');
    closeTab(guest);
    await until(()=>!state.status?.openSites.includes('deepseek'),'Closed guest gone');
    await testSinglePageChat();
    assert.deepEqual(bridge.list().map(row => row.link), links);
    assert.equal(new Set(bridge.list().map(row => row.source)).size,5);
    assert.ok(!JSON.stringify(bridge.list()).includes('private'));
    assert.equal(state.status.sources[0][1], 'group');
    assert.equal(state.status.sources[1][1], 'pending');
    assert.ok(await project(''));
    await until(() => state.status.sources[1][1] === 'none', 'Page checked, no project');
    assert.ok(await project('Project #abcdef12'));
    await until(() => state.status.sources[1][1] === 'code', 'Code is not a real project name');
    const named = state.status.named;
    assert.ok(await project('宅院'));
    await until(() => state.status.named === named + 1 && state.status.sources[1][1] === 'auto', 'Verified project name');
    assert.ok(!JSON.stringify(state.status).includes('宅院'));
    await until(() => bridge.list()[1]?.projectSource === 'auto', 'Automatic project label');
    const initial = bridge.list();
    assert.equal(initial[1].project,'宅院');
    assert.equal(initial[0].project,'同名项目');
    assert.equal(initial[0].project,initial[5].project);
    assert.notEqual(initial[0].key,initial[5].key);
    const popup = (m,fields={}) => new Promise(resolve => chrome.runtime.onMessage.emit(m,
      {id:'test',url:chrome.runtime.getURL('options.html'),frameId:0,...fields},resolve));
    const cards = {type:'pet-chat-list'};
    const preview = {type:'pet-chat-preview'};
    // A named Chrome group can mask a separate site label. The popup
    // only needs its category. Neither the hidden name nor a guessed
    // project should accompany the Chrome display name.
    assert.equal((await popup(cards))[0].pageType,'pending');
    const fromGroup = name => popup({type:'pet-project',project:name,link:links[0]},
      {url:tabs[0].url,tab:tabs[0]});
    for (const [text,expected] of [['','none'],['Project #abcdef12','code'],['Other project','auto'],['','none']]) {
      assert.ok(await fromGroup(text));
      await until(()=>state.status.sources[0][2]===expected,'Independent native project category');
      const groupedCard = (await popup(cards))[0];
      assert.equal(groupedCard.type,'group');
      assert.equal(groupedCard.pageType,expected);
      assert.equal(groupedCard.project,'同名项目');
      assert.equal(state.status.sources[0].length,3);
      assert.equal(bridge.list()[0].projectSource,'group');
      assert.ok(!/Other project|Project #abcdef12/.test(JSON.stringify([state.status,groupedCard,bridge.list(),prefs])));
    }
    console.log('PASS grouped site evidence, explicit names vs codes, empty checks, hidden secondary names');
    for (const sender of [{id:'other'},{frameId:1},{tab:{incognito:true}},{url:tabs[1].url}]) {
      assert.equal(await popup(cards,sender),false);
      assert.equal(await popup(preview,sender),false);
    }
    const previews = await popup(cards);
    const name = (row,text,sender,workset='') =>
      popup({type:'pet-chat-note',ticket:row.ticket,editId:row.editId,text,workset},sender);
    assert.equal(previews.length,6);
    assert.ok(!/https:|private|同名项目/.test(JSON.stringify(state.status)));
    assert.ok(!/https:|private|abcdef-private|binding/.test(JSON.stringify(previews)));
    const pick = row => popup({type:'pet-chat-focus',ticket:row.ticket,editId:row.editId});
    const control = {id:49,windowId:57,index:10,groupId:9,url:links[3]};
    const report = (access,project) => popup({type:'pet-project',link:control.url,access,project},
      {tab:control,url:control.url});
    tabs.push(control);
    chrome.tabs.onCreated.emit(control);
    await until(()=>state.status?.count===7,'Pending tab found');
    assert.equal((await popup(cards)).at(-1).target,'page');
    const review = (row,fields={},sender={}) => popup({type:'pet-chat-review',ticket:row.ticket,editId:row.editId,...fields},sender);
    const oldPage = (await popup(cards)).at(-1);
    const asks=()=>pageMessages.filter(([id,type])=>id===control.id&&type==='pet-project-rescan').length;
    const countBefore=asks();
    for (const sender of [{id:'other'},{frameId:1},{tab:{incognito:true}},{url:control.url}])
      assert.equal(await review(oldPage,{},sender),false);
    assert.equal(await review(oldPage,{editId:'obsolete'}),false);
    assert.equal(await review(oldPage,{position:1}),false);
    control.status='loading';
    assert.equal(await review(oldPage),'loading');
    control.status='complete';
    control.discarded=true;
    assert.equal(await review(oldPage),'sleeping');
    control.discarded=false;
    assert.equal(asks(),countBefore);
    receivers.set(control.id,async()=>{throw new Error('No receiver');});
    assert.equal(await review(oldPage),'silent');
    assert.equal(asks(),countBefore+1);
    assert.deepEqual(calls,[]);
    let access='page';
    receivers.set(control.id,async (message,options)=>{
      assert.deepEqual({...message},{type:'pet-project-rescan'});
      assert.deepEqual({...options},{frameId:0});
      return {link:control.url,project:'',tag:'',access};
    });
    assert.equal(await review(oldPage),'page');
    await until(()=>state.status?.sources.at(-1)?.[2]==='none','Focused site check under Chrome group');
    access='ready';
    chrome.tabs.onActivated.emit({tabId:control.id});
    await until(()=>state.status?.targets.at(-1)[1]==='ready','Tab activation restored the composer');
    assert.equal(await review(oldPage),false);
    assert.equal(await report('page',''),true);
    await until(()=>state.status?.targets.at(-1)[1]==='page','Preparing single-page check');
    assert.equal(await review(oldPage),'ready');
    console.log('PASS targeted old page review, unavailable receiver, suspension, trusted popup and activation recovery');
    assert.equal(await report('ready',''),true);
    await until(()=>state.status?.targets.at(-1)[1]==='ready','Composer confirmed');
    const beforeGate = (await popup(cards)).at(-1);
    assert.equal(beforeGate.target,'ready');
    assert.equal(await report('page',''),true);
    await until(()=>state.status?.targets.at(-1)[1]==='page','Pending before challenge');
    access='blocked';
    assert.equal(await review(beforeGate),'blocked');
    receivers.delete(control.id);
    assert.equal(await report('blocked','Login label'),true);
    assert.equal(await pick(beforeGate),false,'Access gate revokes the old ticket immediately');
    await until(()=>state.status?.count===6 && state.status.blocked.includes('gemini'),'Gate overrides named Chrome group');
    assert.equal(bridge.list().length,6);
    assert.ok(!JSON.stringify([state,bridge.list()]).includes('Login label'));
    assert.equal(await report('unknown',''),true);
    await until(()=>state.status?.count===7 && !state.status.blocked.includes('gemini'),'No previous gate after a fresh report');
    assert.equal((await popup(cards)).at(-1).target,'page','Unknown signal never means ready');
    assert.equal(await pick(beforeGate),false);
    closeTab(control);
    await until(()=>state.status?.count===6 && bridge.list().length===6,'Gate fixture removed');
    assert.deepEqual(calls,[]);
    console.log('PASS visible composer, page fallback, gate overrides named group, stale tab revoked and recovery');
    const task = (row,done,sender={}) => popup({type:'pet-chat-task',ticket:row.ticket,editId:row.editId,done},sender);
    const setStep = (row,step) => popup({type:'pet-chat-note',ticket:row.ticket,editId:row.editId,text:row.note,workset:row.workset,step});
    assert.ok(previews.every(r=>!r.preview));
    tabs[5].windowId=tabs[0].windowId;
    tabs[0].index=9;
    const snapshot=await popup(preview);
    assert.equal(snapshot.length,6);
    assert.equal(snapshot[0].ticket,previews[5].ticket);
    assert.equal(snapshot[1].ticket,previews[0].ticket);
    assert.ok(snapshot.every(r=>r.preview.caption==='private title'));
    assert.ok(!/https:|windowId|groupId|binding/.test(JSON.stringify(snapshot)));
    const selectPreview = row => popup({type:'pet-chat-focus',ticket:row.ticket,editId:row.editId,position:row.preview.position});
    assert.equal(await selectPreview(snapshot[0]),true);
    assert.deepEqual(calls.splice(0),[['tab',15],['window',20]]);
    tabs[0].index=0;
    tabs[5].windowId=25;
    assert.equal(await selectPreview(snapshot[1]),false,'Reject moved tabs even if their captions match');
    assert.deepEqual(calls,[]);
    assert.ok(!JSON.stringify([state,prefs,bridge.list(),await popup(cards)]).includes('private title'));
    const blocked = [token,'https://example.org/private','token=private','note\u202e','chatgpt.com/uc/other','a'.repeat(513)];
    blocked.forEach((s,i)=>{tabs[i].title=s;});
    assert.ok((await popup(preview)).every(r=>r.preview.caption===''));
    tabs.slice(0,6).forEach(t=>{t.title='private title';});
    tabs[0].pendingUrl=links[1];
    tabs[1].status='loading';
    tabs[2].incognito=true;
    tabs[3].discarded=true;
    assert.equal((await popup(preview)).filter(r=>r.preview).length,2);
    delete tabs[0].pendingUrl;
    delete tabs[1].status;
    delete tabs[2].incognito;
    delete tabs[3].discarded;
    console.log('PASS local-only tab titles, original window order, stale slots, private fields and trusted popup');
    // A guest link is local to its tab. Never make it a saved project or
    // let an older desktop bridge reject a batch of otherwise valid chats.
    const routes = require('./hooks/chrome/routes');
    const tempId = randomUUID(), tempLink = 'https://chatgpt.com/uc/' + tempId;
    const temp = {id:43, windowId:49, index:2, title:'PRIVATE-GUEST', groupId:8, url:tempLink + '/?test=private#not-sent'};
    assert.equal(routes.route(tempLink),null);
    assert.equal(routes.chat(temp).guest,true);
    assert.equal(routes.chat(temp).link,tempLink);
    for (const url of [tempLink,...links]) assert.equal(routes.chat({...temp,url:url+'?__cf_chl_tk=placeholder'}),null);
    for (const url of ['https://claude.ai/login','https://chat.deepseek.com/sign_in','https://grok.com/auth/login','https://gemini.google.com/verify'])
      assert.equal(routes.gated(url),true);
    for (const url of [tempLink + '/settings',tempLink + '/login','https://chatgpt.com/uc/',
          'https://chatgpt.com/uc/login', 'https://chatgpt.com/auth/login', 'https://chatgpt.com/uc/' + tempId.slice(0,-1),
          'https://chatgpt.com/g/g-p-123456/uc/' + tempId, 'https://chat.openai.com/uc/' + tempId,
          'https://claude.ai/uc/' + tempId, 'https://chatgpt.com.other.example/uc/' + tempId,
          'https://user@chatgpt.com/uc/' + tempId, 'https://chatgpt.com:444/uc/' + tempId])
      assert.equal(routes.chat({...temp,url}),null,url);
    assert.equal(routes.chat({...temp,incognito:true}),null);
    tabs.push(temp);
    chrome.tabs.onCreated.emit(temp);
    await until(()=>state.status?.count===7,'Guest beside six desktop tabs');
    assert.equal(state.status.named,named + 1);
    assert.equal(state.status.sources.at(-1)[1],'guest');
    assert.equal(await ready(temp),false);
    assert.ok(!pageMessages.some(([id,type])=>id===43 && type==='pet-project-rescan'));
    const guestRow = (await popup(cards)).at(-1);
    assert.equal(guestRow.type,'guest');
    assert.equal(guestRow.target,'guest');
    assert.equal(guestRow.pageType,undefined);
    assert.equal(await review(guestRow),false,'Never review a guest page');
    const withVisitor = await popup(preview);
    assert.ok(!withVisitor.at(-1).preview && !JSON.stringify(withVisitor).includes('PRIVATE-GUEST'));
    assert.equal(guestRow.project,'');
    assert.match(guestRow.suffix,/^[0-9a-f]{6}$/);
    assert.equal(await name(guestRow,'',{},'客人工作集'),true);
    const currentGuest = async () => (await popup(cards)).at(-1);
    const bare = await currentGuest();
    assert.equal(await task(bare,true),false);
    for (const bad of [42,null,'x'.repeat(49),'https://example.org','token: test','问\n好','ab\u202ecd',prefs.token])
      assert.equal(await setStep(bare,bad),false);
    assert.equal(await setStep(bare,'盘点库存'),true);
    const pendingStep = await currentGuest();
    assert.equal(pendingStep.done,false);
    assert.equal(await task(pendingStep,'yes'),false);
    assert.equal(await task(pendingStep,true,{url:temp.url}),false);
    assert.equal(await task(pendingStep,true),true);
    assert.equal(await task(pendingStep,true),false);
    assert.equal(await setStep(pendingStep,'换一个'),false);
    assert.equal(await pick(pendingStep),false);
    const marked = await currentGuest();
    assert.equal(marked.done,true);
    assert.equal(await name(marked,'新备注',{},marked.workset),true);
    const renamedGuest = await currentGuest();
    assert.equal(renamedGuest.done,true);
    assert.equal(renamedGuest.step,'盘点库存');
    assert.equal(await task(renamedGuest,false),true);
    assert.equal((await currentGuest()).done,false);
    assert.equal(await task(await currentGuest(),true),true);
    assert.equal(await setStep(await currentGuest(),'核对进价'),true);
    assert.equal((await currentGuest()).done,false);
    assert.equal(await setStep(await currentGuest(),''),true);
    assert.equal((await currentGuest()).step,undefined);
    assert.equal(await setStep(await currentGuest(),'核对进价'),true);
    assert.ok(!/盘点库存|核对进价/.test(JSON.stringify([prefs,state.status,state.lastFocus,bridge.list(),pageMessages])));
    assert.deepEqual(calls,[]);
    console.log('PASS next step validation, guest privacy, stale clicks, label-only edit, complete, reopen, replace and clear');
    const guestCard = (await popup(cards)).at(-1);
    assert.equal(guestCard.workset,'客人工作集');
    assert.equal(await pick(guestCard),true);
    assert.deepEqual(calls.splice(0), [['tab',43],['window',49]]);
    assert.deepEqual(bridge.list().map(e=>e.link),links);
    assert.ok(!JSON.stringify([prefs,state,bridge.list(),guestCard]).includes(tempLink));
    const previous = async () => (await popup(cards)).find(r=>r.backId);
    const back = (row,sender={}) => popup({type:'pet-chat-focus',ticket:row.ticket,editId:row.editId,backId:row.backId},sender);
    assert.equal(await pick(previews[3]),true);
    assert.deepEqual(calls.splice(0),[['tab',13],['window',23]]);
    const returnGuest = await previous();
    assert.equal(returnGuest.ticket,guestCard.ticket);
    assert.equal(await back(returnGuest,{url:tabs[3].url}),false);
    assert.equal(await back({...returnGuest,ticket:previews[2].ticket}),false);
    assert.equal(await back(returnGuest),true);
    assert.deepEqual(calls.splice(0),[['tab',43],['window',49]]);
    assert.equal(await back(returnGuest),false,'Reject stale history button');
    const returnGemini = await previous();
    assert.equal(returnGemini.ticket,previews[3].ticket);
    assert.equal(await pick(guestCard),true);
    assert.deepEqual(calls.splice(0),[['tab',43],['window',49]]);
    assert.equal((await previous()).backId,returnGemini.backId,'Same chat must not displace the alternate');
    assert.equal(await back(returnGemini),true);
    assert.deepEqual(calls.splice(0),[['tab',13],['window',23]]);
    assert.equal(await back(returnGuest),false,'Round trip must not revive a button');
    assert.ok(!JSON.stringify([state,prefs,bridge.list()]).includes(returnGemini.backId));
    assert.ok(!JSON.stringify([state,prefs,bridge.list()]).includes(returnGuest.backId));
    const offer = value => {
      prefs.guestCards = value;
      chrome.storage.onChanged.emit({guestCards:{newValue:value}},'local');
    };
    const guestTab = () => bridge.list().find(e=>e.projectSource==='guest');
    offer(true);
    await until(()=>state.status?.guestAccepted && guestTab(),'Desktop receives linkless guest');
    const desktopGuest = guestTab();
    assert.equal(desktopGuest.hint,'#'+(await popup(cards)).at(-1).suffix);
    assert.equal(desktopGuest.link,undefined);
    assert.equal(desktopGuest.project,'');
    assert.equal(desktopGuest.source,'chatgpt');
    assert.ok(!JSON.stringify([prefs,state,bridge.list()]).includes(tempId));
    assert.ok(!JSON.stringify(bridge.list()).includes('客人工作集'));
    assert.equal(await jump(desktopGuest),true);
    assert.deepEqual(calls.splice(0),[['tab',43],['window',49]]);
    assert.equal((await previous()).ticket,previews[3].ticket,'A desktop return also updates the pair');
    offer(false);
    await until(()=>!guestTab() && state.status?.count===7,'Revocation removes only the guest desktop card');
    assert.equal(await jump(desktopGuest),false);
    assert.equal((await popup(cards)).at(-1).workset,'客人工作集');
    offer(true);
    await until(()=>state.status?.guestAccepted && guestTab(),'Guest opts back in');
    const restored = guestTab();
    assert.notEqual(guestTab().key,desktopGuest.key);
    assert.equal(await jump(desktopGuest),false);
    temp.discarded = true;
    assert.equal(await jump(restored),false);
    delete temp.discarded;
    const changedGuest = 'https://chatgpt.com/uc/' + randomUUID();
    temp.pendingUrl = changedGuest;
    assert.equal(await jump(restored),false);
    assert.equal(await pick(guestCard),false);
    delete temp.pendingUrl;
    temp.url = changedGuest;
    chrome.tabs.onUpdated.emit(temp.id,{url:temp.url},temp);
    assert.equal(await pick(guestCard),false);
    assert.deepEqual(calls,[]);
    await until(()=>state.status?.count===7 && !state.notes?.[43],'Guest navigation clears manual workset');
    assert.equal(await previous(),undefined,'Changed chat clears previous target');
    assert.equal(await back(returnGemini),false);
    assert.deepEqual(calls,[]);
    console.log('PASS previous chat round trip, exact desktop and guest tabs, stale pair and private memory');
    assert.equal(await jump(restored),false);
    assert.ok(!/客人工作集|核对进价/.test(JSON.stringify(state)));
    assert.equal(await task(guestCard,true),false);
    closeTab(temp);
    await until(()=>state.status?.count===6,'Guest closes independently');
    assert.equal(await pick(guestCard),false);
    assert.deepEqual(bridge.list().map(e=>e.link),links);
    offer(false);
    console.log('PASS ChatGPT /uc/ guest, default private, opt-in desktop return, revocation, discard, stale navigation and mixed batch');
    // Two distinct named groups. Include a guest and a sign-in page, and
    // keep a pre-existing label and workset on different saved cards.
    const peers = [0,1,2].map(i=>({id:60+i,windowId:70,groupId:9,url:links[i]}));
    const demo = [...peers,{id:63,windowId:70,groupId:9,url:tempLink},
      {id:64,windowId:70,groupId:9,url:'https://claude.ai/new'}];
    tabs.push(...demo);
    chrome.tabs.onCreated.emit(peers[0]);
    await until(()=>state.status?.count===10 && bridge.list().length===9,'Second named group');
    const groupCards = async () => (await popup(cards)).slice(6,9);
    const file = (rows,workset='旧工作集',sender={}) => popup({type:'pet-group-workset',workset,
      members:rows.map(({ticket,editId})=>({ticket,editId}))},sender);
    const before = await groupCards();
    assert.equal(before[0].project,previews[0].project);
    assert.notEqual(before[0].groupKey,previews[0].groupKey);
    assert.equal(before[0].groupKey,before[2].groupKey);
    assert.equal((await popup(cards)).at(-1).groupKey,undefined);
    assert.equal(await name(before[0],'木桥'),true);
    assert.equal(await name(before[2],'',{},'保留不动'),true);
    assert.equal(await file(before),false,'Old edit IDs');
    assert.equal(await setStep((await groupCards())[0],'核对店名'),true);
    const latest = await groupCards();
    for (const members of [latest.slice(0,2),[...latest,previews[0]],[latest[0],latest[0],latest[2]]])
      assert.equal(await file(members),false);
    assert.equal(await file(latest,'旧工作集',{url:tabs[2].url}),false);
    assert.equal(await file(latest,'bad/label'),false);
    peers[0].pendingUrl = links[1];
    assert.equal(await file(latest),false);
    delete peers[0].pendingUrl;
    groupTitle = '改名';
    assert.equal(await file(latest),false);
    assert.equal(await task(latest[0],true),false);
    groupTitle = '同名项目';
    assert.deepEqual((await groupCards()).map(r=>r.workset).join(','),',,保留不动');
    assert.equal(await file(latest),2);
    assert.equal(await file(latest),false);
    const after = await popup(cards);
    assert.equal(after[6].note,'木桥');
    assert.equal(after[6].step,'核对店名');
    assert.equal(after[7].step,undefined);
    assert.equal(after[6].workset,'旧工作集');
    assert.equal(after[7].workset,'旧工作集');
    assert.equal(after[8].workset,'保留不动');
    assert.equal(after[9].workset,'');
    assert.equal(after[0].workset,'');
    assert.ok(!/旧工作集|保留不动|木桥/.test(JSON.stringify([prefs,state.status,bridge.list()])));
    assert.equal(await pick(latest[0]),false);
    const oldPeer = bridge.list()[6];
    peers[0].groupId = 8;
    assert.equal(await jump(oldPeer),false,'Direct desktop click must recheck group ID, even for an identical title');
    assert.deepEqual(calls,[]);
    chrome.tabs.onUpdated.emit(peers[0].id,{groupId:8},peers[0]);
    await until(()=>bridge.list()[6]?.jumpId!==oldPeer.jumpId,'Same name move rotates desktop binding');
    assert.equal(await jump(oldPeer),false);
    for (const tab of demo) closeTab(tab);
    await until(()=>state.status?.count===6 && bridge.list().length===6,'Group closed');
    assert.ok(!JSON.stringify(state).includes('旧工作集'));
    console.log('PASS group worksets, checked membership, private labels, guest exclusion and same-name desktop move');

    // Follow one live group, never its namesake. Only saved participants in
    // the exact current snapshot can opt in and never from a page script.
    const follow = (rows,on=true,sender={}) => popup({type:'pet-group-follow',workset:'跨站经营',follow:on,
      members:rows.map(({ticket,editId})=>({ticket,editId}))},sender);
    const fresh = links.slice(0,5).map((url,i)=>({url,id:80+i,windowId:100,groupId:9}));
    const visitor = {id:87,windowId:100,groupId:9,url:tempLink};
    const group9 = async () => (await popup(cards)).slice(6).filter(r=>r.type==='group');
    // Session storage changes before the group rescan and loopback sync.
    // A working rule or a cleared storage key alone does not mean that
    // Chrome's new membership has been published to the popup yet.
    const publishedGroup = async (following,label) => {
      await until(()=>{
        const settled = vm.runInContext('bridge && !bridge.syncing && !bridge.dirty && bridge.listVersion',env);
        return !!settled && state.status?.listVersion === settled && !!state.follows?.[9] === following;
      },label);
      const rows = await group9();
      assert.equal(rows.length,4,label);
      assert.ok(rows.every(row=>row.project===renamed && !!row.following===following),label);
      return rows;
    };
    tabs.push(fresh[0],visitor);
    chrome.tabs.onCreated.emit(fresh[0]);
    await until(()=>state.status?.count===8,'One candidate and an anonymous visitor');
    const firstMember = await group9();
    assert.equal(firstMember.length,1);
    assert.equal(firstMember[0].following,undefined);
    assert.equal(state.follows,undefined);
    assert.equal(await follow(firstMember,true,{url:fresh[0].url}),false);
    assert.equal(await follow(firstMember,'yes'),false);
    assert.equal(await follow(firstMember),true);
    assert.equal(await pick(firstMember[0]),false);
    assert.equal(await follow(firstMember,false),false);
    assert.ok(!JSON.stringify(state.follows).includes(groupTitle));
    assert.ok(!JSON.stringify([prefs,state.status,bridge.list()]).includes('跨站经营'));
    tabs.push(...fresh.slice(1));
    chrome.tabs.onCreated.emit(fresh[1]);
    await until(()=>state.status?.count===12,'Chats arrive from the other four providers');
    const arrivals = await group9();
    assert.equal(new Set(arrivals.map(r=>r.source)).size,5);
    assert.ok(arrivals.every(r=>r.automatic && r.workset==='跨站经营'));
    assert.equal((await popup(cards))[7].workset,'','Guest excluded');
    assert.equal((await popup(cards))[0].workset,'','Same name, different group');
    assert.equal(await file(arrivals),false);
    assert.equal(await name(arrivals[0],'摊位',{},'跨站经营'),true);
    assert.equal(await name(arrivals[1],'手动',{},'别的工作集'),true);
    assert.equal(await name(arrivals[2],'',{},''),true);
    const overrides = await group9();
    assert.ok(overrides[0].automatic && overrides[0].note==='摊位');
    assert.ok(!overrides[1].automatic && overrides[1].workset==='别的工作集');
    assert.ok(!overrides[2].automatic && overrides[2].workset==='');
    assert.equal(await follow(arrivals,false),false,'Manual edits invalidate old stop buttons');
    const beforeMove = bridge.list().at(-2);
    for (const groupId of [-1,9]) {
      fresh[3].groupId = groupId;
      chrome.tabs.onUpdated.emit(fresh[3].id,{groupId},fresh[3]);
    }
    assert.equal(await pick(overrides[3]),false,'No stale clicks on a quick out-and-back move');
    await until(()=>bridge.list().at(-2)?.jumpId!==beforeMove.jumpId,'Revalidate rapid move');
    assert.equal(await jump(beforeMove),false);
    assert.ok((await group9())[3].automatic);
    fresh[4].groupId = -1;
    chrome.tabs.onUpdated.emit(fresh[4].id,{groupId:-1},fresh[4]);
    await until(()=>state.status?.sources.at(-1)[1]!=='group','Move out of followed group');
    assert.equal((await popup(cards)).at(-1).workset,'');
    assert.equal(await pick(overrides[4]),false);
    assert.equal(await follow(await group9(),false),true);
    assert.equal(state.follows,undefined);
    const stopped = await group9();
    assert.equal(stopped[0].workset,'');
    assert.equal(stopped[0].note,'摊位');
    assert.equal(stopped[1].workset,'别的工作集');
    assert.equal(await pick(overrides[0]),false);
    assert.equal(await follow(stopped),true);
    assert.ok((await group9())[2].automatic,'Exclusion belongs only to the old rule');
    renamed='新标签组';
    chrome.tabGroups.onUpdated.emit({id:9,title:renamed});
    const afterRename = await publishedGroup(false,'Rename cancels rule');
    assert.equal(bridge.list()[6]?.project,renamed);
    assert.ok(afterRename.every(r=>!r.workset));
    assert.equal(await follow(afterRename),true);
    const followed = await publishedGroup(true,'Renamed group is live');
    const priorVersion = state.status.listVersion;
    const priorRule = state.follows[9].id;
    chrome.tabGroups.onRemoved.emit({id:9});
    const reused = await publishedGroup(false,'Old rule cannot apply to a reused group ID');
    assert.notEqual(state.status.listVersion,priorVersion);
    assert.ok(reused.every((r,i)=>!r.workset && r.ticket!==followed[i].ticket));
    assert.equal(await follow(followed),false,'Stale click must not re-enable a removed group');
    assert.equal(state.follows,undefined);
    assert.equal(await follow(reused),true,'One explicit follow on a fresh group snapshot');
    assert.notEqual(state.follows[9].id,priorRule);
    assert.equal(await follow(followed,false),false,'Old stop action must not remove the new rule');
    assert.ok((await publishedGroup(true,'New rule is active')).every(r=>r.automatic));
    console.log('PASS published group after removal, stale start and stop rejected, one explicit re-follow');
    for (const tab of fresh) closeTab(tab);
    await until(()=>state.status?.count===7 && !state.follows,'No eligible chats left in followed group');
    closeTab(visitor);
    renamed='';
    await until(()=>state.status?.count===6 && bridge.list().length===6,'No stale group entries');
    assert.deepEqual(calls,[]);
    console.log('PASS group following, five simulated providers, guest exclusion, manual overrides, stale buttons, moves, rename and cleanup');
    assert.equal(await popup({type:'pet-chat-focus',link:tabs[0].url,tab:10}),false);
    for (const [i,card] of previews.entries()) {
      assert.equal(card.suffix,links[i].slice(-6));
      assert.ok(card.ticket);
      assert.equal(await pick(card),true);
      assert.deepEqual(calls.splice(0), [['tab',10+i],['window',20+i]]);
    }
    assert.equal(previews[0].project,previews[5].project);
    assert.notEqual(previews[0].ticket,previews[5].ticket);
    for (const sender of [{id:'other'},{frameId:1},{tab:{incognito:true}},{url:tabs[0].url}]) {
      assert.equal(await name(previews[0],'Ignored',sender),false);
    }
    for (const label of ['x'.repeat(21), 'https://private', '<script>', 'a\u202eb', token, null, []])
      assert.equal(await name(previews[0],label),false);
    for (const folder of ['x'.repeat(33), 'https://private', '<script>', 'a\u202eb', token, null, []])
      assert.equal(await name(previews[0],'',{},folder),false);
    assert.equal(await name(previews[0],'白塔',{},'巷口灯市'),true);
    assert.equal(await name(previews[5],'红桥'),true);
    const labelled=await popup(cards);
    assert.equal(labelled[0].note,'白塔');
    assert.equal(labelled[5].note,'红桥');
    assert.ok(labelled[5].recent && !labelled[0].recent);
    assert.ok(!/白塔|红桥/.test(JSON.stringify([prefs,state.status,state.lastFocus,bridge.list()])));
    assert.ok(!/https:|private|同名项目/.test(JSON.stringify(state.notes)));
    assert.equal(labelled[0].workset,'巷口灯市');
    assert.equal(await name(previews[0],'Stale',{},'Mistake'),false);
    assert.equal(await pick(previews[0]),false);
    assert.equal(await name(labelled[5],''),true);
    assert.equal(await name(labelled[3],'',{},'巷口灯市'),true);
    const grouped = await popup(cards);
    assert.equal(grouped[3].workset,'巷口灯市');
    assert.equal(grouped[3].project,'');
    assert.equal(grouped[3].type,'pending');
    assert.equal(grouped[0].type,'group');
    assert.equal(grouped[0].project,'同名项目');
    assert.ok(!/巷口灯市/.test(JSON.stringify([prefs,state.status,state.lastFocus,bridge.list()])));
    assert.equal(await pick(grouped[3]),true);
    assert.deepEqual(calls.splice(0), [['tab',13],['window',23]]);
    assert.equal(await name(grouped[3],'',{},''),true);
    assert.equal((await popup(cards))[3].workset,'');
    assert.equal(await pick(grouped[3]),false);
    assert.equal((await popup(cards))[5].note,'');
    assert.deepEqual(calls,[]);
    // A group change while the panel is open must not switch to a stale entry.
    tabs[0].groupId = -1;
    assert.equal(await name(labelled[0],'Stale group'),false);
    assert.equal(await pick(labelled[0]),false);
    assert.deepEqual(calls,[]);
    // A rejected click schedules a rescan. Let it observe each transition
    // separately, including the round trip back to the same name or URL.
    await until(() => state.status?.sources[0][1] !== 'group' && bridge.list()[0]?.project !== '同名项目','Left tab group');
    assert.ok(!/白塔|巷口灯市/.test(JSON.stringify(state)));
    tabs[0].groupId = 8;
    chrome.tabGroups.onUpdated.emit();
    await until(() => state.status?.sources[0][1] === 'group' && bridge.list()[0]?.project === '同名项目','Rejoined tab group');
    assert.equal(await pick(previews[0]),false);
    assert.equal(await jump(initial[0]),false);
    const regrouped = (await popup(cards))[0];
    assert.notEqual(regrouped.ticket,previews[0].ticket);
    assert.equal(regrouped.note,'');
    assert.equal(await name(regrouped,'白塔',{},'巷口灯市'),true);
    const oldURL = tabs[5].url;
    tabs[5].url = tabs[1].url;
    assert.equal(await name(previews[5],'Stale location'),false);
    assert.equal(await pick(previews[5]),false);
    assert.deepEqual(calls,[]);
    await until(() => state.status?.sources[5][0] === 'claude' && bridge.list()[5]?.link === links[1],'Changed chat in tab');
    tabs[5].url = oldURL;
    chrome.tabs.onUpdated.emit(tabs[5].id,{url:oldURL},tabs[5]);
    await until(() => state.status?.sources[5][0] === 'chatgpt' && bridge.list()[5]?.link === oldURL,'Returned to original chat');
    assert.equal(await pick(previews[5]),false);
    assert.equal(await jump(initial[5]),false);
    assert.deepEqual(calls,[]);
    const rows = bridge.list();
    assert.equal(rows.length,6);
    for (const i of [1,2,3,4]) assert.equal(rows[i].jumpId,initial[i].jumpId);
    for (const [i,row] of rows.entries()) {
      assert.equal(await jump(row),true,row.source);
      assert.deepEqual(calls.splice(0), [['tab',10+i],['window',20+i]]);
    }
    unavailable = true;
    assert.equal(await jump(rows[2]),false);
    unavailable = false;
    assert.deepEqual(calls,[]);
    assert.equal(await jump(rows[2]),true);
    assert.deepEqual(calls.splice(0), [['tab',12],['window',22]]);
    // Same chat ID, but another ChatGPT project. Never activate a stale target.
    tabs[0].url = tabs[0].url.replace('abcdef-private','fedcba-other');
    assert.equal(await jump(rows[0]),false);
    assert.deepEqual(calls,[]);
    await until(() => bridge.list()[0]?.jumpId !== rows[0].jumpId, 'New scope needs new key');
    assert.ok(!/白塔|巷口灯市/.test(JSON.stringify(state)));
    assert.equal((await popup(cards))[0].note,'');
    assert.equal(await jump(rows[0]),false);
    assert.deepEqual(calls,[]);
    assert.ok(await project(''));
    await until(() => bridge.list()[1]?.projectSource === 'none', 'Cleared project label');
    assert.equal(await jump(rows[1]),false);
    // A new service worker keeps session storage but has no in-memory bindings.
    assert.ok(await project('宅院'));
    await until(() => bridge.list()[1]?.project === '宅院' && waiting(), 'Project restored before restart');
    const beforeRestart = bridge.list()[1], client = state.client;
    const group8 = async () => (await popup(cards)).filter(r=>r.type==='group');
    assert.equal(await follow(await group8()),true);
    assert.equal(await name((await popup(cards))[1],'Project review',{},'Work across sites'),true);
    assert.equal(await setStep((await popup(cards))[1],'Check review'),true);
    vm.runInContext('bridge.stop(); bridge = null',env);
    env = startWorker();
    await until(() => state.status?.count === 6 && waiting(), 'Worker restarted');
    assert.equal(state.client,client);
    assert.equal(bridge.list().length,6);
    assert.equal(bridge.list()[1].project,'宅院');
    assert.ok((await group8()).every(r=>r.workset==='跨站经营' && r.automatic));
    assert.equal(await follow(await group8(),false),true);
    console.log('PASS group following survives worker sleep after checking live membership');
    assert.equal((await popup(cards))[1].note,'Project review');
    assert.equal((await popup(cards))[1].workset,'Work across sites');
    assert.equal((await popup(cards))[1].step,'Check review');
    assert.equal(await jump(beforeRestart),false);
    assert.equal(await pick(previews[2]),false);
    assert.deepEqual(calls,[]);

    // Pausing a site stops both its chat and its SPA landing page. A stale
    // report or tab navigation must not revive it or another site's binding.
    const [kept,paused] = bridge.list();
    pageMessages.length = 0;
    const priorClaude = (await popup(cards)).find(row=>row.source==='claude');
    allow('claude',false);
    assert.equal(await name(priorClaude,'Revive'),false);
    assert.equal(await task(priorClaude,true),false);
    assert.ok(!/Project review|Work across sites|Check review/.test(JSON.stringify(state)));
    console.log('PASS next step retention on group filing and worker sleep, invalidation on rename, navigation and pause');
    assert.equal(await pick(priorClaude),false);
    assert.equal(await ready(tabs[1]),false);
    assert.equal(await ready(tabs[7]),false);
    assert.equal(await ready(tabs[0]),true);
    assert.equal(await project('Late private label'),false);
    chrome.tabs.onUpdated.emit(tabs[1].id,{status:'complete'},tabs[1]);
    await until(() => state.status?.count === 5,'Claude withdrawn');
    assert.ok(!state.names?.[11]);
    assert.ok(!state.status.openSites.includes('claude'));
    assert.ok(!bridge.list().some(r => r.source === 'claude'));
    assert.ok(!JSON.stringify(state).includes('Late private label'));
    assert.deepEqual(pageMessages.filter(([id]) => [11,30,31].includes(id)),
      [[11,'pet-project-off'],[31,'pet-project-off']]);
    assert.equal(await jump(paused),false);
    assert.equal(await jump(kept),true);
    assert.deepEqual(calls.splice(0),[['tab',10],['window',20]]);
    // A worker restart respects the local opt-out, even with open chats.
    vm.runInContext('bridge.stop(); bridge = null',env);
    env = startWorker();
    await until(() => state.status?.count === 5 && waiting(),'Pause survives worker restart');
    assert.equal(await ready(tabs[1]),false);
    allow('claude',undefined);
    await until(() => state.status?.count === 6 && waiting(),'Resume site');
    assert.equal(await ready(tabs[1]),true);
    assert.equal(bridge.list()[1].project,'');
    assert.ok(pageMessages.some(([id,type]) => id === 11 && type === 'pet-project-rescan'));
    assert.ok(await project('Fresh'));
    await until(() => bridge.list()[1]?.project === 'Fresh','Site receives fresh project');
    assert.equal(await jump(paused),false);
    assert.equal(await jump(bridge.list()[1]),true);
    assert.deepEqual(calls.splice(0),[['tab',11],['window',21]]);

    // Close and recreate the exact same URL and tab ID before the next sync.
    // The old click must not follow the replacement into its new window.
    const stale = bridge.list()[2], original = tabs[2];
    assert.equal(await name((await popup(cards))[2],'',{},'Temporary'),true);
    closeTab(original);
    const replacement = { ...original, active:false, windowId:42 };
    tabs.splice(2,0,replacement);
    chrome.tabs.onCreated.emit(replacement);
    assert.equal(await jump(stale),false);
    assert.deepEqual(calls,[]);
    await until(() => bridge.list()[2]?.jumpId !== stale.jumpId && waiting(), 'Replacement gets a fresh binding');
    const current = bridge.list()[2];
    assert.equal(current.link,stale.link);
    assert.equal((await popup(cards))[2].workset,'');
    assert.equal(await jump(current),true);
    assert.deepEqual(calls.splice(0), [['tab',12],['window',42]]);

    // Leave only incognito and unsaved chats. Cancel the long poll and clear
    // both the app's inventory and the extension's remembered project names.
    // The app resolves jump() on receipt of the ack, before Chrome necessarily
    // sees the HTTP response. Wait for a different request to be in flight.
    const finishingFocus = waiting();
    await until(() => waiting() && waiting() !== finishingFocus,'Long poll resumed after focus');
    const pending = waiting();
    assert.equal(await name((await popup(cards))[0],'Withdraw'),true);
    for (const tab of tabs.slice(0,6)) closeTab(tab);
    await until(() => state.status?.count === 0 && state.hadTabs === false, 'Last chat removed');
    assert.equal(pending.signal.aborted,true);
    assert.ok(!waiting());
    assert.deepEqual(state.names,{});
    assert.equal(state.notes,undefined);
    assert.deepEqual(bridge.list(),[]);
    assert.equal(await jump(current),false);

    // A desktop predating the guest capability acknowledges only saved tabs.
    // In a guest-only browser, don't report a pairing or keep a waiter alive.
    let packet;
    env.fetch = (url,options) => {
      assert.match(url,/\/sync$/);
      packet = JSON.parse(options.body);
      return Promise.resolve(new Response('{"ok":true}'));
    };
    const unsigned = [51,52].map(id => ({id,windowId:id+1,groupId:-1,
      title:'Private guest title',url:'https://chatgpt.com/uc/'+randomUUID()}));
    tabs.push(...unsigned);
    offer(true);
    await until(()=>state.status?.count===2 && packet,'Previous app responds');
    assert.equal(state.status.guestAccepted,false);
    assert.ok(!waiting());
    assert.deepEqual(packet.tabs,[]);
    assert.deepEqual(packet.guestTabs.map(t=>t.tab),[51,52]);
    for (const t of packet.guestTabs) assert.deepEqual(Object.keys(t).sort(),['binding','tab']);
    assert.ok(!JSON.stringify(packet).includes('Private guest title'));
    assert.equal(await pick((await popup(cards))[0]),true);
    assert.deepEqual(calls.splice(0),[['tab',51],['window',52]]);
    env.fetch = fetch;
    assert.equal(await popup({type:'pet-check-sites'}),true);
    await until(()=>state.status?.guestAccepted && bridge.list().length===2 && waiting(),'Guest-only pairing');
    const second = bridge.list()[1];
    assert.equal(await jump(second),true);
    assert.deepEqual(calls.splice(0),[['tab',52],['window',53]]);
    for (const tab of unsigned) closeTab(tab);
    await until(()=>state.status?.count===0 && !waiting(),'Last guest closes');
    assert.equal(await jump(second),false);
    offer(false);
    console.log('PASS older app fallback, guest-only pairing, anonymous payload, exact second tab and last guest cleanup');

    tabs.push(replacement);
    chrome.tabs.onCreated.emit(replacement);
    await until(() => state.status?.count === 1 && waiting(), 'Reopened chat restarts polling');
    const reopened = bridge.list()[0];
    assert.equal(reopened.link,current.link);
    assert.equal(await jump(current),false);

    // An extension update clears storage.session even with the pet running.
    // There must be exactly one live card, with a fresh click binding.
    vm.runInContext('bridge.stop(); bridge = null',env);
    for (const key of Object.keys(state)) delete state[key];
    env = startWorker();
    await until(() => state.status?.count === 1 && waiting(), 'Extension reloaded');
    assert.equal(state.client,client);
    assert.deepEqual(Object.keys(prefs).sort(),['enabled','guestCards','pairingId','port','token']);
    assert.equal(prefs.guestCards,false);
    assert.equal(bridge.list().length,1);
    assert.equal(await jump(reopened),false);
    const afterReload = bridge.list()[0];
    assert.equal(afterReload.link,reopened.link);
    assert.notEqual(afterReload.jumpId,reopened.jumpId);

    // Exercise a real HTTP rejection and settings-driven reconnection without
    // waiting for the worker's background retry interval.
    setToken(randomUUID());
    await until(() => state.status?.error === true, 'Invalid token rejected');
    assert.deepEqual(bridge.list(),[]);
    assert.ok(!waiting());
    setToken(token);
    await until(() => state.status?.count === 1 && waiting(), 'Connection recovered after re-pairing');
    assert.equal(await jump(reopened),false);
    assert.deepEqual(calls,[]);
    assert.equal(await jump(bridge.list()[0]),true);
    assert.deepEqual(calls.splice(0), [['tab',12],['window',42]]);
    const last = bridge.list()[0];
    for (const site of ['chatgpt','claude','gemini','deepseek','grok']) allow(site,false);
    await until(() => state.status?.count === 0 && !waiting(), 'All sites paused');
    assert.equal(bridge.list().length,0);
    assert.equal(await jump(last),false);
    allow('grok',true);
    await until(() => state.status?.count === 1 && waiting(), 'Grok only');
    assert.equal(await jump(last),false);
    assert.equal(await name((await popup(cards))[0],'Disconnect',{},'Local only'),true);
    // Strict mode never inherits ordinary approval, group or label evidence.
    const prior = (await popup(cards))[0], oldDesktop=bridge.list()[0];
    const strict = value=>{
      prefs.guestOnly=value;
      chrome.storage.onChanged.emit({guestOnly:{newValue:value}},'local');
    };
    strict(true);
    await until(()=>state.status?.guestOnly && state.status.count===0 && !bridge.list().length,'Guest-only reset');
    assert.equal(await pick(prior),false);
    assert.equal(await jump(oldDesktop),false);
    assert.equal(state.notes,undefined);
    assert.equal(state.names,undefined);
    assert.equal(await popup(preview),false);
    for (const provider of ['chatgpt','gemini','claude','deepseek']) allow(provider,true);
    offer(true);
    const guestGem={id:75,windowId:35,groupId:8,status:'complete',url:'https://gemini.google.com/app/ab89123456789012'};
    const guestGPT={id:76,windowId:36,groupId:-1,status:'complete',url:'https://chatgpt.com/uc/'+randomUUID()};
    const reported=[guestGem,guestGPT];
    const fixtures=[...reported,
      {...guestGem,id:77,url:links[3]}, // /u/2/ account route
      {...guestGem,id:78,url:guestGem.url+'?authuser=0'},
      {...guestGem,id:79,url:links[1]}, // account / blocked
      {...guestGem,id:80,url:links[4]}, // receiver from another document
      {...guestGem,id:81,url:links[5]}, // signed-in ChatGPT route
      {...guestGem,id:82,discarded:true},
      {...guestGem,id:83,url:links[2]} // old document without a receiver
    ];
    let proof='guest';
    for (const t of fixtures){
      if(t.id===83) continue;
      receivers.set(t.id,async (message,options)=>{
        if(message.type!=='pet-guest-check')return;
        assert.equal(options.frameId,0);
        assert.deepEqual(Object.keys(message),['type']);
        return {signal:t.id===79?'blocked':t.id===75?proof:'guest',
          tag:t.id===80?'wrong':await require('./hooks/chrome/routes').scopeTag(t.url)};
      });
    }
    tabs.push(...fixtures);
    // Inspect only the synthetic loopback traffic for the two test cards.
    const guestPackets=[];
    env.fetch=(url,options)=>{
      if(url.endsWith('/sync'))guestPackets.push(JSON.parse(options.body));
      return fetch(url,options);
    };
    chrome.tabs.onCreated.emit(guestGem);
    await until(()=>state.status?.guestOnly && state.status.count===2 && waiting(),'Two verified guest routes');
    assert.ok(state.status.excluded.some(r=>r.includes('blocked')));
    assert.ok(state.status.excluded.some(r=>r.includes('silent')));
    assert.ok(state.status.excluded.some(r=>r.includes('route')));
    const isolated=await popup(cards);
    assert.deepEqual(Array.from(isolated,r=>r.source),['gemini','chatgpt']);
    assert.ok(isolated.every(r=>r.verifiedGuest && r.type==='guest'));
    assert.equal(isolated[0].project,groupTitle);
    assert.equal(await name(isolated[0],'Should fail'),false);
    assert.ok(!JSON.stringify([state,isolated,bridge.list()]).includes(guestGPT.url));
    assert.ok(!JSON.stringify([state,isolated,guestPackets,bridge.list()]).includes(guestGem.url));
    assert.ok(guestPackets.some(p=>p.visitorTabs?.length===1 && !p.tabs.length));
    assert.equal(state.status.visitorAccepted,true);
    const gemCard=bridge.list().find(x=>x.source==='gemini');
    assert.equal(gemCard.projectSource,'guest');
    assert.equal(gemCard.hint,'#'+isolated[0].suffix);
    assert.equal(gemCard.project,groupTitle);
    assert.equal(gemCard.link,undefined);
    assert.equal(bridge.list().find(x=>x.source==='chatgpt').hint,'#'+isolated[1].suffix);
    assert.ok(!pageMessages.some(([id,kind])=>id>=75 && kind==='pet-project-rescan'));
    assert.ok(!pageMessages.some(([id,kind])=>[77,78,81,82].includes(id)&&kind==='pet-guest-check'));
    assert.equal(await jump(gemCard),true);
    assert.equal(await pick(isolated[1]),true);
    assert.deepEqual(calls.splice(0),[['tab',75],['window',35],['tab',76],['window',36]]);
    proof='blocked';
    assert.equal(await pick(isolated[0]),false,'Reconfirm current access on every jump');
    assert.deepEqual(calls,[]);
    await until(()=>state.status?.count===1 && bridge.list().length===1,'Blocked SPA revoked');
    proof='guest';
    await popup({type:'pet-check-sites'});
    await until(()=>state.status?.count===2 && bridge.list().length===2,'Verified after site check');
    assert.equal(await pick(isolated[0]),false,'Revoked ticket cannot be reused');
    receivers.delete(guestGPT.id);
    assert.equal((await popup(cards)).length,1,'No receiver, no card');
    assert.equal(await pick(isolated[1]),false);
    offer(false);
    // Disable pairing with a modern peer, then start with a pre-upgrade
    // desktop. A fresh capability handshake is required for every pairing.
    await until(()=>!bridge.list().some(row=>row.source==='chatgpt'),'No legacy cards');
    await vm.runInContext('configured',env);
    const oldPackets=[];
    env.fetch=(url,options)=>{
      if(!url.endsWith('/sync')) return fetch(url,options);
      oldPackets.push(JSON.parse(options.body));
      return Promise.resolve(new Response('{"ok":true,"guestTabs":true}'));
    };
    strict(true);
    await until(()=>state.status?.guestOnly && state.status.count===1 && state.status.visitorAccepted===false &&
      oldPackets.length>=2,'Older pet receives empty snapshot');
    assert.ok(oldPackets.every(p=>!p.tabs.length && !p.visitorTabs));
    assert.ok(!JSON.stringify(oldPackets).includes(guestGem.url));
    assert.ok(!waiting());
    assert.equal(await pick((await popup(cards))[0]),true);
    assert.deepEqual(calls.splice(0),[['tab',75],['window',35]]);
    env.fetch=fetch;
    await popup({type:'pet-check-sites'});
    await until(()=>state.status?.visitorAccepted && bridge.list().length===1 && waiting(),'Upgrade on the next review');
    assert.equal(await jump(gemCard),false);
    console.log('PASS same guest numbers, no guest URL, extension-only fallback and capability recovery');
    for(const t of fixtures){receivers.delete(t.id);closeTab(t);}
    await until(()=>state.status?.count===0 && !bridge.list().length,'Last verified guest closes');
    strict(false);
    await until(()=>state.status?.count===1 && !state.status.guestOnly && bridge.list().length===1,'Ordinary behavior restored');
    console.log('PASS guests only, active guest proofs, missing receiver, account and gate refusal, desktop return and revoked tickets');
    prefs.enabled = false;
    chrome.storage.onChanged.emit({enabled:{}},'local');
    await vm.runInContext('configured',env);
    assert.equal(prefs.pairingId,undefined);
    assert.equal(state.client,undefined);
    assert.equal(state.notes,undefined);
    assert.deepEqual(bridge.list(),[]);
    console.log('PASS workset privacy, exact switch, stale edits, worker recovery, opt-out and close/reuse');
    console.log('PASS Chrome worker + HTTP, five providers, same-name projects, exact tabs, stale scope, restart, extension update, close/reuse and re-pairing');
  } finally {
    prefs.enabled = false;
    chrome.storage.onChanged.emit?.({ enabled:{} },'local');
    if (chrome.storage.onChanged.emit) await vm.runInContext('configured',env);
    bridge.close();
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
