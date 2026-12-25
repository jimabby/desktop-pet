'use strict';

// Local calendar days, not elapsed 24-hour periods. No streaks to lose.
const careKinds = ['pet', 'treat', 'play', 'focus'];
const bloomUnlocks = { glasses: 1, cap: 2, headphones: 3, scarf: 5, crown: 7 };

function dayKey(date = new Date()) {
  const two = n => String(n).padStart(2, '0');
  return [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
}

function sanitizeGarden(value) {
  const picked = Array.isArray(value?.care) ? value.care : [];
  const care = careKinds.filter(k => picked.includes(k));
  const day = typeof value?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.day) ? value.day : '';
  const blooms = Number.isSafeInteger(value?.blooms) ? Math.min(1000000, Math.max(0, value.blooms)) : 0;
  return { day, care: day ? care : [], blooms };
}

function gardenToday(value, date) {
  const garden = sanitizeGarden(value);
  const today = dayKey(date);
  // Don't issue a second award when a clock change moves back across midnight.
  if (garden.day < today) return { day: today, care: [], blooms: garden.blooms };
  return garden;
}

function tend(value, kind, date) {
  const garden = gardenToday(value, date);
  if (careKinds.includes(kind) && !garden.care.includes(kind)) {
    garden.care.push(kind);
    if (garden.care.length === 2) garden.blooms++;
  }
  return garden;
}

function earned(name, tasks, required, blooms) {
  return tasks >= required || (Object.hasOwn(bloomUnlocks, name) && blooms >= bloomUnlocks[name]);
}

module.exports = { bloomUnlocks, earned, sanitizeGarden, gardenToday, tend };
