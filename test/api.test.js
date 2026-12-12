// Accounts + one-entry-per-account leaderboard, run against every storage backend.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createApi, accountKey } = require('../lib/api-core');
const { fileStore, redisStore, blobStore, _internal } = require('../lib/stores');

// ---- fake Upstash (only the commands the store uses)
function fakeRedis() {
  const kv = new Map();
  const z = new Map();
  const h = new Map();
  const exec = ([cmd, ...a]) => {
    const desc = () => [...z.entries()].sort((x, y) => y[1] - x[1]).map((e) => e[0]);
    switch (cmd) {
      case 'GET': return kv.has(a[0]) ? kv.get(a[0]) : null;
      case 'SET': kv.set(a[0], a[1]); return 'OK';
      case 'ZADD': z.set(a[2], Number(a[1])); return 1;
      case 'ZREVRANGE': return desc().slice(Number(a[1]), Number(a[2]) + 1);
      case 'ZREMRANGEBYRANK': { const asc = desc().reverse(); const stop = asc.length + Number(a[2]); asc.slice(0, Math.max(0, stop + 1)).forEach((m) => z.delete(m)); return 0; }
      case 'HSET': h.set(a[1], a[2]); return 1;
      case 'ZREM': return z.delete(a[1]) ? 1 : 0;
      case 'HDEL': return h.delete(a[1]) ? 1 : 0;
      case 'SCAN': { const re = new RegExp('^' + a[2].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'); return ['0', [...kv.keys()].filter((k) => re.test(k))]; }
      case 'MGET': return a.map((k) => (kv.has(k) ? kv.get(k) : null));
      case 'HMGET': return a.slice(1).map((k) => (h.has(k) ? h.get(k) : null));
      default: throw new Error('unknown ' + cmd);
    }
  };
  global.fetch = async (url, opts) => {
    assert.equal(opts.headers.Authorization, 'Bearer rt');
    return { ok: true, json: async () => JSON.parse(opts.body).map((c) => ({ result: exec(c) })) };
  };
  return redisStore({ redisUrl: 'https://fake-redis', redisToken: 'rt', key: 'wr' });
}

// ---- fake @vercel/blob (+ fetch for public URLs)
function fakeBlob() {
  const files = new Map(); // pathname -> { body, at }
  let n = 0;
  const URL0 = 'https://x.public.blob.vercel-storage.com/';
  const lib = {
    async put(pathname, body, opts) {
      assert.equal(opts.token, 'bt');
      const p = opts.addRandomSuffix ? pathname.replace(/\.json$/, `-R${++n}.json`) : pathname;
      files.set(p, { body, at: new Date(Date.now() + n * 1000).toISOString() });
      return { url: URL0 + p, pathname: p };
    },
    async list({ prefix }) {
      const blobs = [...files.entries()].filter(([p]) => p.startsWith(prefix)).map(([p, f]) => ({ pathname: p, url: URL0 + p, uploadedAt: f.at }));
      return { blobs, hasMore: false };
    },
    async del(urls) { for (const u of [].concat(urls)) files.delete(u.replace(URL0, '')); },
  };
  global.fetch = async (url) => {
    const f = files.get(String(url).replace(URL0, ''));
    return f ? { ok: true, json: async () => JSON.parse(f.body) } : { ok: false, status: 404 };
  };
  const store = blobStore({ blobToken: 'bt' }, lib);
  store._files = files;
  return store;
}

const backends = {
  file: () => fileStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wr-')), 'data.json')),
  redis: fakeRedis,
  blob: fakeBlob,
};

const realFetch = global.fetch;
test.after(() => { global.fetch = realFetch; });

for (const [name, make] of Object.entries(backends)) {
  test(`${name}: accounts, login, cloud save and one entry per account`, async () => {
    const store = make();
    const api = createApi(store, { secret: 'test-secret', postCooldownMs: 0 });
    const ip = '1.2.3.4';
    const auth = (t) => ({ authorization: 'Bearer ' + t });

    // sign up
    let r = await api.account('POST', { action: 'signup', name: 'Juragan Budi', password: 'rahasia1', profile: { level: 3, day: 5, coins: 99, account: { token: 'x' } } }, {}, ip);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const token = r.body.token;
    assert.ok(token.startsWith('v1.'));

    // names are unique, case-insensitive; bad input refused
    r = await api.account('POST', { action: 'signup', name: 'juragan BUDI', password: 'whatever1' }, {}, ip);
    assert.equal(r.status, 409);
    assert.equal((await api.account('POST', { action: 'signup', name: 'ab', password: 'rahasia1' }, {}, ip)).status, 400);
    assert.equal((await api.account('POST', { action: 'signup', name: 'Sri', password: '123' }, {}, ip)).status, 400);
    assert.equal((await api.account('POST', { action: 'signup', name: '<script>', password: 'rahasia1' }, {}, ip)).status, 400);

    // log in
    r = await api.account('POST', { action: 'login', name: 'JURAGAN budi', password: 'wrong-pw' }, {}, ip);
    assert.equal(r.status, 401);
    r = await api.account('POST', { action: 'login', name: 'juragan budi', password: 'rahasia1' }, {}, ip);
    assert.equal(r.status, 200);
    assert.equal(r.body.name, 'Juragan Budi');
    assert.equal(r.body.save.profile.level, 3, 'the profile sent at sign-up is the first cloud save');
    assert.equal(r.body.save.profile.account, undefined, 'token never stored in the save');
    assert.equal(r.body.saveInfo.day, 5);

    // cloud save
    r = await api.account('POST', { action: 'save', profile: { level: 4, day: 9 } }, auth(token), ip);
    assert.equal(r.status, 200);
    r = await api.account('GET', null, auth(token), ip);
    assert.equal(r.body.save.profile.day, 9);
    assert.equal((await api.account('POST', { action: 'save', profile: { x: 'y'.repeat(200000) } }, auth(token), ip)).status, 429, 'save cooldown');
    assert.equal((await api.account('GET', null, auth(token.slice(0, -2) + 'xx'), ip)).status, 401, 'tampered token');

    // scores need a login; one entry per account, best day kept
    r = await api.scores('POST', { name: 'Fake', served: 10, coins: 50 }, {}, ip);
    assert.equal(r.status, 401);
    r = await api.scores('POST', { name: 'Someone Else', served: 10, coins: 50, face: '🧕🏽' }, auth(token), ip);
    assert.equal(r.status, 201);
    assert.equal(r.body.entry.name, 'Juragan Budi', 'name comes from the account');
    assert.equal(r.body.best, true);
    r = await api.scores('POST', { served: 4, coins: 999 }, auth(token), ip);
    assert.equal(r.body.best, false, 'a worse day keeps the best one');
    assert.equal(r.body.entry.served, 10);
    r = await api.scores('POST', { served: 15, coins: 1 }, auth(token), ip);
    assert.equal(r.body.best, true);

    r = await api.account('POST', { action: 'signup', name: 'Bu Sri', password: 'sambal99' }, {}, '5.6.7.8');
    const t2 = r.body.token;
    r = await api.scores('POST', { served: 12, coins: 7 }, auth(t2), ip);
    assert.equal(r.body.rank, 2);

    r = await api.scores('GET', null, {}, ip);
    assert.deepEqual(r.body.scores.map((s) => [s.name, s.served]), [['Juragan Budi', 15], ['Bu Sri', 12]]);
    assert.equal(r.body.total, 2);
    assert.ok(!('key' in r.body.scores[0]) && r.body.scores[0].uid);
    if (store._files) {
      const boardFiles = [...store._files.keys()].filter((p) => p.includes('/board/'));
      assert.equal(boardFiles.length, 2, 'old entries of an account are deleted');
      const userFiles = [...store._files.keys()].filter((p) => p.includes('/users/'));
      assert.equal(userFiles.length, 2, 'one save blob per account');
    }

    // change password
    r = await api.account('POST', { action: 'password', password: 'rahasia1', newPassword: 'baru1234' }, auth(token), ip);
    assert.equal(r.status, 200);
    assert.equal((await api.account('POST', { action: 'login', name: 'Juragan Budi', password: 'baru1234' }, {}, ip)).status, 200);
  });
}

test('login attempts are limited', async () => {
  const api = createApi(backends.file(), { secret: 's' });
  await api.account('POST', { action: 'signup', name: 'Target', password: 'rahasia1' }, {}, '9.9.9.9');
  let last;
  for (let i = 0; i < 12; i++) last = await api.account('POST', { action: 'login', name: 'Target', password: 'nope' + i }, {}, '9.9.9.' + i);
  assert.equal(last.status, 429);
});

test('account keys and board paths', () => {
  assert.equal(accountKey('  Bu   SRI '), 'bu sri');
  const rec = { id: 'a', uid: 'u1', name: 'Bu Sri 🍜-x', served: 42, coins: 1234, combo: 9, day: 3, level: 7, house: 2, face: '🧕🏽', date: 1700000000000 };
  assert.deepEqual(_internal.fromBoardPath(_internal.boardPath(rec)), rec);
  assert.ok(_internal.boardPath({ ...rec, served: 43 }) < _internal.boardPath(rec));
});

for (const [name, make] of Object.entries(backends)) {
  test(`${name}: admin can remove entries and ban players; others can't`, async () => {
    const store = make();
    const api = createApi(store, { secret: 'test-secret', postCooldownMs: 0, admins: 'Ghanim' });
    const auth = (t) => ({ authorization: 'Bearer ' + t });
    const sign = async (n, ip) => (await api.account('POST', { action: 'signup', name: n, password: 'rahasia1' }, {}, ip)).body;
    const admin = await sign('ghanim', '1.1.1.1');
    const budi = await sign('Budi', '2.2.2.2');
    const sri = await sign('Bu Sri', '3.3.3.3');
    assert.equal(admin.admin, true, 'admin by name, any letter case');
    assert.equal(budi.admin, false);
    assert.equal((await api.account('GET', null, auth(admin.token))).body.admin, true);
    assert.equal((await api.account('POST', { action: 'login', name: 'GHANIM', password: 'rahasia1' }, {}, '1.1.1.1')).body.admin, true);

    await api.scores('POST', { served: 20, coins: 5 }, auth(budi.token));
    await api.scores('POST', { served: 10, coins: 5 }, auth(sri.token));

    // non-admins are refused
    assert.equal((await api.account('POST', { action: 'admin-board' }, auth(budi.token))).status, 403);
    assert.equal((await api.account('POST', { action: 'admin-ban', uid: sri.uid }, auth(budi.token))).status, 403);
    assert.equal((await api.account('POST', { action: 'admin-board' }, {})).status, 401);

    let r = await api.account('POST', { action: 'admin-board' }, auth(admin.token));
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.scores.map((s) => s.name), ['Budi', 'Bu Sri']);

    // remove: entry gone, but the player may post again
    r = await api.account('POST', { action: 'admin-remove', uid: sri.uid }, auth(admin.token));
    assert.deepEqual(r.body.scores.map((s) => s.name), ['Budi']);
    assert.equal((await api.scores('POST', { served: 9, coins: 1 }, auth(sri.token))).status, 201);

    // ban by name: entry gone and posting blocked; login and save still work
    r = await api.account('POST', { action: 'admin-ban', name: 'budi' }, auth(admin.token));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.scores.map((s) => s.name), ['Bu Sri']);
    assert.deepEqual(r.body.bans.map((b) => b.name), ['Budi']);
    assert.equal((await api.scores('POST', { served: 30, coins: 1 }, auth(budi.token))).status, 403);
    assert.deepEqual((await api.scores('GET', null, {})).body.scores.map((s) => s.name), ['Bu Sri']);
    assert.equal((await api.account('POST', { action: 'login', name: 'Budi', password: 'rahasia1' }, {}, '2.2.2.2')).status, 200);

    // admins can't be banned; unknown names are reported
    assert.equal((await api.account('POST', { action: 'admin-ban', name: 'Ghanim' }, auth(admin.token))).status, 400);
    assert.equal((await api.account('POST', { action: 'admin-ban', name: 'Nobody' }, auth(admin.token))).status, 404);

    // the moderation record can't be reached by signing up
    assert.equal((await api.account('POST', { action: 'signup', name: '#moderation', password: 'rahasia1' }, {}, '4.4.4.4')).status, 400);

    // unban: can post again
    r = await api.account('POST', { action: 'admin-unban', uid: budi.uid }, auth(admin.token));
    assert.deepEqual(r.body.bans, []);
    assert.equal((await api.scores('POST', { served: 30, coins: 1 }, auth(budi.token))).status, 201);
  });
}

