// Vercel serverless function: the public leaderboard (one entry per account: its best day).
//   GET  /api/scores  -> { scores: [...top 50], total }
//   POST /api/scores  (Authorization: Bearer <token>) -> { rank, best, total, entry, scores }
// Storage: Upstash Redis when its env vars are set, otherwise Vercel Blob. See lib/stores.js.
'use strict';

const { handler } = require('../lib/vercel-http');

module.exports = handler('scores', 4096);
