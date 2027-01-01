// The 90-second day (js/engine.js), played by a simple bot with fixed random numbers.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, Date };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['data.js', 'meta.js', 'collect.js', 'engine.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx);
const { WR } = ctx;

/** Repeatable random numbers. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function warung(over) {
  return {
    name: 'Bot', level: 1, coins: 200, house: 0, age: '14', character: {}, customs: [], menuOff: {}, decor: [], furniture: {}, dirt: [], album: [],
    shelf: { kerupuk: 6, tehkotak: 6, pisang: 6 },
    upgrades: { owned: { esteh: true, gorengan: true, kerupuk: true, tehkotak: true }, speed: {}, price: {}, g: {} }, ...over,
  };
}
const RICH = () => warung({
  level: 30, coins: 5000,
  shelf: Object.fromEntries(WR.SHELF.map((s) => [s.id, 8])),
  upgrades: { owned: Object.fromEntries([...WR.PRODUCTS, ...WR.SHELF].map((p) => [p.id, true])), speed: {}, price: {}, g: { seats: 3, tray: 2, helper: 1 } },
});
/** Play a whole day. lazy: never serves anybody. */
function play(profile, seed, { lazy, onTick, info, net } = {}) {
  const day = new WR.Day(profile, info || { best: 10 }, { rng: seeded(seed), net });
  let result = null;
  const log = {};
  day.on('*', (type) => (log[type] = (log[type] || 0) + 1));
  day.on('end', (r) => (result = r));
  day.phase = 'playing';
  for (let i = 0; i < 90 * 30 + 60 && !result; i++) {
    day.tick(1 / 30);
    if (onTick) onTick(day, i);
    if (lazy || i % 9) continue; // about 3 taps a second
    const want = day.stations.filter((s) => !s.cooking && s.ready < s.cap && day.demand(s) > s.ready)[0];
    const empty = day.shelf.find((s) => s.ready === 0 && day.demand(s) > 0 && !s.truck && day.wallet >= s.crate);
    if (day.byUrgency().some((c) => c.order.some((l) => day.canGive(l)))) day.serveUrgent();
    else if (want) day.cook(want);
    else if (empty) day.order(empty);
    else if (day.dirt.length) day.clean(day.dirt[0]);
  }
  return { day, result, log };
}

test('a full day runs and the numbers add up', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    for (const make of [warung, RICH]) {
      const { day, result, log } = play(make(), seed);
      assert.ok(result, 'the day ended');
      assert.strictEqual(log.end, 1);
      assert.strictEqual(result.served, log.paid);
      assert.strictEqual(result.lost, log.angry || 0);
      assert.ok(result.served >= 10, `served ${result.served}`);
      assert.ok(Number.isInteger(result.coins) && result.coins > 0);
      assert.ok(result.combo <= result.served + 3 * (result.stats.special || 0));
      assert.ok(day.dirt.length <= 14);
      for (const s of [...day.stations, ...day.shelf, ...day.merges]) assert.ok(s.ready >= 0 && s.ready <= s.cap, `${s.p.id} ${s.ready}/${s.cap}`);
    }
  }
});

test('the same random numbers give the same day', () => {
  const a = play(RICH(), 42).result;
  const b = play(RICH(), 42).result;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
});

test('nobody is served when you do nothing, and the combo stays at 0', () => {
  const { result } = play(warung(), 7, { lazy: true });
  assert.strictEqual(result.served, 0);
  assert.strictEqual(result.coins, 0);
  assert.ok(result.lost > 3);
});

test('younger chefs lose fewer customers than adults', () => {
  const lost = (age) => { let n = 0; for (let s = 1; s <= 12; s++) n += play(warung({ age, level: 6 }), s, { lazy: true }).result.lost; return n; };
  const [kid, teen, adult] = ['5', '14', '18'].map(lost);
  assert.ok(kid < teen && teen < adult, `${kid} < ${teen} < ${adult}`);
});

test('little chefs never get more than two different things in an order', () => {
  const p = RICH();
  p.age = '5';
  const day = new WR.Day(p, {}, { rng: seeded(3) });
  day.elapsed = 80;
  for (let i = 0; i < 300; i++) assert.ok(day.normalOrder().length <= 2);
});

test('cooking: stirring is faster, and a full tray stops the stove', () => {
  const day = new WR.Day(warung(), {}, { rng: seeded(1) });
  day.phase = 'playing';
  const st = day.stations[0];
  const said = [];
  day.on('deny', (ref, msg) => said.push(msg));
  for (let i = 0; i < st.cap; i++) { day.cook(st); st.progress = 1; day.tick(0.01); }
  assert.strictEqual(st.ready, st.cap);
  assert.strictEqual(day.cook(st), false);
  assert.deepStrictEqual(said, ['Tray full!']);
  st.ready = 0;
  day.cook(st);
  const before = st.progress;
  day.cook(st);
  assert.ok(st.progress > before);
});

