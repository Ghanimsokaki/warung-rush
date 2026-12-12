// Leaderboards.
//  - Local: every round you play is saved in IndexedDB (store "scores").
//  - Public: shared board served by server.js or Vercel (GET/POST /api/scores).
//    One entry per account (its best day); posting needs a login token.
//    The last copy is cached in IndexedDB so it still shows when offline, and
//    rounds that could not be uploaded are queued and retried later.
//  - Accounts: /api/account (sign up, log in, cloud save).
(function () {
  const url = WR.CONFIG.leaderboardUrl;
  const accountUrl = WR.CONFIG.accountUrl || url.replace(/scores\/?$/, 'account');
  const TIMEOUT_MS = 6000;

  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  }

  function publicAvailable() {
    if (!url) return false;
    // A relative URL needs a real server behind it, not file://
    if (location.protocol === 'file:' && !/^https?:/i.test(url)) return false;
    return true;
  }

  async function request(method, body, token, to) {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await withTimeout(
      fetch(to || url, {
        method,
        cache: 'no-store',
        headers,
        body: body ? JSON.stringify(body) : undefined,
      }),
      TIMEOUT_MS * (to ? 2 : 1)
    );
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { msg = (await res.json()).error || msg; } catch (_) {}
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  async function cachePublic(scores) {
    await WR.db.put('cache', { key: 'public', value: scores, at: Date.now() });
  }

  const rankSort = (a, b) => b.served - a.served || b.coins - a.coins || a.date - b.date;

  WR.leaderboard = {
    publicAvailable,
    rankSort,

    async local(limit = 50) {
      const all = await WR.db.getAll('scores');
      return all.filter((s) => s.served > 0).sort(rankSort).slice(0, limit);
    },

    async addLocal(entry) {
      const id = await WR.db.put('scores', entry);
      const all = (await WR.db.getAll('scores')).sort(rankSort);
      return { id, rank: all.findIndex((s) => s.id === id) + 1, total: all.length };
    },

    /** Returns { scores, live: bool, at: timestamp|null, error?: string } */
    async fetchPublic() {
      if (!publicAvailable()) return { scores: [], live: false, at: null, error: 'unavailable' };
      try {
        await this.flushPending();
        const data = await request('GET');
        await cachePublic(data.scores || []);
        return { scores: data.scores || [], live: true, at: Date.now() };
      } catch (err) {
        const cached = await WR.db.get('cache', 'public');
        return { scores: cached ? cached.value : [], live: false, at: cached ? cached.at : null, error: err.message };
      }
    },

    /** Submit a round for this account. Returns { ok, rank?, best?, entry?, queued?, error? } */
    async submitPublic(entry, token) {
      if (!publicAvailable()) return { ok: false, error: 'unavailable' };
      if (!token) return { ok: false, error: 'login' };
      if (!entry || !(entry.served > 0)) return { ok: false, skipped: true, error: 'empty' }; // 0 customers: nothing to post
      try {
        const data = await request('POST', entry, token);
        if (data.scores) await cachePublic(data.scores);
        return { ok: true, rank: data.rank, id: data.id, best: data.best, entry: data.entry, total: data.total };
      } catch (err) {
        // Validation errors (4xx) won't succeed later either, so only queue network/server failures.
        if (!err.status || err.status >= 500 || err.status === 429) {
          await this.queue(entry, token);
          return { ok: false, queued: true, error: err.message };
        }
        return { ok: false, error: err.message, status: err.status };
      }
    },

    async queue(entry, token) {
      const rec = (await WR.db.get('cache', 'pending')) || { key: 'pending', value: [] };
      // Only the best waiting day matters: the board keeps one entry per account.
      rec.value = rec.value.filter((x) => x.token && x.token !== token);
      rec.value.push({ entry, token });
      rec.value = rec.value.slice(-5);
      await WR.db.put('cache', rec);
    },

    async flushPending() {
      const rec = await WR.db.get('cache', 'pending');
      if (!rec || !rec.value.length) return [];
      const left = [];
      const uploaded = [];
      for (const item of rec.value) {
        if (!item || !item.token) continue; // old anonymous rounds can't be posted any more
        if (!item.entry || !(item.entry.served > 0)) continue; // empty days are never posted
        try {
          const data = await request('POST', item.entry, item.token);
          uploaded.push(data.id);
        } catch (err) {
          if (!err.status || err.status >= 500 || err.status === 429) left.push(item);
        }
      }
      await WR.db.put('cache', { key: 'pending', value: left });
      if (uploaded.length && WR.onPublicIds) WR.onPublicIds(uploaded);
      return uploaded;
    },
  };

  // ---------------------------------------------------------------- accounts
  const account = (body, token) => request('POST', body, token, accountUrl);
  WR.account = {
    available: publicAvailable,
    signup: (name, password, profile) => account({ action: 'signup', name, password, profile }),
    login: (name, password) => account({ action: 'login', name, password }),
    save: (token, profile) => account({ action: 'save', profile }, token),
    changePassword: (token, password, newPassword) => account({ action: 'password', password, newPassword }, token),
    me: (token) => request('GET', null, token, accountUrl),
    claimGifts: (token, ids) => account({ action: 'claim-gifts', ids }, token),
    /** Admin accounts only: action is board | stats | remove | ban | unban | gift | setscore. */
    admin: (token, action, data) => account({ ...(data || {}), action: 'admin-' + action }, token),
  };
})();
