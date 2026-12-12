// Accounts and the public leaderboard, independent of where the data lives.
//
// A "store" keeps three things (see lib/stores.js):
//   getUser(key) / putUser(key, rec)   one record per account (password hash + cloud save)
//   board()                            all leaderboard entries, best first
//   putScore(rec, prev)                store an entry, replacing that account's previous one
//
// Every account has exactly one leaderboard entry: its best day. Posting a worse
// day keeps the old entry.
'use strict';

const crypto = require('crypto');
const { validate, rankSort, KEEP, SHOW, POST_COOLDOWN_MS, cleanFace } = require('./scores-core');

const TOKEN_DAYS = 365;
// Admin accounts (by account name, any letter case). Override on the server with
// ADMIN_ACCOUNTS="name1,name2". Admins can remove leaderboard entries and ban players.
const DEFAULT_ADMINS = 'ghanim';
// Moderation data lives in a pseudo-account under a key no account name can have
// (names must start with a letter or number).
const MOD_KEY = '#moderation';
const SAVE_MAX_BYTES = 96 * 1024;
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,14}[\p{L}\p{N}._-]$/u;

// ------------------------------------------------------------------ helpers
const b64u = (buf) => Buffer.from(buf).toString('base64url');

/** Case-insensitive account key: "Budi", "budi" and "BUDI" are the same account. */
function accountKey(name) {
  return String(name).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function cleanAccountName(s) {
  if (typeof s !== 'string') return '';
  return s.normalize('NFC').replace(/\s+/g, ' ').trim();
}

function checkName(raw) {
  const name = cleanAccountName(raw);
  if (name.length < 3 || name.length > 16) return { error: 'Name must be 3–16 characters' };
  if (!NAME_RE.test(name)) return { error: 'Use letters, numbers, spaces, . _ or -' };
  return { name };
}

function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 6) return 'Password must be at least 6 characters';
  if (pw.length > 128) return 'Password is too long';
  return null;
}

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt);
  return { salt: b64u(salt), hash: b64u(hash) };
}

async function verifyPassword(password, rec) {
  const hash = await scrypt(password, Buffer.from(rec.salt, 'base64url'));
  const want = Buffer.from(rec.hash, 'base64url');
  return want.length === hash.length && crypto.timingSafeEqual(want, hash);
}

/** Small in-memory limiter (per server instance): at most `max` hits per `ms`. */
function limiter() {
  const hits = new Map();
  return (key, max, ms) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.every((t) => now - t > ms)) hits.delete(k);
    const list = (hits.get(key) || []).filter((t) => now - t < ms);
    if (list.length >= max) { hits.set(key, list); return false; }
    list.push(now);
    hits.set(key, list);
    return true;
  };
}

