// Long-term goals: the sticker album, trophies and Juragan stars after the last level.
// Pure functions over the profile, so they're easy to test.
(function () {
  const round10 = (n) => Math.max(10, Math.round(n / 10) * 10);

  // ---------------------------------------------------------------- album
  // Every sticker is "page:id". You get one the first time it happens in a day.
  WR.ALBUM_PAGES = [
    { id: 'food',  icon: '🍳', name: 'Kitchen',       how: 'Cook it',             items: () => WR.PRODUCTS.map((p) => ({ id: p.id, icon: p.emoji, name: p.name, level: p.level })) },
    { id: 'shelf', icon: '🗄️', name: 'Shelf goods',   how: 'Sell it',             items: () => WR.SHELF.map((p) => ({ id: p.id, icon: p.emoji, name: p.name, level: p.level })) },
    { id: 'merge', icon: '🍽️', name: 'Merged dishes', how: 'Make it',             items: () => WR.MERGES.map((m) => ({ id: m.id, icon: m.emoji, name: m.name, level: m.level })) },
    { id: 'cust',  icon: '🎭', name: 'Customers',     how: 'Serve them',          items: () => [
      { id: 'vip', icon: '👑', name: 'VIP', level: 1 },
      ...WR.SPECIALS.map((c) => ({ id: c.id, icon: c.face, name: c.name, level: c.level })),
      { id: 'borong', icon: WR.BORONG.face, name: WR.BORONG.name, level: WR.BORONG.level },
    ] },
    { id: 'event', icon: '🎲', name: 'Events',        how: 'It happens by itself', items: () => WR.EVENTS.map((e) => ({ id: e.id, icon: e.icon, name: e.name.replace('!', ''), level: e.level })) },
  ];

  let keyCache = null;
  const allKeys = () => {
    if (!keyCache) keyCache = new Set(WR.ALBUM_PAGES.flatMap((pg) => pg.items().map((it) => `${pg.id}:${it.id}`)));
    return keyCache;
  };

  // ---------------------------------------------------------------- trophies
  // Each trophy has 4 tiers. You claim the reward of every tier you reach.
  WR.TROPHY_TIERS = [
    { icon: '🥉', name: 'Bronze',  coins: 100,  xp: 5 },
    { icon: '🥈', name: 'Silver',  coins: 400,  xp: 15 },
    { icon: '🥇', name: 'Gold',    coins: 1500, xp: 40 },
    { icon: '💎', name: 'Diamond', coins: 5000, xp: 100 },
  ];
  const pl = (g) => (String(g) === '1' ? '' : 's');
  const life = (p) => (p.stats && p.stats.life) || {};
  WR.TROPHIES = [
    { id: 'served',  icon: '👥', name: 'Busy Warung',        goals: [50, 250, 1000, 5000],       val: (p) => p.stats.totalServed || 0, text: (g) => `Serve ${g} customers` },
    { id: 'days',    icon: '📅', name: 'Hard Worker',        goals: [3, 15, 50, 150],            val: (p) => p.stats.rounds || 0,      text: (g) => `Play ${g} day${pl(g)}` },
    { id: 'combo',   icon: '🔥', name: 'Combo King',         goals: [10, 20, 35, 50],            val: (p) => p.stats.bestCombo || 0,   text: (g) => `Reach a ${g}x combo` },
    { id: 'wins',    icon: '🏁', name: 'Fastest Warung',     goals: [1, 10, 50, 200],            val: (p) => p.stats.wins || 0,        text: (g) => `Win ${g} race${pl(g)}` },
    { id: 'stars',   icon: '⭐', name: 'Star Collector',     goals: [10, 50, 200, 600],          val: (p) => p.stats.stars || 0,       text: (g) => `Earn ${g} stars` },
    { id: 'coins',   icon: '🪙', name: 'Rich Juragan',       goals: [1000, 10000, 100000, 1000000], val: (p) => p.stats.totalCoins || 0, text: (g) => `Earn ${g} coins` },
    { id: 'perfect', icon: '😍', name: 'Happy Customers',    goals: [25, 150, 600, 2000],        val: (p) => life(p).perfect || 0,     text: (g) => `Get ${g} "Perfect!" serves` },
    { id: 'special', icon: '🎭', name: 'Everyone\'s Friend', goals: [5, 30, 100, 300],           val: (p) => life(p).special || 0,     text: (g) => `Serve ${g} special customers` },
    { id: 'vip',     icon: '👑', name: 'VIP Service',        goals: [5, 30, 100, 300],           val: (p) => life(p).vip || 0,         text: (g) => `Serve ${g} VIP customers` },
    { id: 'merged',  icon: '🍽️', name: 'Food Inventor',      goals: [10, 60, 250, 800],          val: (p) => life(p).merged || 0,      text: (g) => `Make ${g} merged dishes` },
    { id: 'clean',   icon: '🧹', name: 'Sparkling Clean',    goals: [20, 100, 400, 1200],        val: (p) => life(p).cleaned || 0,     text: (g) => `Clean ${g} messes` },
    { id: 'album',   icon: '📖', name: 'Sticker Collector',  goals: [10, 20, 30, 36],            val: (p) => WR.Collect.albumCount(p), text: (g) => `Collect ${g} stickers` },
  ];
  // The album trophy's top tier is "all of them", even if more stickers are added later.
  WR.TROPHIES.find((t) => t.id === 'album').goals[3] = allKeys().size;

  // Stats that add up over every day (for trophies).
  const LIFE_KEYS = ['perfect', 'special', 'vip', 'merged', 'cleaned', 'cooked', 'shelfSold'];

  // ---------------------------------------------------------------- Juragan stars
  // After the last level, every STAR_XP more XP earns a Juragan star and a chest of coins.
  WR.STAR_XP = 120;

  WR.Collect = {
    // ---- album
    isKey: (key) => allKeys().has(key),
    total: () => allKeys().size,
    albumCount: (p) => (p.album || []).filter((k) => allKeys().has(k)).length,
    has: (p, key) => (p.album || []).includes(key),
    stickerCoins: (level) => round10(20 + 4 * (level || 1)),
    pageCoins: (level) => round10(150 + 30 * (level || 1)),
    ALBUM_DONE: { coins: 3000, xp: 60 },
    /** Pages with their stickers and whether each one is collected. */
    pages(p) {
      const got = new Set(p.album || []);
      return WR.ALBUM_PAGES.map((pg) => {
        const items = pg.items().map((it) => ({ ...it, key: `${pg.id}:${it.id}`, got: got.has(`${pg.id}:${it.id}`) }));
        return { ...pg, items, count: items.filter((i) => i.got).length, done: items.every((i) => i.got) };
      });
    },
    /**
     * Add new stickers and pay for them. Returns what happened, for the results screen:
     * { stickers: [{key, icon, name}], coins, xp, pages: [page names finished], album: true if all done }.
     */
    addStickers(p, keys) {
      p.album = p.album || [];
      const before = WR.Collect.pages(p);
      const fresh = [...new Set(keys || [])].filter((k) => allKeys().has(k) && !p.album.includes(k));
      const out = { stickers: [], coins: 0, base: 0, xp: 0, pages: [], album: false };
      if (!fresh.length) return out;
      p.album.push(...fresh);
      const L = p.level || 1;
      const after = WR.Collect.pages(p);
      for (const k of fresh) {
        const [pg, id] = k.split(':');
        const it = after.find((x) => x.id === pg).items.find((x) => x.id === id);
        out.stickers.push({ key: k, icon: it.icon, name: it.name });
        out.base += WR.Collect.stickerCoins(L);
      }
      out.coins += out.base;
      after.forEach((pg, i) => {
        if (pg.done && !before[i].done) {
          out.pages.push(pg);
          out.coins += WR.Collect.pageCoins(L);
          out.xp += 10;
        }
      });
      if (after.every((pg) => pg.done) && !before.every((pg) => pg.done)) {
        out.album = true;
        out.coins += WR.Collect.ALBUM_DONE.coins;
        out.xp += WR.Collect.ALBUM_DONE.xp;
      }
      p.coins += out.coins;
      p.xp += out.xp;
      return out;
    },

    // ---- trophies
    /** Add one day's stats to the lifetime totals. */
    addLife(p, day) {
      p.stats.life = p.stats.life || {};
      for (const k of LIFE_KEYS) p.stats.life[k] = (p.stats.life[k] || 0) + (Number(day && day[k]) || 0);
    },
    trophy(p, t) {
      const val = t.val(p);
      const claimed = Math.min(4, ((p.trophies || {})[t.id]) || 0);
      const reached = t.goals.filter((g) => val >= g).length;
      const next = Math.min(claimed, 3); // the tier being worked on / ready to claim
      return { ...t, val, claimed, reached, ready: reached > claimed, goal: t.goals[next], tier: next, done: claimed >= 4 };
    },
    trophies(p) {
      return WR.TROPHIES.map((t) => WR.Collect.trophy(p, t));
    },
    readyCount(p) {
      return WR.Collect.trophies(p).filter((t) => t.ready).length;
    },
    tiersClaimed(p) {
      return WR.Collect.trophies(p).reduce((s, t) => s + t.claimed, 0);
    },
    /** Claim the next tier of a trophy. Returns the reward, or null if it isn't ready. */
    claim(p, id) {
      const t = WR.TROPHIES.find((x) => x.id === id);
      if (!t) return null;
      const st = WR.Collect.trophy(p, t);
      if (!st.ready) return null;
      const tier = WR.TROPHY_TIERS[st.claimed];
      p.trophies = p.trophies || {};
      p.trophies[id] = st.claimed + 1;
      p.coins += tier.coins;
      p.xp += tier.xp;
      return { ...tier, trophy: t, tierIndex: st.claimed };
    },

    // ---- Juragan stars
    juraganStars: (xp) => Math.max(0, Math.floor((xp - WR.levelXp(WR.MAX_LEVEL)) / WR.STAR_XP)),
    starChest: (n) => Math.min(3000, 1000 + 100 * (n - 1)),
    /** XP inside the current star, for the progress bar. */
    starProgress(xp) {
      const over = Math.max(0, xp - WR.levelXp(WR.MAX_LEVEL));
      return { have: over % WR.STAR_XP, need: WR.STAR_XP, stars: Math.floor(over / WR.STAR_XP) };
    },
    /** Pay the chest for every new Juragan star. Returns [{ n, coins }]. */
    payStars(p) {
      const now = WR.Collect.juraganStars(p.xp || 0);
      const paid = p.juragan || 0;
      const out = [];
      // At most 3 chests at once (players who were far past the last level before stars existed).
      for (let n = Math.max(paid + 1, now - 2); n <= now; n++) {
        const coins = WR.Collect.starChest(n);
        p.coins += coins;
        out.push({ n, coins });
      }
      if (now > paid) p.juragan = now;
      return out;
    },
  };
})();
