'use strict';
const { app, BrowserWindow, dialog, nativeImage, shell } = require('electron');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  assert = require('assert/strict');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-companion-ui-'));
app.setPath('userData', scratch);
process.env.PET_PORT = '17439';
process.env.PET_TOKEN = 'isolated-ui-test';
fs.writeFileSync(
  path.join(scratch, 'pet-config.json'),
  JSON.stringify({
    hidden: true,
    hotkey: '',
    confirmHotkey: '',
    muted: true,
    notifyWhenHidden: false,
    discoverTools: false,
    wander: false,
    autoUpdate: false,
    token: 'saved-token'
  })
);
// Exercise the actual task manager and IPC, but never launch a browser or editor.
const opened = [];
let rejectSwitch = true;
const mockOpen = async url => {
  opened.push(url);
  if (rejectSwitch) throw new Error('Simulated unavailable target');
};
shell.openExternal = mockOpen;
assert.equal(shell.openExternal, mockOpen);
require('../src/main');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(label, check) {
  const end = Date.now() + 3000;
  while (Date.now() < end) {
    if (await check()) return;
    await pause(40);
  }
  assert.fail('Timed out waiting for ' + label);
}
setTimeout(() => {
  console.error('Companion UI test timed out');
  app.exit(1);
}, 45000).unref();
app.whenReady().then(async () => {
  await pause(500);
  const errors = [];
  const win = new BrowserWindow({
    show: false,
    width: 480,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, '../src/stats-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) errors.push(message);
  });
  const run = (code) => win.webContents.executeJavaScript(code);
  const visit = page => run("document.querySelector('nav [data-page=" + page + "]').click()");
  const clickAction = type => run("document.querySelector('#companion [data-type=" + type + "]').click()");
  const status = () => run("document.getElementById('companion-status').textContent");
  try {
    const { decodeSprite } = require('../src/sprite-image');
    assert(
      await decodeSprite(
        Buffer.from(
          'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
          'base64'
        ),
        'image/gif',
        { nativeImage, BrowserWindow }
      )
    );
    assert.equal(
      await decodeSprite(Buffer.from('invalid'), 'image/gif', {
        nativeImage,
        BrowserWindow
      }),
      false
    );
    // Exercise both languages even on hosts whose Electron locale is fixed.
    const renderer = path.join(__dirname, '../src/renderer');
    for (const language of ['zh-CN', 'en-US']) {
      const zh = language.startsWith('zh');
      await win.loadFile(path.join(renderer, 'stats.html'), { query: { lang: language } });
      await pause(300);
      assert.equal(await run('document.documentElement.lang'), zh ? 'zh-CN' : 'en');
      assert.equal(await run("document.querySelector('header h1 span').textContent"), zh ? '桌面宠物' : 'Desktop Pet');
      assert.equal(await run('document.title'), zh ? '伙伴中心' : 'Companion center');
      assert.match(await run("document.querySelector('nav [data-page=inbox]').textContent"),
        zh ? /^(AI 任务|助手任务)$/ : /^AI tasks$/);
      const text = await run("document.getElementById('companion').textContent + document.getElementById('activity').textContent");
      assert.match(text, zh ? /会话与确认请求/ : /Sessions & prompts/);
      assert.match(text, zh ? /今天还没有活动记录/ : /No activity yet today/);
      assert.match(text, zh ? /工作时长/ : /Active in 7 days/);
      assert.doesNotMatch(text, zh ? /Connection|Sessions & prompts|Focus recaps|No activity|Nothing yet|Minimal|Working/ : /会话与确认请求|专注回顾|暂无动态/);
      await visit('inbox');
      assert(await run("document.getElementById('task-board').offsetHeight > 0"));
      assert.match(await run("document.getElementById('tasks-title').textContent"), zh ? /会话与确认请求/ : /Sessions & prompts/);
      assert.equal(await run("document.getElementById('discovery-toggle').getAttribute('aria-checked')"), 'false');
      assert.match(await run("document.getElementById('discovery-note').textContent"), zh ? /不读取对话或命令参数/ : /never reads conversations or command arguments/);
      await clickAction('quietFocus');
      await pause(200);
      assert.match(await status(), zh ? /请先在小花园里开始专注/ : /Start a focus session first/);
      const activity = await run(`(() => {
        window.dispatchEvent(new CustomEvent('activity-refresh', {detail:{
          totals:{tasks:1,activeMs:61000}, lifetimeTasks:1,
          days:[{date:'2026-12-25',tasks:1,activeMs:61000}],
          perAi:[{name:'Claude',tasks:1,activeMs:61000,confirms:0,errors:0}],
          events:[{source:'claude',name:'Claude',kind:'done',at:Date.now()-90000,text:'finished a task'}]
        }}));
        return document.getElementById('activity').textContent + document.querySelector('#chart .day').title;
      })()`);
      assert.match(activity, zh ? /周五/ : /Fri/);
      assert.match(activity, zh ? /完成了一项任务/ : /finished a task/);
      assert.match(activity, zh ? /分钟前/ : /ago/);
      assert.match(activity, /Claude/);
      assert.doesNotMatch(activity.replaceAll('Claude', ''), zh ? /[a-z]/i : /[\u4e00-\u9fff]/u, 'Unexpected activity language');
    }
    await win.loadFile(path.join(renderer, 'stats.html'));
    await pause(500);
    assert(
      await run(
        "!!document.querySelector('#companion section[data-page=inbox]')"
      )
    );
    assert(await run("document.getElementById('garden').offsetHeight > 0"));
    assert.equal(await run("document.querySelectorAll('#flowers .missing').length"), 7);
    await run("document.querySelector('[data-kind=pet]').click()");
    await pause(150);
    await run("document.querySelector('[data-kind=treat]').click()");
    await pause(400);
    assert.equal((await run('window.statsAPI.companion()')).garden.blooms,1);
    assert.equal(await run("document.querySelectorAll('#flowers .missing').length"),6);
    assert.equal(await run("document.querySelectorAll('#care-actions .cared').length"),2);
    assert(await run("document.querySelector('#bloom').children.length > 0"));
    win.setSize(360,650);
    await pause(200);
    for (const tab of ['garden','setup','inbox','activity']) {
      await visit(tab);
      assert(await run("document.documentElement.scrollWidth <= innerWidth"),tab+' overflow');
    }
    win.setSize(480,760);
    await visit('garden');
    await pause(350);
    fs.writeFileSync(path.join(scratch,'garden.png'), (await win.webContents.capturePage()).toPNG());
    console.log('Garden screenshot:', path.join(scratch, 'garden.png'));
    await visit('setup');
    await clickAction('setupCommand');
    await pause(200);
    assert(await run('!!document.querySelector("#companion textarea")'));
    await visit('inbox');
    assert(await run('!document.querySelector("#companion textarea")'));
    const post = (body) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port: 17439,
            path: '/state',
            method: 'POST',
            headers: {
              'X-Pet-Token': process.env.PET_TOKEN,
              'Content-Type': 'application/json'
            }
          },
          (res) => {
            res.resume();
            res.on('end', () =>
              res.statusCode === 200
                ? resolve()
                : reject(new Error('HTTP ' + res.statusCode))
            );
          }
        );
        req.on('error', reject);
        req.end(JSON.stringify(body));
      });
    await post({
      source: 'test',
      session: 'one',
      event: 'start',
      mood: 'working',
      project: 'Example project'
    });
    await pause(1200);
    await post({
      source: 'test',
      session: 'one',
      event: 'confirm',
      mood: 'thinking',
      text: 'Allow test?',
      link: 'https://example.com'
    });
    await pause(3200);
    assert(
      await run(
        "document.getElementById('companion').textContent.includes('Example project')"
      )
    );
    assert(
      await run(
        "document.getElementById('companion').textContent.includes('Allow test?')"
      )
    );
    await clickAction('ack');
    await pause(300);
    assert((await run('window.statsAPI.companion()')).prompts[0].acked);
    assert.match(await run("document.querySelector('#task-list .task-meta').textContent"), /Read|已读/);
    assert.deepEqual(opened, [], 'Reading a request must not follow its target');
    await visit('setup');
    await clickAction('test');
    await pause(400);
    assert.match(await status(), /passed|身份验证通过/);
    assert((await run('window.statsAPI.companion()')).diagnostics.lastTest.ok);
    await visit('inbox');
    await run(`document.querySelector('#companion [data-type=snooze][data-minutes="15"]').click()`);
    await pause(200);
    assert((await run('window.statsAPI.companion()')).diagnostics.quiet);
    await post({
      source: 'test',
      session: 'one',
      event: 'done',
      mood: 'happy',
      text: 'Done'
    });
    await pause(3200);
    assert.equal(
      await run("document.getElementById('week-tasks').textContent"),
      '1'
    );
    const report = await run('window.statsAPI.get()');
    assert(report.perAi[0].activeMs >= 1000);
    assert.equal(report.events[0].kind, 'done');

    // Two identical requests from separate projects must keep independent
    // destinations. "one" remains a recent result from the previous check.
    const pending = (session, project) => ({
      source: 'test', session, project, event: 'confirm', mood: 'thinking',
      text: 'Allow shared action?', link: 'https://example.invalid/private-' + session
    });
    const alpha = pending('a', 'Alpha');
    const beta = pending('b', 'Beta');
    await post(alpha);
    await post(beta);
    await post({source:'test', session:'c', project:'Gamma', event:'start', mood:'working'});
    const card = project => `[...document.querySelectorAll('#task-list article')].find(el =>
      el.querySelector('.task-title').textContent.includes(${JSON.stringify(project)}))`;
    const cardClick = (project, action) => run(`${card(project)}.querySelector('[data-type=${action}]').click()`);
    const snapshot = () => run('window.statsAPI.companion()');
    const rows = () => run("Array.from(document.querySelectorAll('#task-list article'), el => el.dataset.state)");
    const loadTasks = async query => {
      await win.loadFile(path.join(renderer, 'stats.html'), {query});
      await until('four distinct task rows', async () => (await rows()).length === 4);
      assert.deepEqual(await rows(), ['confirm','confirm','busy','done']);
    };
    await loadTasks({page:'garden', lang:'en'});
    assert(await run("document.getElementById('garden').offsetHeight > 0"), 'Respect an explicit garden request');
    await cardClick('Alpha', 'jumpTask');
    win.webContents.send('change-page', 'inbox');
    await until('tray route to the task list', () => run("document.getElementById('task-board').offsetHeight > 0"));
    assert.deepEqual(opened, [], 'A hidden task list must never open a link');
    assert.equal(await run("document.querySelector('#waiting').textContent.trim()"), '2');
    assert.match(await run(card('Alpha') + '.textContent'), /Session a/);
    assert.match(await run(card('Beta') + '.textContent'), /Session b/);
    assert.equal(await run(card('Gamma') + ".querySelector('[data-type=jumpTask]') === null"), true);
    assert.match(await run(card('Gamma') + '.textContent'), /No return link/);
    assert.doesNotMatch(await run("document.querySelector('#task-board').outerHTML"),
      /example\.invalid|private-[ab]|isolated-ui-test|test\|[ab]/);
    const firstSnapshot = await snapshot();
    assert.equal(firstSnapshot.discovery.enabled, false);
    assert.equal(firstSnapshot.prompts.length, 2);
    for (const p of firstSnapshot.prompts) assert(p.canJump && p.jumpId && !p.acked && !('link' in p));
    assert(!firstSnapshot.sessions.some(s => 'link' in s));
    const oldId = firstSnapshot.prompts.find(p => p.session === 'a').jumpId;

