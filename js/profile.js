// Your warung: what is saved, loading it (also from older versions), and keeping the online copy.
(function () {
  let p = null;
  let timer = 0;
  let checked = 0;

  function fresh() {
    return {
      id: 'main', version: 2, name: '', coins: 0, day: 1, xp: 0, level: 1, house: 0,
      character: { face: WR.CHAR_FACES[0], apron: WR.APRONS[0], hat: '' },
      customs: [], // your own dishes: { id, name, emoji, style }
      menuOff: {}, // products you took off today's menu
      furniture: {}, // furniture & tools owned: { id: count }
      decor: [], // placed in the warung: { uid, id, x, y }
      shelf: { kerupuk: 6, tehkotak: 6 }, factory: {}, dirt: [],
      upgrades: { owned: { esteh: true, gorengan: true, kerupuk: true, tehkotak: true }, speed: {}, price: {}, g: {} },
      stats: { rounds: 0, totalServed: 0, totalCoins: 0, bestServed: 0, bestCoins: 0, bestCombo: 0, wins: 0 },
      settings: { sound: true, calm: true },
      age: null, // age group id from WR.AGES: sets the difficulty. Never uploaded.
      missions: [], streak: {}, tutorialDone: false, welcomed: false, publicIds: [], lastLocalId: null,
      account: null, // { name, token, uid, syncedAt }: never uploaded
      bestDay: null, // your best day, posted when you log in
      seenTips: {}, album: [], trophies: {}, // trophy tiers claimed: { id: 0..4 }
      juragan: 0, // Juragan stars already paid out (after the last level)
    };
  }

  function merge(base, saved) {
    if (!saved || typeof saved !== 'object') return base;
    const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
    for (const k of Object.keys(saved)) base[k] = plain(base[k]) && plain(saved[k]) ? merge(base[k], saved[k]) : saved[k];
    return base;
  }

  /** A complete profile from whatever was saved, by any version of the game. */
  function normalize(saved) {
    const q = merge(fresh(), saved);
    q.id = 'main';
    q.upgrades.owned.kerupuk = true;
    q.upgrades.owned.tehkotak = true;
    q.level = WR.levelFromXp(q.xp);
    // People who played before the tutorial existed don't need it.
    if (saved && saved.tutorialDone === undefined && saved.stats && saved.stats.rounds > 0) q.tutorialDone = true;
    // Older saves had one signature dish in `custom`.
    if (!Array.isArray(q.customs) || (saved && !saved.customs)) q.customs = WR.customList(saved || {}).map((c) => ({ id: c.id, name: c.name, emoji: c.emoji, style: c.style }));
    delete q.custom;
    q.customs = q.customs.slice(0, WR.CUSTOM_MAX);
    q.customs.forEach((c, i) => { c.id = WR.customId(i); q.upgrades.owned[c.id] = true; });
    WR.Meta.ensureMissions(q);
    return q;
  }

  async function load() {
    let saved = null;
    try { saved = await WR.db.get('profile', 'main'); } catch (e) { console.warn(e); }
    use(normalize(saved));
  }
  function use(q) {
    p = q;
    WR.Coach.use(p, () => save());
  }
  /** Save on this device, and soon online too if you're logged in. */
  function save(onlyHere) {
    if (!onlyHere) syncSoon();
    return WR.db.put('profile', p).catch((e) => console.warn('save failed', e));
  }

  // ------------------------------------------------------------------ online copy
  const loggedIn = () => !!(p.account && p.account.token);
  function forCloud() {
    const c = JSON.parse(JSON.stringify(p));
    delete c.account;
    delete c.age; // stays on this device
    return c;
  }
  function syncSoon(ms = 8000) {
    if (!loggedIn() || !WR.account.available()) return;
    clearTimeout(timer);
    timer = setTimeout(sync, ms);
  }
  async function sync() {
    clearTimeout(timer);
    if (!loggedIn()) return false;
    if (WR.Game.running) { syncSoon(20000); return false; }
    try {
      const r = await WR.account.save(p.account.token, forCloud());
      p.account.syncedAt = r.at;
      save(true);
      if (WR.UI.current() === 'screen-account') WR.UI.redraw();
      return true;
    } catch (err) {
      if (err.status === 401) { setAccount(null); WR.UI.toast('Logged out — please log in again', 'bad'); }
      else syncSoon(err.status === 429 ? 6000 : 60000); // offline: try again later
      return false;
    }
  }
  function setAccount(acct) {
    p.account = acct;
    checked = 0;
    save(true);
  }
  /** Ask the server who we are: keeps the admin flag current and brings gifts. */
  async function checkMe() {
    if (!loggedIn() || !WR.account.available() || Date.now() - checked < 30000) return;
    checked = Date.now();
    try {
      const token = p.account.token;
      const r = await WR.account.me(token);
      if (!loggedIn() || p.account.token !== token) return;
      if (r.gifts && r.gifts.length && !WR.Game.running) {
        takeGifts(r.gifts);
        WR.account.claimGifts(token, r.gifts.map((g) => g.id)).catch(() => {});
      }
      if (!!r.admin !== !!p.account.admin) {
        p.account.admin = !!r.admin;
        save(true);
        if (WR.UI.current() === 'screen-account') WR.UI.redraw();
      }
    } catch (_) { checked = 0; }
  }
  /** Gifts from an admin. */
  function takeGifts(gifts) {
    const claimed = p.giftsClaimed || [];
    const news = gifts.filter((g) => !claimed.includes(g.id));
    if (!news.length) return;
    const before = p.level;
    const coins = news.reduce((n, g) => n + (g.coins || 0), 0);
    const xp = news.reduce((n, g) => n + (g.xp || 0), 0);
    p.coins += coins;
    addXp(xp);
    p.giftsClaimed = [...claimed, ...news.map((g) => g.id)].slice(-60);
    save();
    const note = news.map((g) => g.note).filter(Boolean)[0];
    WR.audio.sfx.record();
    WR.Sparks.confetti(60);
    WR.UI.toast(`🎁 Gift from ${news[0].from || 'Admin'}: ${[coins ? `+${WR.UI.fmt(coins)} 🪙` : '', xp ? `+${WR.UI.fmt(xp)} XP` : ''].filter(Boolean).join(' ')}${note ? ` · "${note}"` : ''}`, 'good');
    WR.UI.redraw();
    WR.Goals.maybeLevelUp(before, 1200);
  }
  /** Put your best day on the public board (the server keeps the better one). */
  async function postBest() {
    if (!loggedIn() || p.settings.testMode || !p.bestDay || !(p.bestDay.served > 0)) return null;
    const res = await WR.leaderboard.submitPublic(p.bestDay, p.account.token);
    if (res.ok && res.id) WR.onPublicIds([res.id]);
    return res;
  }
  WR.onPublicIds = (ids) => {
    p.publicIds = [...new Set([...(p.publicIds || []), ...ids])].slice(-200);
    save();
  };

  function addXp(n) { p.xp += n; p.level = WR.levelFromXp(p.xp); }

  WR.Save = {
    get p() { return p; },
    load, save, use, fresh, normalize, addXp,
    loggedIn, forCloud, sync, syncSoon, setAccount, checkMe, postBest,
    recheck() { checked = 0; checkMe(); },
    get admin() { return !!(loggedIn() && p.account.admin); },
    shelfCap: () => WR.SHELF_BASE_CAP + 4 * (p.upgrades.g.shelf || 0),
    /** Wipe this device. The online save is never touched: it isn't even contacted. */
    async reset() {
      clearTimeout(timer);
      p.account = null;
      await WR.db.clear('profile');
      await WR.db.clear('scores');
      use(Object.assign(normalize(null), { name: p.name, character: p.character, settings: p.settings, age: p.age, welcomed: true }));
      await save();
    },
  };
})();
