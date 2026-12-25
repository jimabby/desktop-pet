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