// Keep OS windows hidden even as we exercise the actual pet and popup IPC.
    const pet = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/index.html'));
    assert(pet && !pet.isVisible());
    // Opt-in test for an isolated Linux desktop (e.g. xvfb-run).
    const desktop = process.platform === 'linux' && process.env.PET_TEST_VIRTUAL_DESKTOP === '1';
    const keepHidden = (_event, w) => {
      if (!desktop) w.show = w.showInactive = () => {};
      w.webContents.setAudioMuted(true);
      w.webContents.setBackgroundThrottling(false);
    };
    keepHidden(null, pet);
    app.on('browser-window-created', keepHidden);
    const petRun = code => pet.webContents.executeJavaScript(code);
    const bell = () => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/quick.html'));
    const mini = code => bell().webContents.executeJavaScript(code);
    const press = selector => mini('document.querySelector(' + JSON.stringify(selector) + ').click()');
    const openBell = async () => {
      const hit = await petRun("(() => {const b=document.getElementById('quick-badge'),r=b.getBoundingClientRect(),x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2); return {x,y,ok:b.contains(document.elementFromPoint(x,y))}})()");
      assert(hit.ok, 'the bell must receive the pointer at its visible centre');
      if (desktop) {
        pet.show();
        pet.focus();
        await until('visible pet', () => pet.isVisible());
        for (const type of ['mouseMove','mouseDown','mouseUp']) {
          pet.webContents.sendInputEvent({ type, x:hit.x,y:hit.y,button:'left',clickCount:1 });
        }
      } else await petRun("document.getElementById('quick-badge').click()");
      await until('quick task list', async () => !!bell() && !bell().webContents.isLoadingMainFrame() &&
        (await mini("!!document.querySelector('.row')")));
      if (desktop) {
        await until('visible panel', () => bell()?.isVisible());
        const b=bell().getBounds(), a=require('electron').screen.getDisplayMatching(b).workArea;
        assert(b.x>=a.x && b.y>=a.y && b.x+b.width<=a.x+a.width && b.y+b.height<=a.y+a.height);
        assert(bell().isAlwaysOnTop());
        console.log('PASS virtual desktop visible pet and topmost, fully on-screen panel opened via pointer events');
      } else assert(!bell().isVisible());
    };
    assert((await run("window.statsAPI.action({type:'presentation',enabled:false})")).ok);
    await until('pet shows the waiting count', () => petRun("document.querySelector('#quick-badge span').textContent==='2'"));
    await openBell();
    assert.deepEqual(await mini("[...document.querySelectorAll('.confirm strong')].map(s=>s.textContent)"), ['Alpha','Beta']);
    assert(!await mini("document.body.textContent.includes('private-')"));
    const findProject = text => mini('var q=document.querySelector("#query");q.value=' + JSON.stringify(text) + ';q.dispatchEvent(new Event("input"));');
    const key = (key, extra={}) => mini("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',"+JSON.stringify({key,bubbles:true,cancelable:true,...extra})+"))");
    await key('/');
    assert(await mini("document.activeElement.id==='query'"));
    await findProject('  bETA ');
    assert.deepEqual(await mini("Array.from(document.querySelectorAll('.row strong'),s=>s.textContent)"),['Beta']);
    await key('Enter',{isComposing:true});
    assert.equal(opened.length,0);
    await findProject('does-not-match');
    assert(await mini("!!document.querySelector('.empty')"));
    await key('Escape');
    assert(await mini("document.querySelectorAll('.row').length===4 && !document.querySelector('#query').value"));
    await findProject('a');
    await key('Enter');
    assert.equal(opened.length,0, 'ambiguous search must not switch');
    await key('Escape');
    await press('#attention');
    assert.equal(await mini("document.querySelectorAll('.row').length"), 2);
    void mini("window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}))");
    assert.equal(await mini("document.activeElement.querySelector('strong').textContent"), 'Alpha');
    void mini("window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}))");
    assert.equal(await mini("document.activeElement.querySelector('strong').textContent"), 'Beta');
    await press('.confirm .later');
    await until('only Beta waits', () => mini("document.querySelectorAll('.confirm').length===1 && document.querySelector('.confirm strong').textContent==='Beta'"));
    const pausedAlpha = (await snapshot()).prompts.find(p => p.session === 'a');
    assert(pausedAlpha.snoozedUntil > Date.now() && !pausedAlpha.acked);
    assert(!(await snapshot()).prompts.find(p => p.session === 'b').snoozedUntil);
    await press('#delayed');
    assert.equal(await mini("document.querySelector('.delayed strong').textContent"), 'Alpha');
    assert.match(await mini("document.querySelector('.delayed small').textContent"), /5/);
    assert(await mini("window.quick.choose('wake','test|a',-1)"), 'A stale row should be rejected');
    assert.equal((await snapshot()).prompts.find(p => p.session === 'a').snoozedUntil, pausedAlpha.snoozedUntil);
    await press('.delayed .later');
    await until('early return', () => mini("!document.querySelector('.delayed')"));
    await until('resumed badge', () => petRun("document.querySelector('#quick-badge span').textContent==='2'"));
    await press('#all');
    await press('#compact');
    await until('badge only', () => petRun("document.querySelector('#bubble').classList.contains('hidden') && document.querySelector('#quick-badge').dataset.quiet==='true'"));
    await press('#compact');
    await until('bubble restored', () => petRun("!document.querySelector('#bubble').classList.contains('hidden')"));
    await key('f',{ctrlKey:true});
    await findProject('Alpha');
    await key('Enter');
    await until('quick retry', () => mini("!!document.querySelector('#alert').textContent && !!document.querySelector('.confirm .switch:not(:disabled)')"));
    assert((await snapshot()).prompts.every(p => !p.acked));
    assert.equal(opened.pop(),alpha.link);
    await key('Escape');
    assert(await mini("!!document.querySelector('#query')"));
    console.log('PASS search, unique return, IME, ambiguity, focus, retry and Escape reset');
    void mini("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))").catch(() => {});
    await until('escape closes quick panel', () => !bell());
    await openBell();
    void mini("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))").catch(() => {});
    await until('panel reopens and closes', () => !bell());
    if (desktop) {
      pet.hide();
      app.removeListener('browser-window-created', keepHidden);
    }
    console.log('PASS real pet bell, task filters, arrows, snooze, stale and early wake, badge mode, retry and Escape');

    await loadTasks({lang:'zh-CN'});
    assert(await run("document.getElementById('task-board').offsetHeight > 0"), 'Active work selects the task list by default');
    assert.match(await run("document.getElementById('task-counts').textContent"), /2 项待确认.*1 项运行中/);
    win.setSize(360,650);
    await pause(120);
    assert(await run("document.documentElement.scrollWidth <= innerWidth"), 'Narrow task list overflow');
    win.setSize(480,760);
    await cardClick('Beta', 'jumpTask');
    await until('failed switch feedback', async () => opened.length === 1 && !!(await status()));
    assert.match(await status(), /无法切换|切换失败/);
    assert.deepEqual(opened, [beta.link]);
    assert((await snapshot()).prompts.every(p => !p.acked), 'Failed switch lost a request');
    rejectSwitch = false;
    await cardClick('Beta', 'jumpTask');
    await until('successful switch', () => run(card('Beta') + ".querySelector('.task-meta').textContent.includes('已读')"));
    assert.deepEqual(opened, [beta.link, beta.link]);
    const afterJump = await snapshot();
    assert.equal(afterJump.prompts.length, 2);
    assert(afterJump.prompts.find(p => p.session === 'b').acked);
    assert(!afterJump.prompts.find(p => p.session === 'a').acked);
    assert(await run(card('Alpha') + ".querySelector('[data-type=ack]') !== null"));
    fs.writeFileSync(path.join(scratch, 'tasks.png'), (await win.webContents.capturePage()).toPNG());

    // Reusing a session in a different project invalidates the previous link.
    await post({source:'test', session:'a', project:'Delta', event:'confirm', mood:'thinking', text:'New request'});
    const staleJump = await run(`window.statsAPI.action({type:'jumpTask', key:'test|a', jumpId:${JSON.stringify(oldId)}})`);
    assert(!staleJump.ok);
    assert.deepEqual(opened, [beta.link, beta.link]);
    await loadTasks({page:'inbox', lang:'en'});
    assert(await run("document.getElementById('task-board').offsetHeight > 0"));
    assert.match(await run(card('Delta') + '.textContent'), /No return link/);
    await cardClick('Delta', 'snoozePrompt');
    await until('snoozed request', async () => (await snapshot()).prompts.some(p => p.session === 'a' && p.snoozedUntil > Date.now()));
    assert((await snapshot()).prompts.find(p => p.session === 'b').acked);
    for (const session of ['a','b','c']) await post({source:'test', session, event:'session-end', mood:'idle'});
    assert.equal((await snapshot()).prompts.length, 0);
    console.log('PASS project routing, task order, privacy, hidden controls, failed and successful switches, snooze and stale targets');

    const backup = path.join(scratch, 'backup.json');
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: backup });
    assert((await run("window.statsAPI.action({type:'backup'})")).ok);
    assert(!fs.readFileSync(backup, 'utf8').includes(process.env.PET_TOKEN));
    assert(
      (await run("window.statsAPI.action({type:'loadProfile',name:'Minimal'})"))
        .ok
    );
    assert.equal((await run('window.statsAPI.companion()')).perch, true);
    await pause(200);

    await visit('setup');
    // Refreshes must preserve position drafts and keep diagnostics updating.
    await run(`const controls=document.querySelectorAll('#companion select'); controls[1].value='top-left'; controls[1].dispatchEvent(new Event('change')); document.querySelector('#companion [data-type=test]').focus();`);
    await pause(3400);
    assert.equal(await run("document.querySelectorAll('#companion select')[1].value"), 'top-left');
    assert((await run("window.statsAPI.action({type:'sampleEvent'})")).message.includes('received'));
    assert((await run("window.statsAPI.action({type:'setupCommand'})")).command.includes(process.env.PET_TOKEN));
    await post({source:'test',session:'stale',event:'confirm',mood:'thinking',text:'Stale prompt'});
    assert((await run("window.statsAPI.action({type:'dismiss',key:'test|stale'})")).ok);
    assert(!(await run('window.statsAPI.companion()')).prompts.some(p=>p.key==='test|stale'));
    const settings = new BrowserWindow({show:false,webPreferences:{preload:path.join(__dirname,'../src/settings-preload.js'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    settings.webContents.on('console-message', (_e,level,message)=>{if(level>=3) errors.push(message);});
    const edit = code => settings.webContents.executeJavaScript(code);
    for (const lang of ['en', 'zh-CN']) {
      await settings.loadFile(path.join(renderer, 'settings.html'), { query: { lang } });
      await pause(250);
      assert.equal(await edit('document.title'), lang === 'en' ? 'Pet Settings' : '桌宠设置');
      assert.equal(await edit("document.querySelector('label[for=wander]').textContent"),
        lang === 'en' ? 'Wander on its own' : '自主漫步');
      assert.equal(await edit("document.querySelector('#swatches [data-color=pink]').getAttribute('aria-label')"),
        lang === 'en' ? 'Pink' : '粉色');
    }
    console.log('PASS Chinese and English navigation, activity, messages and settings');
    const png = await edit(`(() => {const c=document.createElement('canvas');c.width=4;c.height=4;const x=c.getContext('2d');x.fillStyle='red';x.fillRect(0,0,4,4);return c.toDataURL().split(',')[1];})()`);
    const spritePath=path.join(scratch,'test-sheet.png');fs.writeFileSync(spritePath,Buffer.from(png,'base64'));
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[spritePath]});
    assert((await edit('window.settingsAPI.get()')).unlocked.includes('glasses'));
    assert((await edit('window.settingsAPI.pickSprite()')).ok);
    await edit("document.getElementById('spriteReset').click()"); await pause(250);
    assert.equal(await edit("document.getElementById('spriteEditor').hidden"),false);
    await edit(`document.getElementById('spriteCols').value='2';document.getElementById('spriteRows').value='2';var f=document.querySelector('[data-mood="idle"][data-field="row"]');f.value='3';f.dispatchEvent(new Event('input'));`);
    assert(await edit("document.getElementById('spriteApply').disabled"));
    await edit(`var f=document.querySelector('[data-mood="idle"][data-field="row"]');f.value='2';f.dispatchEvent(new Event('input'));document.getElementById('spriteApply').click();`);
    await pause(250);
    assert.equal((await edit('window.settingsAPI.get()')).sprite.moods.idle.row,1);
    await edit("document.getElementById('lowPower').click()");await pause(100);
    assert((await edit('window.settingsAPI.get()')).lowPower);
    // Restore creates a distinct managed filename; clearing must delete it.
    dialog.showSaveDialog=async()=>({canceled:false,filePath:backup});
    assert((await run("window.statsAPI.action({type:'backup'})")).ok);
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[backup]});
    dialog.showMessageBox=async()=>({response:0});
    assert((await run("window.statsAPI.action({type:'restore'})")).ok);
    const restored=fs.readdirSync(scratch).find(f=>/^sprite-restored-/.test(f));assert(restored);
    await edit('window.settingsAPI.clearSprite()');await pause(100);
    assert(!fs.existsSync(path.join(scratch,restored)));
    settings.destroy();
    console.log('PASS retained position drafts, setup event, local dismissal, sprite preview/mapping/cleanup and low power settings');
    fs.writeFileSync(
      path.join(scratch, 'companion.png'),
      (await win.webContents.capturePage()).toPNG()
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS real Electron companion UI: sessions, prompt acknowledgement, auth override, diagnostics, quiet, profile, backup and live activity.'
    );
    console.log('Screenshot:', path.join(scratch, 'companion.png'));
    app.exit(0);
  } catch (e) {
    console.error(e);
    console.error(errors);
    app.exit(1);
  }
});
