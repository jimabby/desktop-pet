'use strict';
const assert = require('node:assert/strict');
const { sanitizeGarden, gardenToday, tend, earned, bloomUnlocks } = require('./src/garden');
const { safeSettings } = require('./src/companion');
const friday = new Date(2026, 11, 25, 23, 59);
const saturday = new Date(2026, 11, 26, 0, 1);
let garden = tend(null, 'pet', friday);
assert.deepEqual(garden, {day:'2026-12-25',care:['pet'],blooms:0});
assert.deepEqual(tend(garden,'pet', friday), garden);
assert.deepEqual(tend(garden,'other', friday), garden);
garden = tend(garden, 'treat', friday);
assert.equal(garden.blooms,1);
assert.equal(tend(tend(garden,'focus',friday),'play',friday).blooms,1);
assert.deepEqual(gardenToday(garden,saturday), {day:'2026-12-26',care:[],blooms:1});
garden = tend(tend(garden,'focus',saturday),'play',saturday);
assert.equal(garden.blooms,2);
assert.equal(tend(tend(garden,'treat',friday),'pet',friday).blooms,2);
const next = new Date(2027, 0, 7);
assert.deepEqual(gardenToday(garden,next), {day:'2027-01-07',care:[],blooms:2});
assert.deepEqual(sanitizeGarden({care:['pet','pet','junk','focus'],day:'2026-11-30',blooms:-1}),{care:['pet','focus'],day:'2026-11-30',blooms:0});
assert.equal(sanitizeGarden({blooms:Infinity}).blooms,0);
assert.deepEqual(safeSettings({garden}).garden,gardenToday(garden,saturday));
assert(!Object.hasOwn(safeSettings({}), 'garden'));
for(const [name,price] of Object.entries(bloomUnlocks)) {
  assert(!earned(name,0,10,price-1));
  assert(earned(name,0,10,price));
  assert(earned(name,10,10,0));
}
console.log('PASS daily flower limits, local dates, skipped days, time changes, restores and both reward paths');

// Drive the real garden controls with either IPC ordering, without opening a window.
async function checkGardenUI(zh) {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('./src/renderer/garden-ui.js'), 'utf8');
  const element = (dataset = {}) => ({
    dataset, textContent: '', children: [], firstChild: {},
    classList: { toggle() {}, add() {} }, append() {}, replaceChildren() {},
    setAttribute() {}, querySelector() { return this; }
  });
  const ids = new Map();
  const get = id => {
    if (!ids.has(id)) ids.set(id, element());
    return ids.get(id);
  };
  const tabs = ['garden','inbox','activity','setup'].map(page => element({page}));
  const buttons = ['pet','treat','play','focus'].map(kind => element({kind}));
  let timer, request;
  const statsAPI = {
    onPage() {},
    action: async action => {
      request = action;
      return {ok:true, message:'Treat enjoyed! +3 affection'};
    }
  };
  const view = vm.runInNewContext(source + '\npocket;', {
    window: {statsAPI, scrollTo() {}, dispatchEvent() {}},
    document: {
      documentElement:{}, getElementById:get, createElementNS:() => element(),
      querySelectorAll:selector => selector === 'nav button' ? tabs : buttons
    },
    activityLocale:{zh}, location:{search:''}, URLSearchParams, Event,
    setTimeout: (cb,ms) => (timer = {cb,ms}), clearTimeout: () => { timer = null; }
  });
  const status = () => get('companion-status').textContent;
  const render = (blooms, care, toy=false) => view.render({
    garden:{blooms, care}, toy, affection:4, bond:'New friends', petSkin:'slime',
    workMinutes:25, prompts:[], unlocked:[]
  });
  const done = ['pet','treat'];
  // The garden-change event arrives before the feeding response.
  render(0,['pet']);
  const feeding = buttons[1].onclick();
  render(1,done);
  await feeding;
  assert.match(status(), zh ? /雏菊开啦.*眼镜/ : /Daisy bloomed.*glasses/);
  assert.doesNotMatch(status(), zh ? /[a-z]/i : /[\u4e00-\u9fff]/u);
  assert.equal(timer.ms,6000);
  const first = timer;
  render(1,done);
  assert.equal(timer,first,'polling must not prolong a celebration');
  timer.cb();
  assert.equal(status(),'');
  render(1,done);
  assert.equal(status(),'','opening a completed garden does not replay an award');
  assert.match(get('care-hint').textContent, zh ? /第 1 朵花/ : /Flower #1/);
  // The action returns first on another day.
  render(1,['treat']);
  await buttons[0].onclick();
  render(2,done);
  assert.match(status(), zh ? /虞美人开啦.*帽子/ : /Poppy bloomed.*cap/);
  tabs[1].onclick();
  assert.equal(status(),'');
  assert.equal(timer,null);
  tabs[0].onclick();
  render(3,['pet']);
  render(4,done);
  assert.match(status(), zh ? /秋英开啦.*第 4 朵/ : /Cosmos bloomed.*4 flowers/);
  await buttons[2].onclick();
  assert.equal(request.type,'toy');
  assert.equal(request.wantPlaying,true);
  render(4,done,true);
  await buttons[2].onclick();
  assert.equal(request.wantPlaying,false);
}

(async () => {
  for (const zh of [true,false]) await checkGardenUI(zh);
  console.log('PASS localized bloom feedback, both IPC orders, poll deduplication and explicit play intents');
})().catch(error => { console.error(error); process.exitCode = 1; });
