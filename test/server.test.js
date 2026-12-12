// Run with: npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'warung-')), 'lb.json');
const { server, validate } = require('../server.js');

let base;
test.before(() => new Promise((r) => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
test.after(() => new Promise((r) => server.close(r)));

test('validate rejects bad entries', () => {
  assert.ok(validate({ name: '', served: 3, coins: 1 }).error);
  assert.ok(validate({ name: 'A', served: 0, coins: 1 }).error);
  assert.ok(validate({ name: 'A', served: 999, coins: 1 }).error);
  assert.ok(validate({ name: 'A', served: 2.5, coins: 1 }).error);
  assert.ok(validate({ name: 'A', served: 5, coins: 1, combo: 6 }).error);
  assert.equal(validate({ name: '  <b>Budi</b>\u0000  ', served: 5, coins: 9 }).entry.name, 'bBudi/b');
  assert.equal(validate({ name: 'x'.repeat(40), served: 5, coins: 9 }).entry.name.length, 16);
});

test('serves the game but not private files', async () => {
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/js/game.js')).status, 200);
  assert.equal((await fetch(base + '/server.js')).status, 404);
  assert.equal((await fetch(base + '/package.json')).status, 404);
  assert.equal((await fetch(base + '/js/../server.js')).status, 404);
  assert.equal((await fetch(base + '/data/leaderboard.json')).status, 404);
});

test('sign up, post a score and read it back over HTTP', async () => {
  const post = (url, body, token) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  let res = await post('/api/scores', { name: 'Budi', served: 12, coins: 100 });
  assert.equal(res.status, 401, 'anonymous scores are refused');
  res = await post('/api/account', { action: 'signup', name: 'Budi', password: 'rahasia1' });
  assert.equal(res.status, 201);
  const { token } = await res.json();
  res = await post('/api/scores', { served: 12, coins: 100, combo: 5, day: 1 }, token);
  assert.equal(res.status, 201);
  assert.equal((await res.json()).rank, 1);
  res = await post('/api/scores', { served: 20, coins: 100 }, token);
  assert.equal(res.status, 429, 'one round at a time');
  res = await fetch(base + '/api/scores');
  const data = await res.json();
  assert.equal(data.scores.length, 1);
  assert.equal(data.scores[0].name, 'Budi');
  assert.ok(fs.existsSync(process.env.DATA_FILE));
  assert.ok(!fs.readFileSync(process.env.DATA_FILE, 'utf8').includes('rahasia1'), 'passwords are hashed');
});

test('rejects invalid json and wrong methods', async () => {
  let res = await fetch(base + '/api/account', { method: 'POST', body: '{nope' });
  assert.equal(res.status, 400);
  res = await fetch(base + '/api/scores', { method: 'DELETE' });
  assert.equal(res.status, 405);
});
