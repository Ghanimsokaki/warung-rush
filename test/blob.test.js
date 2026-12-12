// Tests the Vercel Blob backend of api/scores.js with an in-memory fake of @vercel/blob.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const store = new Map(); // pathname -> body
let lists = 0;
const fakeBlob = {
  async put(pathname, body, opts) {
    assert.equal(opts.token, 'blob-token');
    assert.equal(opts.access, 'public');
    assert.equal(opts.addRandomSuffix, false);
    assert.ok(pathname.length < 900, 'pathname stays short');
    store.set(pathname, body);
    return { url: 'https://x.public.blob.vercel-storage.com/' + pathname, pathname };
  },
  async list({ prefix, token }) {
    assert.equal(token, 'blob-token');
    lists++;
    const blobs = [...store.keys()].filter((p) => p.startsWith(prefix)).map((p) => ({ pathname: p, url: 'https://x.public.blob.vercel-storage.com/' + p }));
    return { blobs, hasMore: false };
  },
  async del(urls) {
    for (const u of [].concat(urls)) store.delete(u.replace('https://x.public.blob.vercel-storage.com/', ''));
  },
};
require.cache[require.resolve('@vercel/blob')] = { id: '@vercel/blob', filename: '@vercel/blob', loaded: true, exports: fakeBlob };

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
process.env.BLOB_READ_WRITE_TOKEN = 'blob-token';
const handler = require(path.join('..', 'api', 'scores.js'));

function call(method, body, ip = '1.1.1.1') {
  return new Promise((resolve) => {
    const req = { method, headers: { 'x-real-ip': ip }, body };
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      end(s) { resolve({ status: this.statusCode, headers: this.headers, json: s ? JSON.parse(s) : null }); },
    };
    handler(req, res);
  });
}

test('pathname round-trips the entry, emoji names included', () => {
  const { blobPath, fromPath } = handler._internal;
  const rec = { id: 'abc', name: 'Bu Sri 🍜-x', served: 42, coins: 1234, combo: 9, day: 3, level: 7, house: 2, face: '🧕🏽', date: 1700000000000 };
  assert.deepEqual(fromPath(blobPath(rec)), rec);
  const better = blobPath({ ...rec, served: 43 });
  assert.ok(better < blobPath(rec), 'more served sorts first');
  assert.ok(blobPath({ ...rec, coins: 2000 }) < blobPath(rec), 'more coins breaks ties');
  assert.equal(fromPath('warung-rush/scores/garbage.json'), null);
});

test('POST then GET ranks by customers served, then coins', async () => {
  let r = await call('POST', { name: 'Budi', served: 10, coins: 90, combo: 4, day: 2, level: 3, house: 1, face: '🧕🏽' });
  assert.equal(r.status, 201);
  assert.equal(r.json.rank, 1);
  r = await call('POST', { name: 'Sri', served: 25, coins: 10 }, '2.2.2.2');
  assert.equal(r.json.rank, 1);
  r = await call('POST', { name: 'Joko', served: 25, coins: 50 }, '3.3.3.3');
  assert.equal(r.json.rank, 1, 'more coins wins a tie');
  assert.deepEqual(r.json.scores.map((s) => s.name), ['Joko', 'Sri', 'Budi']);
  assert.equal(r.json.scores[2].face, '🧕🏽');

  r = await call('POST', { name: 'Budi', served: 3, coins: 1 });
  assert.equal(r.status, 429, 'cooldown per IP');
  r = await call('POST', { name: '', served: 3 }, '4.4.4.4');
  assert.equal(r.status, 400);
  r = await call('POST', { name: 'Cheat', served: 9999 }, '5.5.5.5');
  assert.equal(r.status, 400);

  r = await call('GET');
  assert.equal(r.status, 200);
  assert.equal(r.json.total, 3);
  assert.equal(r.json.scores[0].name, 'Joko');
  assert.match(r.headers['Cache-Control'], /s-maxage/);
});

test('keeps only the top entries', async () => {
  for (let i = 0; i < 205; i++) await call('POST', { name: 'P' + i, served: 1 + (i % 100), coins: i }, '10.0.' + Math.floor(i / 250) + '.' + i);
  assert.ok(store.size <= 200, 'pruned to KEEP: ' + store.size);
  const r = await call('GET');
  assert.equal(r.json.scores.length, 50);
  assert.ok(r.json.scores.every((s, i, a) => i === 0 || a[i - 1].served >= s.served));
});
