'use strict';
// Exercise both pairing paths without a DOM package or a real credential.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
async function test(language) {
  const read = file => fs.readFileSync(__dirname + '/hooks/chrome/' + file, 'utf8');
  const fields = new Map([...read('options.html').matchAll(/ id="([^"]+)"/g)]
    .map(([,id]) => [id,{ replaceChildren() {}, textContent:'', value:'' }]));
  const heading = read('options.html').match(/<h1 id="heading">([^<]+)</)[1];
  fields.get('heading').textContent = heading;
  const form = {};
  const report = [];
  fields.get('report').append = row => report.push(row);
  let changed;

  const get = id => fields.get(id);
  const actions = [];
  const prefs = {};
  const chrome = { i18n:{getUILanguage:() => language}, storage:{
    local:{
      async get() { return prefs; },
      async setAccessLevel({accessLevel}) { actions.push(accessLevel); },
      async set(values) { actions.push('save'); Object.assign(prefs,values); }
    },
    session:{ async get() { return {}; } },
    onChanged:{addListener(callback) { changed = callback; }}
  }};
  vm.runInNewContext(read('options.js'),{
    document:{ createElement:() => ({append(name,detail) { this.value = [name,detail.textContent]; }}), getElementById:get, documentElement:{}, querySelector:() => form },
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
  update('pending');
  assert.equal(get('pending').hidden,false);
  assert.deepEqual(report[3].value,['Gemini',ui('待刷新 1','refresh 1')]);
  report.length = 0;
  update('none');
  assert.equal(get('pending').hidden,true);
  assert.deepEqual(report[3].value,['Gemini',ui('仅对话 1','chat only 1')]);
  assert.ok(get('status').textContent.includes(ui('1 个对话','1 chat,')));
  await get('disconnect').onclick();
  assert.equal(prefs.enabled,false);
  assert.equal(prefs.token,'');
  get('port').valueAsNumber = 7337;
  get('token').value = 'another-test-value';
  await form.onsubmit({ preventDefault() {} });
  assert.deepEqual(prefs,{port:7337,token:'another-test-value',enabled:true});
  assert.equal(get('token').value,'');
  console.log('PASS local file, invalid inputs, trusted storage, disconnect and manual pairing',language);
}
(async () => { for (const lang of ['zh-CN','en']) await test(lang); })();