// ------------------------------------------------------------------ api
function createApi(store, { secret, postCooldownMs = POST_COOLDOWN_MS, admins } = {}) {
  if (!secret) throw new Error('createApi needs a secret');
  const adminList = String(admins != null ? admins : (process.env.ADMIN_ACCOUNTS || DEFAULT_ADMINS));
  const adminKeys = new Set(adminList.split(',').map((n) => accountKey(n)).filter(Boolean));
  const isAdmin = (key) => adminKeys.has(key);
  async function moderation() {
    const m = await store.getUser(MOD_KEY);
    return { bans: Array.isArray(m && m.bans) ? m.bans : [] };
  }
  const allow = limiter();
  const sign = (data) => b64u(crypto.createHmac('sha256', secret).update(data).digest());
  const uidOf = (key) => sign('uid:' + key).slice(0, 12);

  function makeToken(user) {
    const payload = b64u(JSON.stringify({ k: user.key, n: user.name, t: Date.now() }));
    return `v1.${payload}.${sign('token:' + payload)}`;
  }

  function readToken(headers) {
    const h = String((headers && (headers.authorization || headers.Authorization)) || '');
    const m = /^Bearer (v1\.[\w-]+\.[\w-]+)$/.exec(h.trim());
    if (!m) return null;
    const [, payload, sig] = m[1].split('.');
    const want = Buffer.from(sign('token:' + payload));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.k || Date.now() - data.t > TOKEN_DAYS * 864e5) return null;
      return data;
    } catch (_) {
      return null;
    }
  }

  const out = (status, body, cache) => ({ status, body, cache });
  const brief = (save) => (save && save.profile ? { at: save.at, level: save.profile.level || 1, day: save.profile.day || 1, coins: save.profile.coins || 0 } : null);

  async function top() {
    const list = await store.board();
    return { scores: list.slice(0, SHOW).map(publicEntry), total: list.length };
  }

  const publicEntry = (r) => ({ id: r.id, uid: r.uid, name: r.name, served: r.served, coins: r.coins, combo: r.combo, day: r.day, level: r.level, house: r.house, face: r.face, date: r.date });

  // ---------------------------------------------------------------- /api/scores
  async function scores(method, body, headers) {
    if (method === 'GET') return out(200, await top(), 'public, max-age=0, s-maxage=10, stale-while-revalidate=30');
    if (method !== 'POST') return out(405, { error: 'Method not allowed' });

    const who = readToken(headers);
    if (!who) return out(401, { error: 'Log in to post on the public leaderboard' });
    const { entry, error } = validate({ ...(body || {}), name: who.n });
    if (error) return out(400, { error });
    if (postCooldownMs > 0 && !allow('post:' + who.k, 1, postCooldownMs)) return out(429, { error: 'Slow down — one round at a time!' });

    const uid = uidOf(who.k);
    if ((await moderation()).bans.some((b) => b.uid === uid)) return out(403, { error: "This account can't post on the public leaderboard" });
    const list = await store.board();
    const prev = list.find((r) => r.uid === uid);
    const rec = { id: crypto.randomBytes(6).toString('hex'), uid, ...entry, date: Date.now() };
    let best = false;
    let mine = prev;
    if (!prev || rankSort(rec, prev) < 0) {
      await store.putScore(rec, prev || null);
      best = true;
      mine = rec;
    } else if (prev.name !== rec.name || prev.face !== rec.face) {
      // Same score, but keep the name and face up to date.
      mine = { ...prev, name: rec.name, face: rec.face };
      await store.putScore(mine, prev);
    }
    const now = (await store.board()).filter((r) => r.uid !== uid);
    now.push(mine);
    now.sort(rankSort);
    const i = now.findIndex((r) => r.uid === uid);
    return out(201, {
      id: mine.id,
      best,
      rank: i >= 0 && i < KEEP ? i + 1 : null,
      total: Math.min(now.length, KEEP),
      entry: publicEntry(mine),
      scores: now.slice(0, SHOW).map(publicEntry),
    });
  }

  // ---------------------------------------------------------------- /api/account
  async function account(method, body, headers, ip) {
    if (method === 'GET') {
      const who = readToken(headers);
      if (!who) return out(401, { error: 'Not logged in' });
      const user = await store.getUser(who.k);
      if (!user) return out(401, { error: 'Account not found' });
      return out(200, { name: user.name, uid: uidOf(user.key), admin: isAdmin(user.key), gifts: user.gifts || [], save: user.save || null });
    }
    if (method !== 'POST') return out(405, { error: 'Method not allowed' });
    const action = body && body.action;

    if (action === 'signup') {
      if (!allow('signup:' + ip, 6, 3600e3)) return out(429, { error: 'Too many new accounts — try again later' });
      const { name, error } = checkName(body.name);
      if (error) return out(400, { error });
      const pwErr = checkPassword(body.password);
      if (pwErr) return out(400, { error: pwErr });
      const key = accountKey(name);
      if (await store.getUser(key)) return out(409, { error: 'That name is taken — pick another one' });
      const save = saveFrom(body.profile);
      const user = { key, name, ...(await hashPassword(body.password)), created: Date.now(), save };
      await store.putUser(key, user);
      return out(201, { token: makeToken(user), name, uid: uidOf(key), admin: isAdmin(key), save: null });
    }

    if (action === 'login') {
      const { name, error } = checkName(body.name);
      if (error || typeof body.password !== 'string') return out(400, { error: 'Wrong name or password' });
      const key = accountKey(name);
      if (!allow('login:' + ip, 20, 600e3) || !allow('login-acct:' + key, 10, 600e3)) {
        return out(429, { error: 'Too many tries — wait a few minutes' });
      }
      const user = await store.getUser(key);
      // Hash anyway so a missing account takes as long as a wrong password.
      const ok = user ? await verifyPassword(body.password, user) : (await scrypt(body.password, 'x'), false);
      if (!ok) return out(401, { error: 'Wrong name or password' });
      return out(200, { token: makeToken(user), name: user.name, uid: uidOf(key), admin: isAdmin(key), save: user.save || null, saveInfo: brief(user.save) });
    }

    const who = readToken(headers);
    if (!who) return out(401, { error: 'Not logged in' });

    if (action === 'save') {
      if (!allow('save:' + who.k, 1, 4000)) return out(429, { error: 'Saving too often' });
      const save = saveFrom(body.profile);
      if (!save) return out(400, { error: 'Invalid save' });
      const user = await store.getUser(who.k);
      if (!user) return out(401, { error: 'Account not found' });
      user.save = save;
      await store.putUser(who.k, user);
      return out(200, { ok: true, at: save.at });
    }

    if (action === 'password') {
      const pwErr = checkPassword(body.newPassword);
      if (pwErr) return out(400, { error: pwErr });
      const user = await store.getUser(who.k);
      if (!user || typeof body.password !== 'string' || !(await verifyPassword(body.password, user))) return out(401, { error: 'Wrong password' });
      Object.assign(user, await hashPassword(body.newPassword));
      await store.putUser(who.k, user);
      return out(200, { ok: true });
    }

    if (action === 'claim-gifts') {
      const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 50) : [];
      const user = await store.getUser(who.k);
      if (!user) return out(401, { error: 'Account not found' });
      const before = (user.gifts || []).length;
      user.gifts = (user.gifts || []).filter((g) => !ids.includes(g.id));
      if (user.gifts.length !== before) await store.putUser(who.k, user);
      return out(200, { ok: true, gifts: user.gifts });
    }

    if (typeof action === 'string' && action.startsWith('admin-')) return adminAction(action, body, who);

    return out(400, { error: 'Unknown action' });
  }

  // ---------------------------------------------------------------- admin (moderation)
  //   admin-board                       -> { scores: every stored entry, bans }
  //   admin-remove { uid }              -> take that account's entry off the board
  //   admin-ban    { uid } or { name }  -> remove the entry and block future posts
  //   admin-unban  { uid }
  //   admin-stats                       -> analytics from every account's save
  //   admin-gift   { name, coins, xp, note } -> a gift the player receives next time they play
  //   admin-setscore { name, served, coins }  -> set that player's leaderboard entry
  async function adminAction(action, body, who) {
    if (!isAdmin(who.k)) return out(403, { error: 'Admins only' });
    const me = await store.getUser(who.k);
    if (!me) return out(401, { error: 'Account not found' });
    const mod = await moderation();
    const board = await store.board();
    const reply = async () => out(200, { scores: (await store.board()).map(publicEntry), bans: (await moderation()).bans });

    if (action === 'admin-board') return out(200, { scores: board.map(publicEntry), bans: mod.bans });
    if (action === 'admin-stats') return out(200, { stats: analytics(await store.listUsers(), board, mod) });

    if (action === 'admin-gift' || action === 'admin-setscore') {
      const c = checkName(body.name);
      if (c.error) return out(400, { error: 'No player with that name' });
      const key = accountKey(c.name);
      const user = await store.getUser(key);
      if (!user) return out(404, { error: 'No player with that name' });
      const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

      if (action === 'admin-gift') {
        const gift = { id: crypto.randomBytes(6).toString('hex'), coins: int(body.coins, 1_000_000), xp: int(body.xp, 100_000), note: String(body.note || '').replace(/[<>]/g, '').slice(0, 80), from: me.name, at: Date.now() };
        if (!gift.coins && !gift.xp) return out(400, { error: 'Add some coins or XP' });
        user.gifts = [...(user.gifts || []), gift].slice(-20);
        await store.putUser(key, user);
        return out(200, { ok: true, to: user.name, gift });
      }

      const served = int(body.served, 999);
      if (served < 1) return out(400, { error: 'Customers must be at least 1' });
      const uid = uidOf(key);
      const prev = board.find((r) => r.uid === uid) || null;
      const p = (user.save && user.save.profile) || {};
      const rec = {
        id: crypto.randomBytes(6).toString('hex'), uid, name: user.name,
        served, coins: int(body.coins, 9_999_999), combo: Math.min(served, int(prev ? prev.combo : served, 999)),
        day: int(prev ? prev.day : p.day || 1, 99999) || 1, level: int(prev ? prev.level : p.level || 1, 99) || 1,
        house: int(prev ? prev.house : p.house || 0, 20), face: (prev && prev.face) || cleanFace(p.character && p.character.face) || '🧑🏽',
        date: Date.now(),
      };
      await store.putScore(rec, prev);
      return reply();
    }

    let uid = typeof body.uid === 'string' ? body.uid : '';
    let name = '';
    if (!uid && typeof body.name === 'string') {
      const c = checkName(body.name);
      if (c.error) return out(400, { error: 'No player with that name' });
      const key = accountKey(c.name);
      const user = await store.getUser(key);
      if (!user) return out(404, { error: 'No player with that name' });
      if (isAdmin(key)) return out(400, { error: "Admins can't be banned" });
      uid = uidOf(key);
      name = user.name;
    }
    if (!/^[\w-]{6,24}$/.test(uid)) return out(400, { error: 'Pick a player' });
    const entry = board.find((r) => r.uid === uid);
    if (uid === uidOf(who.k) && action === 'admin-ban') return out(400, { error: "You can't ban yourself" });

    if (action === 'admin-remove') {
      if (entry) await store.removeScore(uid);
      return reply();
    }
    if (action === 'admin-ban') {
      if (!mod.bans.some((b) => b.uid === uid)) {
        mod.bans.push({ uid, name: name || (entry && entry.name) || '?', at: Date.now(), by: me.name });
        await store.putUser(MOD_KEY, { key: MOD_KEY, bans: mod.bans.slice(-500) });
      }
      if (entry) await store.removeScore(uid);
      return reply();
    }
    if (action === 'admin-unban') {
      await store.putUser(MOD_KEY, { key: MOD_KEY, bans: mod.bans.filter((b) => b.uid !== uid) });
      return reply();
    }
    return out(400, { error: 'Unknown action' });
  }

  function analytics(users, board, mod) {
    const now = Date.now();
    const DAY = 864e5;
    const n = (v) => (Number.isFinite(v) ? v : 0);
    const levels = [0, 0, 0, 0, 0, 0]; // 1-5, 6-10, ... 26-30
    const signups = Array(14).fill(0); // oldest first, last = today
    const langs = {};
    let days = 0, served = 0, coins = 0, levelSum = 0, new7 = 0, active1 = 0, active7 = 0, best = 0;
    const players = [];
    for (const u of users) {
      const p = (u.save && u.save.profile) || {};
      const st = p.stats || {};
      const lvl = Math.max(1, n(p.level) || 1);
      const last = Math.max(n(u.save && u.save.at), n(u.created));
      days += n(st.rounds); served += n(st.totalServed); coins += n(st.totalCoins); levelSum += lvl;
      best = Math.max(best, n(st.bestServed));
      levels[Math.min(5, Math.floor((Math.min(lvl, 30) - 1) / 5))]++;
      if (now - n(u.created) < 7 * DAY) new7++;
      if (now - last < DAY) active1++;
      if (now - last < 7 * DAY) active7++;
      const ago = Math.floor((now - n(u.created)) / DAY);
      if (ago >= 0 && ago < 14) signups[13 - ago]++;
      const lang = (p.settings && p.settings.lang) || 'en';
      langs[lang] = (langs[lang] || 0) + 1;
      players.push({ name: u.name, face: cleanFace(p.character && p.character.face) || '🧑🏽', level: lvl, days: n(st.rounds), coins: n(p.coins), last, created: n(u.created) });
    }
    players.sort((a, b) => b.last - a.last);
    return {
      players: users.length, new7, active1, active7, days, served, coins, best,
      avgLevel: users.length ? Math.round((levelSum / users.length) * 10) / 10 : 0,
      onBoard: board.length, banned: mod.bans.length, levels, signups, langs,
      recent: players.slice(0, 15),
      topLevel: players.slice().sort((a, b) => b.level - a.level || b.days - a.days).slice(0, 5),
      at: now,
    };
  }

  function saveFrom(profile) {
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
    const json = JSON.stringify(profile);
    if (json.length > SAVE_MAX_BYTES) return null;
    const clean = JSON.parse(json);
    delete clean.account; // never store the login token inside the save
    return { at: Date.now(), profile: clean };
  }

  return { scores, account, top, _token: { makeToken, readToken }, uidOf, isAdmin };
}

module.exports = { createApi, accountKey, checkName, checkPassword, hashPassword, verifyPassword, SAVE_MAX_BYTES };
