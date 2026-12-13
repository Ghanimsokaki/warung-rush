// Sticker album, trophies and Juragan stars (js/collect.js), loaded the way the browser does.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, Date };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['data.js', 'meta.js', 'collect.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx);
const WR = ctx.WR;

const profile = (level = 1) => ({
  level, xp: 0, coins: 0, album: [], trophies: {},
  stats: { rounds: 0, totalServed: 0, totalCoins: 0, bestCombo: 0, wins: 0, stars: 0 },
});

test('album keys are unique and cover every page', () => {
  const pages = WR.Collect.pages(profile());
  const keys = pages.flatMap((pg) => pg.items.map((i) => i.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(WR.Collect.total(), keys.length);
  assert.ok(WR.Collect.isKey('food:esteh'));
  assert.ok(WR.Collect.isKey('cust:vip'));
  assert.ok(!WR.Collect.isKey('food:custom1'));
});

test('new stickers pay once; duplicates and unknown keys are ignored', () => {
  const p = profile(5);
  const a = WR.Collect.addStickers(p, ['food:esteh', 'food:esteh', 'shelf:kerupuk', 'food:nope']);
  assert.equal(a.stickers.length, 2);
  assert.equal(a.base, 2 * WR.Collect.stickerCoins(5));
  assert.equal(p.coins, a.coins);
  assert.equal(WR.Collect.albumCount(p), 2);
  const b = WR.Collect.addStickers(p, ['food:esteh']);
  assert.equal(b.stickers.length, 0);
  assert.equal(b.coins, 0);
});

test('a full page and the full album give bonuses exactly once', () => {
  const p = profile(3);
  const pages = WR.Collect.pages(p);
  const shelf = pages.find((pg) => pg.id === 'shelf').items.map((i) => i.key);
  const r = WR.Collect.addStickers(p, shelf);
  assert.equal(r.pages.length, 1);
  assert.equal(r.xp, 10);
  assert.equal(r.coins, shelf.length * WR.Collect.stickerCoins(3) + WR.Collect.pageCoins(3));
  const rest = pages.flatMap((pg) => pg.items.map((i) => i.key)).filter((k) => !shelf.includes(k));
  const all = WR.Collect.addStickers(p, rest);
  assert.ok(all.album);
  assert.equal(all.pages.length, pages.length - 1);
  assert.equal(WR.Collect.addStickers(p, rest).coins, 0);
});

test('trophies: tiers are claimed one at a time, in order', () => {
  const p = profile();
  assert.equal(WR.Collect.readyCount(p), 0);
  p.stats.totalServed = 300; // bronze (50) and silver (250)
  assert.equal(WR.Collect.readyCount(p), 1);
  const one = WR.Collect.claim(p, 'served');
  assert.equal(one.name, 'Bronze');
  assert.equal(p.coins, WR.TROPHY_TIERS[0].coins);
  const two = WR.Collect.claim(p, 'served');
  assert.equal(two.name, 'Silver');
  assert.equal(WR.Collect.claim(p, 'served'), null);
  assert.equal(WR.Collect.tiersClaimed(p), 2);
  assert.equal(WR.Collect.claim(p, 'nope'), null);
});

test('lifetime stats add up and feed trophies', () => {
  const p = profile();
  WR.Collect.addLife(p, { perfect: 20, vip: 3, special: 'x' });
  WR.Collect.addLife(p, { perfect: 6, vip: 2 });
  assert.equal(p.stats.life.perfect, 26);
  assert.equal(p.stats.life.vip, 5);
  assert.equal(p.stats.life.special, 0);
  const vip = WR.Collect.trophies(p).find((t) => t.id === 'vip');
  assert.ok(vip.ready);
});

test('the album trophy tops out at every sticker', () => {
  const t = WR.TROPHIES.find((x) => x.id === 'album');
  assert.equal(t.goals[3], WR.Collect.total());
});

test('Juragan stars: none before the last level, then a chest every STAR_XP', () => {
  const base = WR.levelXp(WR.MAX_LEVEL);
  assert.equal(WR.Collect.juraganStars(base - 1), 0);
  assert.equal(WR.Collect.juraganStars(base + WR.STAR_XP * 2 + 5), 2);
  const p = profile(30);
  p.xp = base + WR.STAR_XP + 1;
  const paid = WR.Collect.payStars(p);
  assert.equal(paid.length, 1);
  assert.equal(p.coins, WR.Collect.starChest(1));
  assert.equal(WR.Collect.payStars(p).length, 0);
  // Far past the last level: at most 3 chests at once.
  const q = profile(30);
  q.xp = base + WR.STAR_XP * 20;
  assert.equal(WR.Collect.payStars(q).length, 3);
  assert.equal(q.juragan, 20);
});
