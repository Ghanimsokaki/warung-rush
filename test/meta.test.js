// Missions, stars, lucky box and daily streak (js/meta.js), loaded the way the browser does.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, Date };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['data.js', 'meta.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx);
const WR = ctx.WR;

const profile = (level = 1) => ({
  level, xp: 0, coins: 0, missions: [], streak: {}, shelf: { kerupuk: 2 },
  upgrades: { owned: { kerupuk: true, tehkotak: true } }, stats: { bestCoins: 100 },
});

test('star targets grow with level and are ordered', () => {
  for (let L = 1; L <= 30; L++) {
    const [a, b, c] = WR.starTargets(L);
    assert.ok(a < b && b < c, `level ${L}`);
  }
  assert.equal(WR.starsFor(0, 1), 0);
  assert.equal(WR.starsFor(WR.starTargets(5)[2], 5), 3);
});

test('always three different missions available for the level', () => {
  const p = profile(1);
  WR.Meta.ensureMissions(p);
  assert.equal(p.missions.length, 3);
  assert.equal(new Set(p.missions.map((m) => m.id)).size, 3);
  for (const m of p.missions) assert.ok(WR.Meta.tpl(m).min <= 1);
});

test('sum missions keep progress; finished missions pay and are replaced', () => {
  const p = profile(3);
  p.missions = [
    { id: 'serveSum', goal: 30, progress: 0, coins: 90, xp: 3 },
    { id: 'comboDay', goal: 6, progress: 0, coins: 120, xp: 3 },
    { id: 'win', goal: 1, progress: 0, coins: 120, xp: 3 },
  ];
  let done = WR.Meta.finishDay(p, { served: 20, combo: 4, win: 0 });
  assert.equal(done.length, 0);
  assert.equal(p.missions.find((m) => m.id === 'serveSum').progress, 20);
  assert.equal(WR.Meta.liveDone(p, { served: 10 }).map((m) => m.id).join(), 'serveSum');
  assert.equal(WR.Meta.liveDone(p, { served: 1, win: 1 }).length, 0, 'end-of-day missions are not live');
  done = WR.Meta.finishDay(p, { served: 12, combo: 7, win: 1 });
  assert.equal(done.length, 3);
  assert.equal(p.coins, 330);
  assert.equal(p.xp, 9);
  assert.equal(p.missions.length, 3);
  assert.ok(p.missions.every((m) => !['serveSum', 'comboDay', 'win'].includes(m.id)), 'no repeats right away');
});

test('lucky box gives three rewards that apply', () => {
  const p = profile(10);
  for (let i = 0; i < 200; i++) {
    const boxes = WR.Meta.rollBox(p, 1 + (i % 3));
    assert.equal(boxes.length, 3);
    for (const b of boxes) assert.ok(['coins', 'xp', 'crate'].includes(b.kind) && b.amount > 0 && b.label);
  }
  WR.Meta.applyReward(p, { kind: 'crate', item: 'kerupuk', amount: 6 }, 8);
  assert.equal(p.shelf.kerupuk, 8, 'capped by shelf size');
});

test('daily streak counts consecutive days and resets after a gap', () => {
  const p = profile(5);
  const d1 = new Date(2026, 11, 10, 9);
  let g = WR.Meta.dailyGift(p, d1);
  assert.equal(g.count, 1);
  WR.Meta.claimGift(p, g, d1);
  assert.equal(WR.Meta.dailyGift(p, new Date(2026, 11, 10, 22)), null, 'once a day');
  g = WR.Meta.dailyGift(p, new Date(2026, 11, 11, 8));
  assert.equal(g.count, 2);
  assert.ok(g.coins > 0);
  WR.Meta.claimGift(p, g, new Date(2026, 11, 11, 8));
  g = WR.Meta.dailyGift(p, new Date(2026, 11, 14, 8));
  assert.equal(g.count, 1, 'missed days reset the streak');
  // day 7 gives the big chest with XP
  p.streak = { last: '2026-12-20', count: 6 };
  g = WR.Meta.dailyGift(p, new Date(2026, 11, 21, 8));
  assert.equal(g.idx, 6);
  assert.ok(g.xp > 0);
});

test('merge recipes use real ingredients that unlock no later than the recipe', () => {
  const all = [...WR.PRODUCTS, ...WR.SHELF];
  const ids = new Set();
  for (const m of WR.MERGES) {
    assert.ok(!ids.has(m.id), `duplicate ${m.id}`);
    ids.add(m.id);
    assert.ok(!all.some((p) => p.id === m.id), `${m.id} clashes with a product id`);
    const a = all.find((p) => p.id === m.a);
    const b = all.find((p) => p.id === m.b);
    assert.ok(a && b, `${m.id} ingredients exist`);
    assert.ok(a.level <= m.level && b.level <= m.level, `${m.id} ingredients unlock first`);
    assert.ok(WR.LEVEL_UNLOCKS[m.level].some((u) => u.kind === 'merge'), `${m.id} listed in unlocks`);
  }
  assert.ok(WR.MERGE_KEYS.length >= WR.MERGES.length);
  const taken = [...WR.COOK_KEYS, ...WR.SERVE_KEYS, ...WR.SHELF_KEYS, 'c', 'm', 'p', ' '];
  for (const k of WR.MERGE_KEYS) assert.ok(!taken.includes(k), `merge key ${k} is free`);
});

test('special customers are well formed and fit in a normal day', () => {
  const total = WR.SPECIALS.reduce((n, s) => n + s.chance, 0);
  assert.ok(total > 0.1, `total chance ${total}`);
  // However many are unlocked, at most ~30% of customers are special.
  for (let L = 1; L <= 40; L++) {
    const odds = WR.specialOdds(L).reduce((n, o) => n + o.chance, 0);
    assert.ok(odds < 0.3, `level ${L}: ${odds}`);
  }
  assert.ok(Math.abs(WR.specialOdds(1).reduce((n, o) => n + o.chance, 0) - 0.03) < 1e-9, 'early levels keep their odds');
  for (const s of WR.SPECIALS) {
    assert.ok(s.face && s.badge && s.name && s.tag, s.id);
    assert.ok(!s.order || ['small', 'bulk', 'many', 'best', 'newest'].includes(s.order), s.id);
  }
  assert.ok(WR.FACES.length >= 40);
});

test('age groups: younger chefs get an easier game, the default is the normal one', () => {
  assert.strictEqual(WR.AGES.length, 5);
  assert.strictEqual(WR.ageInfo(null).id, '14');
  assert.strictEqual(WR.ageInfo('nope').patience, 1);
  for (let i = 1; i < WR.AGES.length; i++) {
    const a = WR.AGES[i - 1], b = WR.AGES[i];
    assert.ok(a.patience > b.patience, `${a.id} is more patient than ${b.id}`);
    assert.ok(a.spawn > b.spawn, `${a.id} has customers further apart than ${b.id}`);
    assert.ok(a.breakMin < b.breakMin, `${a.id} gets a break sooner than ${b.id}`);
    assert.ok(a.lines <= b.lines);
  }
  for (const a of WR.AGES) assert.ok(a.icon && a.label && a.name && a.desc && a.lines >= 1, a.id);
});

test('merge and special missions only appear once they make sense', () => {
  const ids = (L) => WR.MISSIONS.filter((t) => L >= t.min).map((t) => t.id);
  assert.ok(!ids(1).includes('mergeSum'));
  assert.ok(ids(4).includes('mergeSum'));
  assert.ok(ids(2).includes('specialSum'));
});
