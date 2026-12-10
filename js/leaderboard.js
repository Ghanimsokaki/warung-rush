// Leaderboards.
//  - Local: every round you play is saved in IndexedDB (store "scores").
//  - Public: shared board served by server.js (GET/POST /api/scores). The last
//    successful copy is cached in IndexedDB so it still shows when offline, and
//    rounds that could not be uploaded are queued and retried later.
(function () {
  const url = WR.CONFIG.leaderboardUrl;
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

  async function request(method, body) {
    const res = await withTimeout(
      fetch(url, {
        method,
        cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      }),
      TIMEOUT_MS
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

    /** Submit a round. Returns { ok, rank?, id?, queued?, error? } */
    async submitPublic(entry) {
      if (!publicAvailable()) return { ok: false, error: 'unavailable' };
      try {
        const data = await request('POST', entry);
        if (data.scores) await cachePublic(data.scores);
        return { ok: true, rank: data.rank, id: data.id, total: data.total };
      } catch (err) {
        // Validation errors (4xx) won't succeed later either, so only queue network/server failures.
        if (!err.status || err.status >= 500 || err.status === 429) {
          await this.queue(entry);
          return { ok: false, queued: true, error: err.message };
        }
        return { ok: false, error: err.message };
      }
    },

    async queue(entry) {
      const rec = (await WR.db.get('cache', 'pending')) || { key: 'pending', value: [] };
      rec.value.push(entry);
      rec.value = rec.value.slice(-20);
      await WR.db.put('cache', rec);
    },

    async flushPending() {
      const rec = await WR.db.get('cache', 'pending');
      if (!rec || !rec.value.length) return [];
      const left = [];
      const uploaded = [];
      for (const entry of rec.value) {
        try {
          const data = await request('POST', entry);
          uploaded.push(data.id);
        } catch (err) {
          if (!err.status || err.status >= 500 || err.status === 429) left.push(entry);
        }
      }
      await WR.db.put('cache', { key: 'pending', value: left });
      if (uploaded.length && WR.onPublicIds) WR.onPublicIds(uploaded);
      return uploaded;
    },
  };
})();