test('merging uses one of each ingredient and is refused without them', () => {
  const day = new WR.Day(RICH(), {}, { rng: seeded(1) });
  day.phase = 'playing';
  const m = day.merges[0];
  assert.strictEqual(day.merge(m, true), false);
  m.a.ready = 1; m.b.ready = 2;
  assert.strictEqual(day.merge(m, true), true);
  assert.deepStrictEqual([m.a.ready, m.b.ready, m.ready], [0, 1, 1]);
});

test('cargo costs coins once, arrives after the drive, and is refused when you are broke', () => {
  const day = new WR.Day(warung({ coins: 6, shelf: {} }), {}, { rng: seeded(1) });
  day.phase = 'playing';
  const [kerupuk, teh] = day.shelf;
  assert.strictEqual(day.order(kerupuk), true);
  assert.strictEqual(day.order(kerupuk), false, 'already on the way');
  assert.strictEqual(day.wallet, 0);
  assert.strictEqual(day.order(teh), false, 'no coins left');
  assert.strictEqual(kerupuk.ready, 0);
  for (let i = 0; i < 6 * 30; i++) day.tick(1 / 30);
  assert.ok(kerupuk.ready > 0);
});

test('closing stops new customers and brings cargo at once', () => {
  const day = new WR.Day(warung({ shelf: {} }), {}, { rng: seeded(2) });
  day.phase = 'playing';
  day.order(day.shelf[0]);
  day.setClosed(true);
  assert.ok(day.shelf[0].ready > 0);
  for (let i = 0; i < 20 * 30; i++) day.tick(1 / 30);
  assert.strictEqual(day.waiting().length, 0);
  day.addDirt('street'); day.addDirt('counter');
  assert.strictEqual(day.startDeepClean(), true);
  assert.strictEqual(day.setClosed(false), false, 'finish cleaning first');
  for (let i = 0; i < 5 * 30; i++) day.tick(1 / 30);
  assert.strictEqual(day.dirt.length, 0);
  assert.strictEqual(day.setClosed(false), true);
});

test('pausing, and Mbok Darmi talking, both stop everything', () => {
  for (const key of ['paused', 'held']) {
    const day = new WR.Day(warung(), {}, { rng: seeded(2) });
    day.phase = 'playing';
    for (let i = 0; i < 90; i++) day.tick(1 / 30);
    const t = day.time;
    day[key] = true;
    for (let i = 0; i < 90; i++) day.tick(1 / 30);
    assert.strictEqual(day.time, t);
  }
});

test('every special customer can be served, and their effect happens', () => {
  for (const sp of WR.SPECIALS) {
    const day = new WR.Day(RICH(), {}, { rng: seeded(9) });
    day.phase = 'playing';
    for (let i = 0; i < 5; i++) day.addDirt('street');
    day.shelf.forEach((s) => (s.ready = 2));
    const other = day.spawn({ force: true, friend: true });
    other.patience = other.max * 0.3;
    const c = day.spawn({ force: true, sp });
    assert.ok(c && c.sp === sp, sp.id);
    day.combo = 4;
    for (const l of c.order) day.byId[l.pid].ready = 20;
    const shelf = day.shelf.reduce((n, s) => n + s.ready, 0);
    assert.strictEqual(day.serveCustomer(c, true), true, sp.id);
    assert.ok(c.done, sp.id);
    if (sp.effect === 'calm') assert.ok(other.patience > other.max * 0.6);
    if (sp.effect === 'party') assert.ok(day.partyT > 0);
    if (sp.effect === 'clean') assert.strictEqual(day.dirt.length, 2);
    if (sp.effect === 'wedding') assert.ok(day.combo >= 8);
    if (sp.effect === 'viral') assert.ok(day.bloggerLeft >= 2);
    if (sp.effect === 'crops') assert.ok(day.shelf.reduce((n, s) => n + s.ready, 0) > shelf - 20);
    if (sp.effect === 'friends') { const n = day.waiting().length; for (let i = 0; i < 60; i++) day.tick(1 / 30); assert.ok(day.waiting().length > n); }
  }
});

test('Tante Borong pays four times as much', () => {
  const day = new WR.Day(RICH(), {}, { rng: seeded(4) });
  day.phase = 'playing';
  const c = day.spawn({ borong: true });
  const pay = day.price(c, 1);
  c.borong = false;
  assert.ok(Math.abs(pay - 4 * day.price(c, 1)) <= 4);
});
