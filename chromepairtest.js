'use strict';
// Exercise both pairing paths without a DOM package or a real credential.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
async function test(language) {
  const read = file => fs.readFileSync(__dirname + '/hooks/chrome/' + file, 'utf8');
  const fields = new Map([...read('options.html').matchAll(/ id="([^"]+)"/g)]
    .map(([,id]) => [id,{ children:[], setAttribute(k,v){this[k]=v;},replaceChildren(){this.children=[];}, append(x){ this.children.push(x); },
      focus(){}, select(){}, textContent:'', value:'' }]));
  const heading = read('options.html').match(/<h1 id="heading">([^<]+)</)[1];
  fields.get('heading').textContent = heading;
  const form = {};
  const providers = ['chatgpt','claude','grok','gemini','deepseek'];
  for (const name of ['ChatGPT','Claude','Grok','Gemini','DeepSeek']) {
    const id = name.toLowerCase();
    assert.ok(read('options.html').includes('id="' + id + '" aria-label="' + name + '" aria-describedby="' + id + 'State"'));
  }
  const pause = async (site,off) => {
    const field = fields.get(site);
    field.checked = !off;
    await field.onchange();
    changed({['allow.' + site]:{newValue:!off}},'local');
    await new Promise(resolve => setImmediate(resolve));
  };
  let changed;

  const get = id => fields.get(id);
  const actions = [];
  const prefs = {};
  let note = '', workset = '', extra = [], returns = [], filed = [];
  let step = '', done = false, marks = [];
  let following = '', toggles = [];
  let previews = 0, blockPreview, hide, lastClick, reviewResult, checked;
  const chrome = { runtime:{async sendMessage(m){
    if (m.type==='pet-chat-preview') {
      previews++;
      if (blockPreview) await blockPreview;
      return ['gemini','gemini','gemini','claude','chatgpt'].map((source,i)=>({
        source,type:i===4?'guest':'none',ticket:'snapshot'+i,suffix:'a35b2'+i,project:'',
        recent:i===2,note:i===0?'木桥':'',
        preview:{window:1,position:3+i,caption:i===4?'PRIVATE-GUEST':'灯笼试色'}
      }));
    }
    if (m.type==='pet-chat-list') return [{source:'gemini',type:'group',groupKey:'A',suffix:'19abcd',project:'北街',ticket:'example',note,
      step,done,editId:step ? 'local' : '',workset:workset || following,recent:true,following,automatic:!!following && !workset},...extra];
    if (m.type==='pet-group-follow') {
      toggles.push(structuredClone(m));
      following = m.follow ? m.workset : '';
      return true;
    }
    if (m.type==='pet-group-workset') {
      filed.push(structuredClone(m));
      return m.workset === '旧工作集' ? 2 : false;
    }
    if (m.type==='pet-chat-note') {
      assert.equal(m.ticket,'example');
      if (m.text === '<bad>') return false;
      note = m.text;
      workset = m.workset;
      if (m.step !== step) done = false;
      step = m.step;
      return true;
    }
    if (m.type==='pet-chat-task') {
      marks.push(structuredClone(m));
      done = m.done;
      return true;
    }
    if (m.type==='pet-chat-review') { checked=structuredClone(m); return reviewResult; }
    if (m.type==='pet-chat-focus') { lastClick=structuredClone(m); returns.push(m.ticket); return true; }
    assert.equal(m.type,'pet-check-sites'); return true;
  }}, i18n:{getUILanguage:() => language}, storage:{
    local:{
      async get() { return prefs; },
      async setAccessLevel({accessLevel}) { actions.push(accessLevel); },
      async set(values) { actions.push('save'); Object.assign(prefs,values); }
    },
    session:{ async get() { return {}; } },
    onChanged:{addListener(callback) { changed = callback; }}
  }};
  vm.runInNewContext(read('options.js'),{
    addEventListener(key,cb) { if (key==='pagehide') hide=cb; },
    document:{ createElement:() => ({click(){ this.onclick(); },setAttribute(k,v){this[k]=v;},append(...children) { this.children = children; }}),
      getElementById:get, documentElement:{}, querySelector:() => form },
    navigator:{language:language.startsWith("zh") ? "en-US" : "zh-CN"}, chrome
  });
  assert.equal(get('heading').textContent,language.startsWith('zh') ? '切回 AI 对话' : 'Return to an AI chat');
  const file = async (json, name='pet-connection.json', size=60) => {
    const field = get('file');
    field.files = [{name,size,text:async () => JSON.stringify(json)}];
    field.value = 'local-path';
    await field.onchange({target:field});
    assert.equal(field.value, '');
  };
  const data = {port:7777,pid:71,token:'fake-local-value',unrelated:'ignore'};
  await file(data,'another.json');
  await file(data,undefined,9000);
  for (const patch of [{token:null},{token:[]},{pid:0},{token:'bad token'},{port:65536},{port:'1234'}])
    await file({...data,...patch});
  assert.deepEqual(actions,[]);
  await file(data);
  assert.deepEqual(actions,['TRUSTED_CONTEXTS','save']);
  assert.deepEqual(prefs,{port:7777,token:data.token,enabled:true});
  assert.equal(get('token').value,'');
  for (const field of fields.values()) assert(!field.textContent.includes(data.token));
  const ui = (a,b) => language.startsWith('zh') ? a : b;
  const update = type => changed({status:{newValue:{count:1,named:0,sources:[['gemini',type]]}}},'session');
  changed({status:{newValue:{count:0,named:0,sources:[],openSites:providers}}},'session');
  for (const site of providers) assert.equal(get(site+'State').textContent,ui('已打开 · 无对话地址','Open · no chat link'));
  assert.equal(get('landing').hidden,false);
  await get('check').onclick();
  assert.ok(get('checkResult').textContent.includes(ui('不会刷新','will not reload')));
  changed({status:{newValue:{count:1,named:0,sources:[['chatgpt','guest']]}}},'session');
  assert.equal(get('chatgptState').textContent,ui('访客 · 仅限扩展 1','guest · extension only 1'));
  assert.equal(get('guestCards').checked,false);
  get('guestCards').checked=true;
  await get('guestCards').onchange();
  assert.equal(prefs.guestCards,true);
  changed({status:{newValue:{count:1,named:0,guestAccepted:true,sources:[['chatgpt','guest']]}}},'session');
  assert.equal(get('chatgptState').textContent,ui('访客 · 已连桌宠 1','guest · paired 1'));
  changed({status:{newValue:{count:1,named:0,sources:[['chatgpt','guest']]}}},'session');
  assert.equal(get('chatgptState').textContent,ui('访客 · 仅限扩展 1','guest · extension only 1'));
  update('pending');
  assert.equal(get('landing').hidden,true);
  assert.equal(get('pending').hidden,false);
  assert.equal(get('geminiState').textContent,ui('网页待确认 1','site pending 1'));
  update('none');
  assert.equal(get('pending').hidden,true);
  assert.equal(get('geminiState').textContent,ui('未检出项目名 1','no site name 1'));
  assert.ok(get('status').textContent.includes(ui('1 个对话','1 chat,')));
  changed({status:{newValue:{count:3,named:3,sources:[['chatgpt','group'],['gemini','group'],['claude','auto']]}}},'session');
  assert.ok(get('status').textContent.includes(ui('网页识别项目名 1，Chrome 标签组内 2','1 with site project names, 2 in Chrome groups')));
  changed({status:{newValue:{count:3,named:3,sources:[['gemini','group','pending'],['claude','group','auto'],['chatgpt','group','code']]}}},'session');
  assert.ok(get('status').textContent.includes(ui('网页识别项目名 1，Chrome 标签组内 3','1 with site project names, 3 in Chrome groups')));
  assert.equal(get('pending').hidden,false);
  assert.ok(get('claudeState').textContent.includes(ui('网页项目名','site project')));
  assert.ok(get('chatgptState').textContent.includes(ui('项目代号','project code')));
  changed({status:{newValue:{count:3,targets:[['gemini','ready'],['gemini','page'],['chatgpt','guest']],
    blocked:['claude','deepseek'],openSites:['claude','grok','deepseek'],sources:[['gemini','group','none'],['gemini','pending'],['chatgpt','guest']]}}},'session');
  assert.ok(get('status').textContent.includes(ui('回对话 1 · 回页面 1 · 访客 1','Chat 1 · Page 1 · Guest 1')));
  assert.equal(get('gates').hidden,false);
  assert.equal(get('claudeState').textContent,ui('需登录或验证','Sign-in or verification'));
  assert.equal(get('grokState').textContent,ui('已打开 · 无对话地址','Open · no chat link'));
  assert.ok(providers.every(site => get(site).checked));
  assert.equal(get('sites').disabled,false);
  assert.equal(get('chatList').children.length,0);
  get('chats').open=true;
  await get('chats').ontoggle();
  const pair = () => get('chatList').children[0].children;
  const [card, edit] = pair();
  const [name, detail] = card.children;
  assert.equal(name.textContent,'北街');
  assert.ok(detail.textContent.includes('Gemini') && detail.textContent.includes('#19abcd'));
  assert.ok(detail.textContent.includes(ui('上次切回','Last switch')));
  await card.onclick();
  assert.ok(get('chatHint').textContent.includes(ui('切回原标签','original tab')));
  assert.ok(edit['aria-label'].includes('Gemini #19abcd'));
  edit.onclick();
  assert.equal(get('noteEditor').hidden,false);
  get('note').value='<bad>';
  await get('saveNote').onclick();
  assert.ok(get('chatHint').textContent.includes(ui('未保存','Could not save')));
  get('note').value=' 白塔 ';
  await get('saveNote').onclick();
  assert.equal(get('noteEditor').hidden,true);
  assert.equal(get('note').value,'');
  assert.equal(pair()[0].children[0].textContent,'「白塔」 北街');
  assert.ok(!JSON.stringify(prefs).includes('白塔'));
  assert.deepEqual(returns,['example']);
  pair()[1].onclick();
  const toggle = get('followGroup');
  assert.equal(get('fileAll').hidden,true);
  assert.ok(toggle.textContent.includes(ui('跟随此组','Follow group')) && toggle.textContent.includes('北街'));
  assert.equal(toggles.length,0);
  get('workset').value = '合伙经营';
  get('workset').oninput();
  assert.ok(toggle.textContent.includes('合伙经营'));
  const oldToggle = toggle.onclick;
  await oldToggle();
  assert.equal(toggles[0].members.length,1);
  assert.equal(toggles[0].follow,true);
  assert.equal(toggles[0].workset,'合伙经营');
  assert.ok(pair()[0].children.at(-1).textContent.includes(ui('跟随标签组','Following group')));
  pair()[1].onclick();
  assert.ok(toggle.textContent.includes(ui('停止跟随','Stop following')));
  await oldToggle();
  assert.equal(toggles.length,1);
  await toggle.onclick();
  assert.equal(toggles[1].follow,false);
  assert.equal(toggle.textContent,'');
  assert.equal(get('fileScope').textContent,'');
  assert.equal(returns.length,1);
  assert.ok(!JSON.stringify(prefs).includes('合伙经营'));
  console.log('PASS explicit group following, one-chat start, origin, old button and stop',language);
  extra = [
    {source:'grok',type:'group',groupKey:'A',ticket:'same',project:'北街',suffix:'bbbbba'},
    {source:'claude',type:'group',groupKey:'A',ticket:'kept',project:'北街',suffix:'bbbbbb',workset:'旧工作集'},
    {source:'gemini',type:'group',groupKey:'B',ticket:'other',project:'北街',suffix:'bbbbbc'},
    {source:'chatgpt',type:'guest',ticket:'guest',project:'',suffix:'bbbbbd'}
  ];
  await get('chats').ontoggle();
  pair()[1].onclick();
  const batch = get('fileAll');
  assert.equal(get('fileGroup').hidden,false);
  assert.match(batch.textContent,/2.*北街/);
  const apply = batch.onclick;
  get('note').value = '未保存';
  get('note').oninput();
  assert.equal(batch.disabled,true);
  await apply();
  assert.equal(filed.length,0);
  get('note').value = note;
  get('note').oninput();
  await apply();
  assert.equal(filed[0].workset,'北街');
  assert.ok(get('chatHint').textContent.includes(ui('未完成','Could not file')));
  get('workset').value = '旧工作集';
  get('workset').oninput();
  assert.match(batch.textContent,/2.*旧工作集/);
  await apply();
  assert.deepEqual(filed[1].members.map(m=>m.ticket),['example','same','kept']);
  assert.equal(filed[1].workset,'旧工作集');
  assert.equal(get('fileGroup').hidden,true);
  assert.equal(batch.textContent,'');
  assert.equal(get('fileScope').textContent,'');
  await apply();
  assert.equal(filed.length,2);
  assert.equal(returns.length,1);
  console.log('PASS group workset picker, preview, keep labels, same-name groups and stale editor',language);
  const groups = get('groupFilters'), previous = get('previousChat');
  extra[3].backId='pair-guest';
  extra.push({source:'claude',type:'group',groupKey:'B',ticket:'second',project:'北街',suffix:'bbbbbe'});
  await get('chats').ontoggle();
  const rows = () => get('chatList').children.filter(item=>!item.hidden);
  assert.equal(groups.children.length,2);
  assert.ok(groups.children[0].textContent.includes('#19abcd'));
  assert.ok(groups.children[1].textContent.includes('#bbbbbc'));
  assert.equal(previous.hidden,false);
  assert.ok(previous.textContent.includes('ChatGPT') && previous.textContent.includes(ui('访客','Guest')));
  const priorClick = previous.onclick;
  await priorClick();
  assert.equal(lastClick.backId,'pair-guest');
  assert.equal(returns.pop(),'guest');
  groups.children[0].click();
  assert.equal(previous.hidden,true);
  await priorClick();
  assert.equal(returns.length,1);
  assert.equal(rows().length,3);
  const pickClaude = get('chatFilters').children.find(c=>c['data-site']==='claude');
  assert.equal(pickClaude.textContent,'Claude 1');
  pickClaude.click();
  assert.equal(rows().length,1);
  const staleGroup = groups.children[1];
  staleGroup.click();
  assert.equal(rows().length,2);
  extra = [];
  await get('chats').ontoggle();
  assert.equal(rows().length,0);
  assert.equal(previous.textContent,'');
  assert.equal(previous.onclick,null);
  await priorClick();
  staleGroup.click();
  assert.equal(returns.length,1);
  assert.equal(rows().length,0);
  groups.children[0].click();
  assert.equal(rows().length,1);
  assert.equal(groups.hidden,true);
  console.log('PASS previous chat button, same-name Chrome groups, provider filtering, hidden guest and stale group',language);
  extra = providers.map((source,i) => ({source,type:'auto',suffix:'11de0'+i,project:'北街',ticket:'peer'+i,note:i===1?'白塔':'红桥'}));
  await get('chats').ontoggle();
  const q = get('findChat'), find = text => { q.value = text; q.oninput(); };
  const press = (key='Enter',options={}) => q.onkeydown({key,preventDefault(){},...options});
  const visible = () => get('chatList').children.filter(item => !item.hidden);
  assert.equal(get('finder').hidden,false);
  assert.equal(visible().length,6);
  const filters = get('chatFilters');
  const chip = key => filters.children.find(c => c['data-site']===key);
  assert.equal(filters.hidden,false);
  for (const site of providers) {
    assert.equal(chip(site).textContent.split(' ').at(-1),site==='gemini'?'2':'1');
    chip(site).click();
    assert.equal(chip(site)['aria-pressed'],'true');
    assert.ok(visible().length && visible().every(c => c['data-site']===site));
  }
  assert.ok(providers.every(s => get(s).checked));
  chip('recent').click();
  assert.equal(visible().length,1);
  assert.equal(visible()[0]['data-site'],'gemini');
  chip('hasNote').click();
  assert.equal(visible().length,6);
  chip('claude').click();
  find('北街 红桥');
  assert.equal(visible().length,0);
  assert.equal(chip('claude').textContent,'Claude 0');
  assert.equal(chip('').textContent,ui('全部 4','All 4'));
  press();
  assert.equal(returns.length,1);
  press('Escape');
  assert.equal(visible().length,6);
  const stale = chip('grok');
  await get('chats').ontoggle();
  stale.click();
  assert.equal(visible().length,6);
  find('北街 白塔');
  assert.equal(visible().length,2);
  press();
  assert.deepEqual(returns,['example']);
  find('  ＧｅＭｉＮｉ　 白塔  北街 ');
  assert.equal(visible().length,1);
  press('Enter',{isComposing:true});
  press('Enter',{keyCode:229});
  press('Enter',{repeat:true});
  assert.deepEqual(returns,['example']);
  press();
  assert.deepEqual(returns,['example','example']);
  await new Promise(resolve=>setImmediate(resolve));
  find('#11DE01');
  assert.equal(visible().length,1);
  press();
  assert.equal(returns.at(-1),'peer1');
  await new Promise(resolve=>setImmediate(resolve));
  find('Claude 红桥');
  assert.equal(visible().length,0);
  press();
  assert.equal(returns.length,3);
  assert.ok(get('matchCount').textContent.includes(ui('没有匹配','No matches')));
  find('Gemini 红桥');
  assert.equal(visible().length,1);
  await pair()[0].onclick();
  assert.equal(returns.length,3);
  press('Escape');
  assert.equal(visible().length,6);
  assert.equal(q.value,'');
  chip('deepseek').click();
  await get('chats').ontoggle();
  assert.equal(visible().length,1);
  assert.equal(chip('deepseek')['aria-pressed'],'true');
  press();
  assert.equal(returns.pop(),'peer4');
  assert.equal(returns.length,3);
  await new Promise(resolve=>setImmediate(resolve));
  console.log('PASS five provider filters, counts, exact switch and stale chip',language);
  press('Escape');
  const worksets = get('worksetFilter');
  const select = value => { worksets.value = value; worksets.onchange(); };
  const sources = get('sourceFilter');
  const origin = value => { sources.value = value; sources.onchange(); };
  const sourceCount = key => sources.children.find(o => o.value===key).textContent.split(' · ').at(-1);
  assert.equal(worksets.hidden,true);
  pair()[1].onclick();
  get('workset').value='  南墙  ';
  get('workset').onkeydown({key:'Enter',isComposing:true});
  get('workset').onkeydown({key:'Enter',keyCode:229});
  assert.equal(workset,'');
  await get('saveNote').onclick();
  assert.equal(workset,'南墙');
  assert.equal(get('workset').value,'');
  assert.equal(note,'白塔');
  assert.equal(worksets.hidden,false);
  assert.equal(get('worksetNames').children[0].value,'南墙');
  assert.equal(pair()[0].children[0].textContent,'「白塔」 北街');
  assert.ok(pair()[0].children.at(-1).textContent.endsWith('南墙'));
  assert.ok(!JSON.stringify(prefs).includes('南墙'));
  extra[1].workset='南墙';
  extra[2].workset='南墙灯市';
  await get('chats').ontoggle();
  const resume = get('resumeWorkset');
  assert.equal(resume.hidden,false);
  assert.match(resume.textContent,/南墙.*Gemini.*Claude/);
  const resumeOld = resume.onclick;
  find('南墙灯市');
  resume.onclick();
  assert.equal(visible().length,2);
  assert.equal(worksets.value,'南墙');
  assert.equal(returns.length,3);
  select('南墙');
  assert.equal(visible().length,2);
  assert.equal(chip('claude').textContent,'Claude 1');
  assert.equal(chip('grok').textContent,'Grok 0');
  press();
  assert.equal(returns.length,3);
  chip('claude').click();
  press();
  assert.equal(returns.pop(),'peer1');
  await new Promise(resolve=>setImmediate(resolve));
  // A provider or card disappearing during a refresh must not silently
  // redirect Enter to a different, similarly named card.
  const savedExtra = extra;
  extra = [];
  await get('chats').ontoggle();
  assert.equal(resume.hidden,true);
  assert.equal(resume.textContent,'');
  resumeOld();
  assert.equal(visible().length,1);
  press();
  assert.equal(returns.length,3);
  assert.equal(get('matchCount').textContent,ui('列表已更新，请点选对话。','List changed. Select the chat to confirm.'));
  select('南墙');
  press();
  assert.equal(returns.pop(),'example');
  await new Promise(resolve=>setImmediate(resolve));
  pair()[1].onclick();
  assert.equal(get('workset').value,'南墙');
  get('workset').value='';
  await get('saveNote').onclick();
  assert.equal(note,'白塔');
  assert.equal(visible().length,0);
  press();
  assert.equal(returns.length,3);
  assert.ok(!JSON.stringify(worksets).includes('南墙'));
  press('Escape');
  extra = savedExtra;
  await get('chats').ontoggle();
  origin('unassigned');
  assert.equal(visible().length,4);
  press('Escape');
  find('南墙');
  assert.equal(visible().length,2);
  press('Escape');
  extra = [];
  await get('chats').ontoggle();
  assert.equal(worksets.hidden,true);
  assert.equal(get('worksetNames').children.length,0);
  console.log('PASS manual worksets, exact cross-AI selection, stale single result and cleanup',language);
  const next = get('nextStep'), pending = get('pendingTasks'), completed = get('doneTasks');
  assert.equal(get('taskFilters').hidden,true);
  extra = [{source:'chatgpt',type:'guest',ticket:'guest',project:'',suffix:'bbbbbd',workset:'北市',step:'回顾订单'},
    {source:'claude',type:'none',ticket:'other',project:'',suffix:'bbbbbe',step:'找客户'}];
  await get('chats').ontoggle();
  pair()[1].onclick();
  get('workset').value='北市';
  next.value=' 确认存货 ';
  next.oninput();
  assert.equal(toggle.disabled,true);
  await get('saveNote').onclick();
  assert.equal(step,'确认存货');
  assert.equal(next.value,'');
  assert.ok(pair()[0]['aria-label'].includes(step));
  assert.equal(pending.textContent,ui('待跟进 3','Follow up 3'));
  select('北市');
  pending.onclick();
  assert.equal(visible().length,2);
  press();
  assert.equal(returns.length,3);
  assert.equal(pending.textContent,ui('待跟进 2','Follow up 2'));
  chip('gemini').click();
  assert.equal(visible().length,1);
  const mark = pair()[2];
  assert.equal(mark.textContent,ui('完成','Done'));
  await mark.onclick();
  assert.deepEqual(marks,[{type:'pet-chat-task',ticket:'example',editId:'local',done:true}]);
  assert.equal(visible().length,0);
  assert.equal(completed.textContent,ui('已完成 1','Done 1'));
  completed.onclick();
  find('存货');
  assert.equal(visible().length,1);
  press();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(returns.pop(),'example');
  assert.ok(!JSON.stringify([lastClick,prefs]).includes(step));
  assert.equal(pair()[2].textContent,ui('重开','Reopen'));
  await mark.onclick();
  assert.equal(marks.length,1,'Expired button ignored');
  await pair()[2].onclick();
  assert.equal(visible().length,0);
  assert.equal(marks[1].done,false);
  assert.equal(returns.length,3);
  press('Escape');
  pair()[1].onclick();
  assert.equal(next.value,step);
  hide();
  assert.equal(next.value,'');
  assert.equal(pending.textContent,'');
  assert.equal(get('chatList').children.length,0);
  extra=[];
  get('chats').open=true;
  await get('chats').ontoggle();
  pair()[1].onclick();
  next.value=get('workset').value='';
  await get('saveNote').onclick();
  assert.equal(get('taskFilters').hidden,true);
  assert.equal(note,'白塔');
  console.log('PASS local next steps, workset, AI and search filters, guest, exact return, done, reopen and hide',language);
  extra = [
    {source:'gemini',type:'group',pageType:'none',groupKey:'A',project:'北街',suffix:'bbbbba',ticket:'noName',step:'核对库存'},
    {source:'gemini',type:'group',target:'ready',pageType:'auto',groupKey:'A',project:'北街',suffix:'bbbbbb',ticket:'withName',step:'核对数量',workset:'出摊'},
    {source:'chatgpt',type:'guest',project:'',suffix:'bbbbbc',ticket:'visitor',workset:'出摊',step:'核对档期'},
    {source:'claude',type:'group',pageType:'auto',groupKey:'B',project:'北街',suffix:'bbbbbd',ticket:'peer',workset:'出摊',automatic:true,following:'出摊'},
    {source:'grok',type:'auto',project:'北街',suffix:'bbbbbe',ticket:'native'},
    {source:'deepseek',type:'none',project:'',suffix:'bbbbbf',ticket:'empty'},
    {source:'chatgpt',type:'code',project:'Project #bbbbbaaa',suffix:'bbbbbg',ticket:'code'}
  ];
  await get('chats').ontoggle();
  assert.equal(sourceCount('auto'),'3');
  assert.equal(sourceCount('ready'),'1');
  assert.equal(sourceCount('page'),'6');
  assert.equal(sourceCount('guest'),'1');
  select('出摊');
  for(const [kind,title] of [['ready',ui('回对话','Chat')],['page',ui('回页面','Page')],['guest',ui('回访客标签','Guest tab')]]){
    origin(kind);
    assert.equal(visible().length,1);
    assert.equal(visible()[0].children[0].children[2].textContent,title);
  }
  press('Escape');
  const reviewButton = row=>row.children.find(b=>b.className==='review');
  assert.equal(reviewButton(visible()[2]),undefined);
  assert.equal(reviewButton(visible()[3]),undefined);
  const checkOne=reviewButton(visible()[1]);
  const prior=returns.length;
  for(const [verdict,text] of [['loading',ui('加载','loading')],['sleeping',ui('休眠','asleep')],['ready',ui('输入区','input')],['silent',ui('匿名','Anonymous')]]){
    reviewResult=verdict;
    await checkOne.onclick();
    assert.ok(get('reviewHint').textContent.includes(text));
    assert.equal(checked.ticket,'noName');
    assert.ok(!JSON.stringify(checked).includes('北街'));
  }
  assert.equal(returns.length,prior);
  assert.equal(checkOne.textContent,ui('打开原页','Open tab'));
  await checkOne.onclick();
  assert.equal(returns.pop(),'noName');
  console.log('PASS read-only recheck, old pages, no automatic switch and separate original-tab action',language);
  console.log('PASS return type by workset, access gates, page-only targets and guest tab',language);
  assert.equal(sourceCount('group'),'4');
  assert.equal(sourceCount('manual'),'2');
  assert.equal(sourceCount('follow'),'1');
  assert.equal(sourceCount('unassigned'),'5');
  assert.equal(sourceCount('none'),'2');
  assert.equal(sourceCount('pending'),'1','An older group card is not a negative site check');
  for (const key of ['guest','code','follow']) {
    origin(key);
    assert.equal(visible().length,1);
    assert.ok(visible()[0].children[0]['aria-label'].includes(
      key==='guest'?ui('访客','Guest'):key==='code'?ui('仅项目代号','Project code only'):ui('跟随标签组','Following group')));
  }
  press('Escape');
  groups.children[0].click();
  pending.onclick();
  assert.equal(sourceCount('group'),'2');
  assert.equal(sourceCount('auto'),'1');
  assert.equal(sourceCount('unassigned'),'1');
  origin('manual');
  assert.equal(visible().length,1);
  const labels = visible()[0].children[0]['aria-label'];
  for (const text of [ui('手动工作集','Manual workset'),ui('Chrome 标签组','Chrome tab group'),ui('网页也有项目名','Site name also detected')])
    assert.ok(labels.includes(text));
  select('出摊');
  assert.equal(visible().length,1,'Workset stays inside selected Chrome group');
  assert.equal(worksets.children[1].textContent,'出摊 · 1');
  select('');
  origin('unassigned');
  assert.equal(visible().length,1);
  assert.ok(visible()[0].children[0]['aria-label'].includes(ui('网页未检出项目名','No site project name found')));
  press();
  assert.equal(returns.pop(),'noName');
  await new Promise(resolve=>setImmediate(resolve));
  origin('none');
  extra[0].pageType='auto';
  await get('chats').ontoggle();
  assert.equal(visible().length,0,'Evidence changes never broaden a selection');
  assert.equal(sourceCount('none'),'0');
  press();
  assert.equal(returns.length,3);
  assert.ok(!JSON.stringify([prefs,lastClick]).includes('核对'));
  press('Escape');
  assert.equal(visible().length,8);
  extra=[];
  await get('chats').ontoggle();
  console.log('PASS independent site evidence and local group, guest, assignment, task intersection and expired source',language);
  const peek = get('peekTitles');
  const reveal = value => { peek.checked = value; return peek.onchange(); };
  const textInList = () => JSON.stringify(get('chatList'));
  assert.equal(peek.checked,false);
  assert.equal(previews,0);
  await reveal(true);
  assert.ok(textInList().includes('灯笼试色') && !textInList().includes('PRIVATE-GUEST'));
  assert.equal(chip('duplicate').textContent,ui('同名 3','Same title 3'));
  chip('duplicate').click();
  assert.equal(visible().length,3);
  find('Gemini 灯笼');
  press();
  assert.equal(returns.length,3,'Ambiguous title never jumps');
  find(ui('同名2','same2'));
  assert.equal(visible().length,1);
  const shown = visible()[0].children[0];
  assert.ok(shown['aria-label'].includes('2/3') && shown['aria-label'].includes(ui('标签4','Tab4')));
  press();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(returns.pop(),'snapshot1');
  assert.equal(lastClick.position,4);
  assert.ok(!JSON.stringify([lastClick,prefs]).includes('灯笼试色'));
  find('木桥');
  assert.equal(visible().length,1);
  await reveal(false);
  assert.equal(q.value,'');
  assert.ok(!textInList().includes('灯笼试色'));
  await shown.onclick();
  assert.equal(returns.length,3);
  let release;
  blockPreview = new Promise(resolve=>{ release=resolve; });
  const late = reveal(true);
  await reveal(false);
  release();
  await late;
  assert.ok(!textInList().includes('灯笼试色'));
  await reveal(true);
  find('灯笼试色');
  hide();
  assert.equal(q.value,'');
  assert.equal(peek.checked,false);
  assert.equal(get('chatList').children.length,0);
  get('chats').open=true;
  await get('chats').ontoggle();
  assert.ok(!textInList().includes('灯笼试色'));
  console.log('PASS private title preview, duplicate order, search, exact switch and late preview cleanup',language);
  extra = [];
  await get('chats').ontoggle();
  press();
  assert.equal(returns.length,3);
  find('白塔');
  get('chats').open=false;
  await get('chats').ontoggle();
  press();
  assert.equal(returns.length,3);
  assert.equal(q.value,'');
  assert.equal(get('finder').hidden,true);
  assert.equal(sources.hidden,true);
  assert.equal(sources.children.length,0);
  assert.equal(get('sourceHint').textContent,'');
  assert.equal(filters.hidden,true);
  assert.equal(filters.children.length,0);
  get('chats').open=true;
  await get('chats').ontoggle();
  console.log('PASS chat search, ambiguous names, Chinese input, exact ticket and clearing',language);
  pair()[1].onclick();
  assert.equal(get('note').value,'白塔');
  get('note').value='';
  await get('saveNote').onclick();
  assert.equal(pair()[0].children[0].textContent,'北街');
  pair()[1].onclick();
  get('note').value='unsaved';
  get('workset').value='unsaved project';
  get('port').value = 7889;
  await pause('gemini',true);
  assert.equal(get('port').value,7889);
  assert.equal(prefs['allow.gemini'],false);
  assert.equal(get('chats').open,false);
  assert.equal(get('noteEditor').hidden,true);
  assert.equal(get('note').value,'');
  assert.equal(get('chatList').children.length,0);
  assert.equal(get('workset').value,'');
  assert.equal(get('geminiState').textContent,ui('已暂停','Paused'));
  update('pending');
  assert.equal(get('pending').hidden,true);
  assert.equal(get('geminiState').textContent,ui('已暂停','Paused'));
  assert.equal(get('chatgpt').checked,true);
  for (const site of providers.filter(site => site !== 'gemini')) await pause(site,true);
  update('none');
  assert.equal(get('status').textContent,ui('所有站点已暂停','All sites paused'));
  await get('disconnect').onclick();
  assert.equal(prefs.enabled,false);
  assert.equal(get('check').hidden,true);
  assert.equal(prefs.token,'');
  get('port').valueAsNumber = 7337;
  get('token').value = 'another-test-value';
  await form.onsubmit({ preventDefault() {} });
  assert.deepEqual(prefs,{port:7337,token:'another-test-value',enabled:true,
    guestCards:false,
    ...Object.fromEntries(providers.map(site => ['allow.' + site,false]))});
  assert.ok(providers.every(site => !get(site).checked));
  await pause('gemini',false);
  update('auto');
  assert.equal(get('geminiState').textContent,ui('网页项目名 1','site project 1'));
  assert.equal(get('claude').checked,false);
  assert.equal(get('token').value,'');
  console.log('PASS local file, invalid inputs, trusted storage, site choices across disconnect and manual pairing',language);
  const mode=get('guestOnly');
  assert.equal(mode.checked,false);
  mode.checked=true;
  await mode.onchange();
  assert.equal(prefs.guestOnly,true);
  changed({guestOnly:{newValue:true}},'local');
  await new Promise(resolve=>setImmediate(resolve));
  update('auto');
  assert.equal(get('chats').hidden,true,'Never display a regular snapshot under Guests only');
  assert.equal(get('guestOnlyInfo').hidden,false);
  assert.equal(get('previewChoice').hidden,true);
  assert.equal(get('privacy').hidden,true);
  extra=[{source:'gemini',type:'guest',target:'guest',verifiedGuest:true,project:'北街',groupKey:'B',ticket:'clean',suffix:'f23583'}];
  changed({status:{newValue:{guestOnly:true,count:1,openSites:['gemini'],excluded:[['gemini','input']],sources:[['gemini','group','guest']],targets:[['gemini','guest']]}}},'session');
  get('chats').open=true;
  await get('chats').ontoggle();
  assert.equal(visible().length,1,'Reject stale regular cards even if they share the same name');
  assert.equal(visible()[0].children.length,1,'No edit or workset buttons in guest mode');
  assert.ok(get('status').textContent.includes(ui('仅限访客','Guests only')));
  assert.ok(get('geminiState').textContent.includes(ui('未发送','excluded')));
  assert.ok(get('geminiState').textContent.includes(ui('缺少可用输入区','No usable input')));
  assert.ok(get('geminiState').textContent.includes(ui('仅限扩展','extension only')));
  assert.ok(visible()[0].children[0]['aria-label'].includes(ui('仅限扩展','extension only')));
  changed({status:{newValue:{guestOnly:true,count:1,visitorAccepted:true,sources:[['gemini','group','guest']],targets:[['gemini','guest']]}}},'session');
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(get('geminiState').textContent.includes(ui('已连桌宠','paired')));
  assert.ok(visible()[0].children[0]['aria-label'].includes(ui('已连桌宠','paired')));
  assert.ok(visible()[0].children[0]['aria-label'].includes(ui('Chrome 标签组','Chrome tab group')));
  assert.equal(sourceCount('guest'),'1');
  assert.equal(sourceCount('group'),'1');
  await visible()[0].children[0].onclick();
  assert.equal(lastClick.ticket,'clean');
  console.log('PASS guests-only panel, old snapshot suppression, read-only group and original guest tab',language);
}
(async () => { for (const lang of ['zh-CN','en']) await test(lang); })();
