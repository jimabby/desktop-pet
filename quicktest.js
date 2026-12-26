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
const many = Array.from({length:19}, (_,n)=>({...prompt, key:'k'+n, project:'/home/private/Agent '+n, at:n}));
const open = queue({sessions:[], prompts:many},80,Infinity);
assert.equal(open.rows.length,19);
assert.equal(open.more,0);
assert.equal(open.rows[18].project,'Agent 18');
assert(!JSON.stringify(open).includes('private'));
const narrow = {x:-400,y:28,width:400,height:1100};
const edge = placement({x:-320,y:780,width:240,height:320},narrow);
assert(edge.y+edge.height<=780 && edge.x>=-400 && edge.x+edge.width<=0);
for (let x=-700;x<200;x+=53) for(let y=-580;y<700;y+=97) {
  const b=placement({x,y,width:180,height:240},{x:-510,y:-210,width:510,height:580});
  assert(b.x>=-510 && b.y>=-210 && b.x+b.width<=0 && b.y+b.height<=370);
}
console.log('PASS project search scope, narrow displays and negative monitor coordinates');

const fullArea = { x: 0, y: 0, width: 1440, height: 900 };
const anchor = { x: 1180, y: 610, width: 180, height: 220 };
const five = placement(anchor, fullArea, 5);
assert(five.height >= 570 && five.width >= 350);
assert.deepEqual(placement(anchor, fullArea, 19), five);
assert(placement(anchor, fullArea, 3).height < placement(anchor, fullArea, 4).height);
const tight = placement(anchor, { x: -320, y: 35, width: 320, height: 375 }, 5);
assert.deepEqual(tight, { x: -320, y: 35, width: 320, height: 375 });
console.log('PASS panel fits five short rows when space permits and respects smaller work areas');