for (const [name, make] of Object.entries(backends)) {
  test(`${name}: admin analytics, gifts and setting a leaderboard score`, async () => {
    const store = make();
    const api = createApi(store, { secret: 'test-secret', postCooldownMs: 0, admins: 'ghanim' });
    const auth = (t) => ({ authorization: 'Bearer ' + t });
    const sign = async (n, ip, profile) => (await api.account('POST', { action: 'signup', name: n, password: 'rahasia1', profile }, {}, ip)).body;
    const admin = await sign('Ghanim', '1.1.1.1', { level: 30, day: 40, coins: 5, stats: { rounds: 39, totalServed: 900, totalCoins: 8000, bestServed: 44 }, settings: { lang: 'id' } });
    const budi = await sign('Budi', '2.2.2.2', { level: 7, day: 10, coins: 120, character: { face: '👳🏽' }, stats: { rounds: 9, totalServed: 150, totalCoins: 900, bestServed: 25 } });
    await sign('Bu Sri', '3.3.3.3');
    await api.scores('POST', { served: 20, coins: 5 }, auth(budi.token));
    // ban someone so moderation data exists (it must not count as a player)
    await api.account('POST', { action: 'admin-ban', name: 'Bu Sri' }, auth(admin.token));

    // analytics
    assert.equal((await api.account('POST', { action: 'admin-stats' }, auth(budi.token))).status, 403);
    let r = await api.account('POST', { action: 'admin-stats' }, auth(admin.token));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const st = r.body.stats;
    assert.equal(st.players, 3);
    assert.equal(st.new7, 3);
    assert.equal(st.active1, 3);
    assert.equal(st.days, 48);
    assert.equal(st.served, 1050);
    assert.equal(st.best, 44);
    assert.equal(st.onBoard, 1);
    assert.equal(st.banned, 1);
    assert.equal(st.signups[13], 3);
    assert.deepEqual(st.levels, [1, 1, 0, 0, 0, 1]);
    assert.equal(st.langs.id, 1);
    assert.equal(st.topLevel[0].name, 'Ghanim');
    assert.ok(!JSON.stringify(st).includes('hash'), 'no password data');

    // gifts: queued on the account, survive a cloud save, claimed once
    assert.equal((await api.account('POST', { action: 'admin-gift', name: 'Budi', coins: 500 }, auth(budi.token))).status, 403);
    assert.equal((await api.account('POST', { action: 'admin-gift', name: 'Budi' }, auth(admin.token))).status, 400);
    assert.equal((await api.account('POST', { action: 'admin-gift', name: 'Nobody', coins: 5 }, auth(admin.token))).status, 404);
    r = await api.account('POST', { action: 'admin-gift', name: 'budi', coins: 500, xp: 40, note: 'Selamat <b>!' }, auth(admin.token));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.to, 'Budi');
    await api.account('POST', { action: 'admin-gift', name: 'Budi', coins: 9e9 }, auth(admin.token));
    await api.account('POST', { action: 'save', profile: { level: 8, character: { face: '👳🏽' } } }, auth(budi.token), '2.2.2.2');
    r = await api.account('GET', null, auth(budi.token));
    assert.equal(r.body.gifts.length, 2);
    assert.deepEqual(r.body.gifts.map((g) => g.coins), [500, 1000000], 'coins capped');
    assert.equal(r.body.gifts[0].note, 'Selamat b!', 'no markup in notes');
    assert.equal(r.body.gifts[0].from, 'Ghanim');
    r = await api.account('POST', { action: 'claim-gifts', ids: [r.body.gifts[0].id] }, auth(budi.token));
    assert.equal(r.body.gifts.length, 1);
    assert.equal((await api.account('GET', null, auth(budi.token))).body.gifts.length, 1);

    // set score: puts any player at the top, beyond the normal limit
    assert.equal((await api.account('POST', { action: 'admin-setscore', name: 'Budi', served: 999 }, auth(budi.token))).status, 403);
    r = await api.account('POST', { action: 'admin-setscore', name: 'Ghanim', served: 300, coins: 4000 }, auth(admin.token));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.scores.map((x) => [x.name, x.served]), [['Ghanim', 300], ['Budi', 20]]);
    assert.equal(r.body.scores[0].level, 30);
    r = await api.account('POST', { action: 'admin-setscore', name: 'Budi', served: 5000, coins: 1 }, auth(admin.token));
    assert.deepEqual(r.body.scores.map((x) => [x.name, x.served]), [['Budi', 999], ['Ghanim', 300]], 'capped at 999, one entry each');
    assert.equal(r.body.scores[0].face, '👳🏽');
    assert.equal((await api.account('POST', { action: 'admin-setscore', name: 'Budi', served: 0 }, auth(admin.token))).status, 400);
    // a normal (worse) day afterwards keeps the set score
    r = await api.scores('POST', { served: 30, coins: 9 }, auth(budi.token));
    assert.equal(r.body.entry.served, 999);
    assert.deepEqual((await api.scores('GET', null, {})).body.scores.map((x) => x.name), ['Budi', 'Ghanim']);
  });
}
