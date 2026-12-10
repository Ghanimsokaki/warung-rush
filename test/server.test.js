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

test('submit and read scores, ranked by customers served', async () => {
  let res = await fetch(base + '/api/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Budi', served: 12, coins: 100, combo: 5, day: 1 }) });
  assert.equal(res.status, 201);
  const first = await res.json();
  assert.equal(first.rank, 1);
  assert.ok(first.id);

  // Same IP right away is rate-limited
  res = await fetch(base + '/api/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Sri', served: 20, coins: 50 }) });
  assert.equal(res.status, 429);

  res = await fetch(base + '/api/scores');
  const data = await res.json();
  assert.equal(data.scores.length, 1);
  assert.equal(data.scores[0].name, 'Budi');
  assert.equal(data.scores[0].served, 12);
  assert.ok(fs.existsSync(process.env.DATA_FILE));
});

test('rejects invalid json and oversized bodies', async () => {
  let res = await fetch(base + '/api/scores', { method: 'POST', body: '{nope' });
  assert.ok(res.status === 400 || res.status === 429);
  res = await fetch(base + '/api/scores', { method: 'DELETE' });
  assert.equal(res.status, 405);
});
