// Things that bring you back: day stars, missions, the lucky box and the daily streak gift.
// Pure functions over the profile, so they're easy to test.
(function () {
  const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);
  const round10 = (n) => Math.max(10, Math.round(n / 10) * 10);

  // ---------------------------------------------------------------- stars
  /** Customers needed for 1, 2 and 3 stars at a level. */
  WR.starTargets = (level) => {
    const e = Math.round(16 + 1.5 * (Math.max(1, level) - 1));
    return [Math.round(e * 0.5), Math.round(e * 0.8), e];
  };
  WR.starsFor = (served, level) => WR.starTargets(level).filter((t) => served >= t).length;

  // ---------------------------------------------------------------- missions
  // type 'sum' adds up over several days, 'day' must happen within one day.
  // end: only known when the day is over (no live check).
  WR.MISSIONS = [
    { id: 'serveSum',   icon: '👥', type: 'sum', stat: 'served',    min: 1,  goal: (L) => 20 + 5 * L,                     text: (g) => `Serve ${g} customers` },
    { id: 'serveDay',   icon: '🏃', type: 'day', stat: 'served',    min: 1,  goal: (L) => WR.starTargets(L)[1],          text: (g) => `Serve ${g} customers in one day` },
    { id: 'comboDay',   icon: '🔥', type: 'day', stat: 'combo',     min: 1,  goal: (L) => Math.min(30, 4 + Math.round(L * 0.8)), text: (g) => `Reach a ${g}x combo` },
    { id: 'coinsDay',   icon: '🪙', type: 'day', stat: 'coins',     min: 2,  goal: (L, p) => Math.max(60, round10((p.stats.bestCoins || 60) * 0.75)), text: (g) => `Earn ${g} coins in one day` },
    { id: 'shelfSum',   icon: '🗄️', type: 'sum', stat: 'shelfSold', min: 1,  goal: (L) => 8 + 2 * L,                      text: (g) => `Sell ${g} shelf goods` },
    { id: 'perfectSum', icon: '😍', type: 'sum', stat: 'perfect',   min: 1,  goal: (L) => 6 + 2 * L,                      text: (g) => `Get ${g} "Perfect!" serves` },
    { id: 'cleanSum',   icon: '🧹', type: 'sum', stat: 'cleaned',   min: 1,  goal: (L) => 5 + Math.round(L / 2),          text: (g) => `Clean ${g} messes` },
    { id: 'cookSum',    icon: '🍳', type: 'sum', stat: 'cooked',    min: 1,  goal: (L) => 25 + 5 * L,                     text: (g) => `Cook ${g} dishes` },
    { id: 'crateSum',   icon: '📦', type: 'sum', stat: 'crates',    min: 2,  goal: (L) => 3 + Math.floor(L / 4),          text: (g) => `Order ${g} cargo crates` },
    { id: 'vipSum',     icon: '👑', type: 'sum', stat: 'vip',       min: 3,  goal: (L) => 2 + Math.floor(L / 6),          text: (g) => `Serve ${g} VIP customers` },
    { id: 'win',        icon: '🏁', type: 'day', stat: 'win',       min: 2,  goal: () => 1, end: true,                    text: () => 'Finish 1st in the race' },
    { id: 'flawless',   icon: '😇', type: 'day', stat: 'flawless',  min: 4,  goal: () => 1, end: true,                    text: () => 'Serve 10+ with nobody walking out' },
    { id: 'stars3',     icon: '⭐', type: 'day', stat: 'stars3',    min: 2,  goal: () => 1, end: true,                    text: () => 'Get ⭐⭐⭐ in one day' },
    { id: 'mergeSum',   icon: '🍽️', type: 'sum', stat: 'merged',    min: 4,  goal: (L) => 4 + Math.round(L / 2),          text: (g) => `Make ${g} merged dishes` },
    { id: 'specialSum', icon: '🎭', type: 'sum', stat: 'special',   min: 2,  goal: (L) => 3 + Math.floor(L / 6),          text: (g) => `Serve ${g} special customers` },
    { id: 'borong',     icon: '🛍️', type: 'day', stat: 'borong',    min: 23, goal: () => 1,                               text: () => "Finish Tante Borong's whole order" },
  ];
  WR.MISSION_SLOTS = 3;

  function newMission(profile, taken) {
    const L = profile.level || 1;
    const pool = WR.MISSIONS.filter((m) => L >= m.min && !taken.includes(m.id));
    const t = pool[Math.floor(Math.random() * pool.length)] || WR.MISSIONS[0];
    const goal = t.goal(L, profile);
    return {
      id: t.id,
      goal,
      progress: 0,
      coins: round10((30 + 20 * L) * (t.type === 'day' ? 1.3 : 1)),
      xp: 3 + Math.floor(L / 5),
    };
  }

  const tpl = (m) => WR.MISSIONS.find((t) => t.id === m.id) || WR.MISSIONS[0];

  /** Value of a mission given today's stats (live or final). */
  function valueOf(m, day) {
    const t = tpl(m);
    const v = (day && day[t.stat]) || 0;
    return t.type === 'sum' ? m.progress + v : v;
  }

  WR.Meta = {
    tpl,
    describe(m) {
      const t = tpl(m);
      return { icon: t.icon, text: t.text(m.goal), type: t.type, end: !!t.end };
    },
    ensureMissions(profile) {
      profile.missions = (profile.missions || []).filter((m) => WR.MISSIONS.some((t) => t.id === m.id));
      while (profile.missions.length < WR.MISSION_SLOTS) {
        profile.missions.push(newMission(profile, profile.missions.map((m) => m.id)));
      }
      return profile.missions;
    },
    valueOf,
    /** Missions that are complete with these live stats (skips end-of-day ones). */
    liveDone(profile, live) {
      return (profile.missions || []).filter((m) => !tpl(m).end && valueOf(m, live) >= m.goal);
    },
    /**
     * Commit a finished day: sum missions keep progress, finished missions pay out and
     * are replaced. Returns the finished ones (with their reward).
     */
    finishDay(profile, day) {
      const done = [];
      const keep = [];
      for (const m of profile.missions || []) {
        const v = valueOf(m, day);
        if (v >= m.goal) done.push({ ...m, ...WR.Meta.describe(m) });
        else {
          if (tpl(m).type === 'sum') m.progress = v;
          keep.push(m);
        }
      }
      profile.missions = keep;
      for (const d of done) {
        profile.coins += d.coins;
        profile.xp += d.xp;
      }
      // New missions never repeat the ones just finished.
      const taken = () => [...profile.missions.map((m) => m.id), ...done.map((d) => d.id)];
      while (profile.missions.length < WR.MISSION_SLOTS) profile.missions.push(newMission(profile, taken()));
      return done;
    },

    // ---------------------------------------------------------------- lucky box
    /** Three hidden rewards; the player picks one. Better odds with 3 stars. */
    rollBox(profile, stars) {
      const L = profile.level || 1;
      const small = round5((15 + 8 * L) * (1 + Math.random() * 0.6));
      const owned = WR.SHELF.filter((it) => profile.upgrades.owned[it.id]);
      const table = [
        { w: stars >= 3 ? 22 : 40, make: () => ({ kind: 'coins', amount: small, icon: '🪙', label: `${small} coins` }) },
        { w: 15, make: () => ({ kind: 'coins', amount: small * 3, icon: '💰', label: `${small * 3} coins` }) },
        { w: 22, make: () => { const xp = 4 + Math.round(L / 2); return { kind: 'xp', amount: xp, icon: '⭐', label: `${xp} XP` }; } },
        { w: 16, make: () => { const it = owned[Math.floor(Math.random() * owned.length)] || WR.SHELF[0]; return { kind: 'crate', item: it.id, amount: WR.CRATE_SIZE, icon: it.emoji, label: `Crate of ${it.name}` }; } },
        { w: 2 + stars * 2, make: () => ({ kind: 'coins', amount: small * 10, icon: '💎', label: `JACKPOT ${small * 10} coins`, jackpot: true }) },
      ];
      const total = table.reduce((s, t) => s + t.w, 0);
      const one = () => {
        let r = Math.random() * total;
        for (const t of table) { if ((r -= t.w) < 0) return t.make(); }
        return table[0].make();
      };
      return [one(), one(), one()];
    },
    applyReward(profile, rw, shelfCap) {
      if (rw.kind === 'coins') profile.coins += rw.amount;
      else if (rw.kind === 'xp') profile.xp += rw.amount;
      else if (rw.kind === 'crate') profile.shelf[rw.item] = Math.min(shelfCap, (profile.shelf[rw.item] || 0) + rw.amount);
    },

    // ---------------------------------------------------------------- daily streak
    today(d = new Date()) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },
    STREAK_MULT: [1, 1.2, 1.5, 1.8, 2.2, 2.6, 4],
    /** If today's gift is unclaimed, returns { count, coins, xp }; does not change the profile. */
    dailyGift(profile, now = new Date()) {
      const s = profile.streak || {};
      const today = WR.Meta.today(now);
      if (s.last === today) return null;
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const count = s.last === WR.Meta.today(y) ? (s.count || 0) + 1 : 1;
      const idx = (count - 1) % 7;
      const L = profile.level || 1;
      return { count, idx, coins: round10((40 + 15 * L) * WR.Meta.STREAK_MULT[idx]), xp: idx === 6 ? 10 + L : 0 };
    },
    claimGift(profile, gift, now = new Date()) {
      profile.streak = { last: WR.Meta.today(now), count: gift.count, best: Math.max(gift.count, (profile.streak && profile.streak.best) || 0) };
      profile.coins += gift.coins;
      profile.xp += gift.xp;
    },
  };
})();
