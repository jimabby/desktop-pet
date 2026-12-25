'use strict';
const assert = require('node:assert/strict');
const { queue, placement } = require('./src/quick-tasks');
const prompt = { key:'c', source:'Pet', jumpId:1, canJump:true, at:9, jumpLabel:'Open', project:'/private/folder/Roofs', text:'private', link:'private', pid:1 };
const sessions = ['done','busy','error','expired','dismissed','detected'].map((status,i) => ({ key:status, status, updatedAt:i, startedAt:i }));
const view = { sessions:[...sessions, { ...prompt, status:'confirm' }], prompts:[prompt,{ ...prompt,key:'a',at:3 },{ ...prompt,key:'b',acked:true },{ ...prompt,key:'d',snoozedUntil:88 }] };
const q = queue(view,80);
assert.deepEqual([q.count,q.working,q.errors],[2,1,1]);
assert.deepEqual(q.rows.map(r=>r.key), ['a','c','error','busy','detected','done']);
assert.equal(q.rows[0].project,'Roofs');
assert(!JSON.stringify(q).includes('private'));
assert.equal(queue(view,88).count,3);
assert.equal(queue({prompts:[],sessions:[]},80).rows.length,0);
assert.equal(queue({prompts:[],sessions:Array(23).fill(sessions[0])},80).more,15);
for(const area of [{x:-1440,y:32,width:1440,height:868},{x:0,y:0,width:320,height:260}]) {
  for(const x of [area.x,area.x+area.width-240]) {
    const p = placement({x,y:area.y,width:240,height:320},area);
    assert(p.x>=area.x && p.y>=area.y && p.x+p.width<=area.x+area.width && p.y+p.height<=area.y+area.height);
  }
}
console.log('PASS quick task queue, labels, snooze, overflow and placement');
assert.equal(q.delayedCount,1);
assert.equal(q.delayed[0].until,88);
assert.equal(q.delayed[0].key,'d');
assert(!JSON.stringify(q.delayed).includes('private'));
assert.equal(queue(view,88).delayedCount,0);
assert.deepEqual(queue({sessions:[],prompts:[
  {...prompt,key:'a',snoozedUntil:150},{...prompt,key:'b',snoozedUntil:101}
]},100).delayed.map(r=>r.key), ['b','a']);
console.log('PASS upcoming reminders, independent counts and wake boundary');
