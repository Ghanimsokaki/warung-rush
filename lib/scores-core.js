// Shared leaderboard rules, used by server.js (self-hosted) and api/scores.js (Vercel).
'use strict';

const MAX_SERVED = 150; // more than anyone can plausibly serve in one 90-second day
const KEEP = 200; // entries stored
const SHOW = 50; // entries returned
const POST_COOLDOWN_MS = 10_000; // per IP

function cleanName(s) {
  if (typeof s !== 'string') return '';
  return s
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
}

// The character face must be a short emoji sequence (no letters, no markup).
const FACE_RE = /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Emoji_Component}|‍|️){1,12}$/u;

function int(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max ? v : null;
}

function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid body' };
  const name = cleanName(body.name);
  if (!name) return { error: 'Name is required' };
  const served = int(body.served, 1, MAX_SERVED);
  if (served == null) return { error: 'Invalid customers served' };
  const coins = int(body.coins, 0, 100_000);
  if (coins == null) return { error: 'Invalid coins' };
  const combo = int(body.combo == null ? 0 : body.combo, 0, served);
  if (combo == null) return { error: 'Invalid combo' };
  const day = int(body.day == null ? 1 : body.day, 1, 1_000_000);
  if (day == null) return { error: 'Invalid day' };
  const level = int(body.level == null ? 1 : body.level, 1, 30);
  if (level == null) return { error: 'Invalid level' };
  const house = int(body.house == null ? 0 : body.house, 0, 6);
  if (house == null) return { error: 'Invalid house' };
  const face = typeof body.face === 'string' && FACE_RE.test(body.face) ? body.face : '';
  return { entry: { name, served, coins, combo, day, level, house, face } };
}

const rankSort = (a, b) => b.served - a.served || b.coins - a.coins || a.date - b.date;

const cleanFace = (f) => (typeof f === 'string' && FACE_RE.test(f) ? f : '');

module.exports = { validate, cleanName, cleanFace, rankSort, MAX_SERVED, KEEP, SHOW, POST_COOLDOWN_MS };
