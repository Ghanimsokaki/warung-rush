// Tests api/scores.js (the Vercel function) against a tiny fake Upstash REST server.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

// --- fake Upstash: just the commands the function uses
const zset = new Map(); // member -> score
const kv = new Map();
function exec([cmd, ...a]) {
  const desc = () => [...zset.entries()].sort((x, y) => y[1] - x[1] || (y[0] > x[0] ? 1 : -1)).map((e) => e[0]);
  switch (cmd) {
    case 'ZADD': zset.set(a[2], Number(a[1])); return 1;
    case 'ZREVRANK': { const i = desc().indexOf(a[1]); return i < 0 ? null : i; }
    case 'ZREMRANGEBYRANK': { const asc = desc().reverse(); const stop = asc.length + Number(a[2]); asc.slice(0, Math.max(0, stop + 1)).forEach((m) => zset.delete(m)); return 0; }
    case 'ZREVRANGE': return desc().slice(Number(a[1]), Number(a[2]) + 1);
    case 'ZCARD': return zset.size;
    case 'SET': if (a.includes('NX') && kv.has(a[0])) return null; kv.set(a[0], a[1]); return 'OK';
    default: return { error: 'unknown ' + cmd };
  }
}
const fake = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    assert.equal(req.headers.authorization, 'Bearer test-token');
    const out = JSON.parse(b).map((c) => { const r = exec(c); return r && r.error ? r : { result: r }; });
    res.end(JSON.stringify(out));
  });
});

let handler;
test.before(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.KV_REST_API_URL = `http://127.0.0.1:${fake.address().port}`;
  process.env.KV_REST_API_TOKEN = 'test-token';
  handler = require('../api/scores.js');
});
test.after(() => new Promise((r) => fake.close(r)));

function call(method, body, ip = '1.1.1.1') {
  return new Promise((resolve) => {
    const req = { method, headers: { 'x-real-ip': ip }, body };
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      end(s) { resolve({ status: this.statusCode, json: s ? JSON.parse(s) : null }); },
    };
    handler(req, res);
  });
}

test('POST then GET, ranked by customers served', async () => {
  let r = await call('POST', { name: 'Budi', served: 10, coins: 90, combo: 4, day: 2, level: 3, house: 1, face: '🧕🏽' });
  assert.equal(r.status, 201);
  assert.equal(r.json.rank, 1);
  r = await call('POST', { name: 'Sri', served: 25, coins: 10 }, '2.2.2.2');
  assert.equal(r.json.rank, 1);
  r = await call('POST', { name: 'Joko', served: 25, coins: 50 }, '3.3.3.3');
  assert.equal(r.json.rank, 1, 'more coins wins a tie');
  r = await call('GET');
  assert.deepEqual(r.json.scores.map((s) => s.name), ['Joko', 'Sri', 'Budi']);
  assert.equal(r.json.scores[2].face, '🧕🏽');
  assert.equal(r.json.scores[2].level, 3);
});

test('rate limit and validation', async () => {
  let r = await call('POST', { name: 'Budi', served: 11, coins: 1 }, '1.1.1.1');
  assert.equal(r.status, 429);
  r = await call('POST', { name: 'X', served: 999, coins: 1 }, '9.9.9.9');
  assert.equal(r.status, 400);
  r = await call('POST', { name: 'X', served: 5, coins: 1, face: '<img>' }, '8.8.8.8');
  assert.equal(r.status, 201);
  assert.equal(r.json.scores.find((s) => s.name === 'X').face, '');
  r = await call('DELETE');
  assert.equal(r.status, 405);
});
