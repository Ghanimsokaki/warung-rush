// One 90-second round: customers, stations, timer, combo, rush hour.
(function () {
  const $ = (s) => document.querySelector(s);
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  let S = null; // current round state
  let rafId = 0;
  let lastTs = 0;
  let hooks = {};
  let uid = 0;
  const MAX_DIRT = 14;
  const CLEAN_STEP = 7;           // each mess costs 7% cleanliness
  const DEEP_CLEAN_SECONDS = 4;

  // ---------------------------------------------------------------- online play
  // S.net = { mode: 'coop' | 'versus', host, room, me, players }.
  // Co-op: the host runs the day and sends snapshots; guests show them and send their taps to the host.
  // Versus: both players run their own day and swap scores.
  let actor = null;      // co-op host: the guest whose tap is being handled right now
  let muteChef = false;  // ...whose chef already walked on their own screen
  let netT = 0;          // seconds to the next snapshot / score message
  const isGuest = () => !!(S && S.net && S.net.mode === 'coop' && !S.net.host);
  const isCoopHost = () => !!(S && S.net && S.net.mode === 'coop' && S.net.host);
  const isVersus = () => !!(S && S.net && S.net.mode === 'versus');
  const fxOut = (...a) => { if (isCoopHost()) S.fxq.push(a); };
  const ask = (m) => S.net.room.toAll({ t: 'act', ...m });
  const vsScore = () => Math.max(0, S.coins - S.spent);
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // ---------------------------------------------------------------- setup
  // Rivals you race against every day. Their pace scales with your own best so the race stays close.
  const RIVALS = [
    { id: 'r1', name: 'Warung Bu Tejo',  icon: '🛺', k: 0.75, add: 2, min: 8 },
    { id: 'r2', name: 'Kedai Koh Ahong', icon: '🚐', k: 0.95, add: 3, min: 11 },
    { id: 'r3', name: 'Depot Pak Kumis', icon: '🚚', k: 1.12, add: 4, min: 14 },
  ];

  function buildRace(profile, info) {
    const best = (info && info.best) || 0;
    const racers = [{ id: 'you', name: profile.name || 'You', icon: '🛵', you: true, final: 0, count: 0 }];
    if (info && info.rival) {
      // Versus: just the two of you, racing for coins.
      racers.push({ id: 'rival', name: info.rival.name || 'Rival', icon: '🏍️', remote: true, final: 0, count: 0, lane: 1 });
      return { racers, place: 1, lastPlace: 1, len: 10 };
    }
    RIVALS.forEach((r, i) =>
      racers.push({ ...r, final: Math.max(r.min, Math.round(best * r.k) + r.add), count: 0, phase: Math.random() * 6, lane: i % 3 })
    );
    if (info && info.team) return { racers, place: 1, lastPlace: 1, len: 10 };
    if (best > 0) racers.push({ id: 'ghost', name: 'Your best', icon: '👻', ghost: true, final: best, count: 0, phase: 0, lane: 1 });
    if (info && info.top && info.top.served > 0) {
      racers.push({ id: 'top', name: '#1 ' + info.top.name, icon: '🏆', ghost: true, final: info.top.served, count: 0, phase: 0, lane: 2 });
    }
    return { racers, place: 1, lastPlace: 1, len: 10 };
  }

  /** When Tante Borong shows up today (seconds into the day). */
  function borongTimes(level) {
    const B = WR.BORONG;
    const R = WR.CONFIG.roundSeconds;
    if (level < B.level) return [];
    const times = [rand(R * 0.22, R * 0.5)];
    if (level >= B.twiceLevel) times.push(rand(R * 0.58, R * 0.72));
    return times.filter((t) => t < R - 25);
  }

  function buildState(profile, raceInfo) {
    const up = profile.upgrades;
    const g = up.g;
    const trayBase = 3 + (g.tray || 0);
    const fb = WR.decorBonus(profile); // placed furniture and tools
    const stations = WR.menuProducts(profile).map((p, i) => ({
      p,
      idx: i,
      ready: 0,
      cooking: false,
      progress: 0,
      dur: p.time * Math.pow(WR.PRODUCT_UPGRADES.speed.factor, up.speed[p.id] || 0) * (fb.speed[p.id] || (p.custom && fb.speed.custom) || 1),
      price: p.price * (1 + WR.PRODUCT_UPGRADES.price.bonus * (up.price[p.id] || 0)) * (1 + fb.cooked),
      cap: trayBase * (p.batch > 1 ? 2 : 1),
      el: null,
      view: {},
    }));
    const shelfCap = WR.SHELF_BASE_CAP + 4 * (g.shelf || 0);
    const truckDur = WR.TRUCK_SECONDS * Math.pow(0.75, g.truck || 0);
    const shelf = WR.SHELF.filter((it) => up.owned[it.id]).map((it, i) => ({
      p: it,
      shelf: true,
      idx: i,
      ready: Math.min(shelfCap, (profile.shelf && profile.shelf[it.id]) || 0),
      cap: shelfCap,
      price: it.price * (1 + fb.shelf),
      crate: WR.crateCost(it),
      truck: 0,
      truckDur,
      el: null,
      view: {},
    }));
    const seats = 3 + (g.seats || 0);
    // Meja Racik: a merged dish needs one of each ingredient, both already in the warung.
    const have = Object.fromEntries([...stations, ...shelf].map((s) => [s.p.id, s]));
    const merges = WR.MERGES.filter((m) => (profile.level || 1) >= m.level && have[m.a] && have[m.b]).map((m, i) => ({
      p: m,
      merge: true,
      idx: i,
      a: have[m.a],
      b: have[m.b],
      ready: 0,
      cap: WR.MERGE_CAP,
      price: Math.round((have[m.a].price + have[m.b].price) * WR.MERGE_BONUS * (1 + fb.merged)),
      el: null,
      view: {},
    }));
    return {
      closed: false,
      level: profile.level || 1,
      deepClean: 0,
      borongAt: borongTimes(profile.level || 1),
      stats: { shelfSold: 0, perfect: 0, cleaned: 0, cooked: 0, crates: 0, merged: 0, special: 0 },
      specials: {},
      quietT: 0,
      partyT: 0,
      starT: WR.starTargets(profile.level || 1),
      stars: 0,
      tutorial: null,
      borong: { came: 0, served: 0, lost: 0, coins: 0 },
      dirt: (profile.dirt || []).slice(0, MAX_DIRT).map((d) => ({ ...d, id: ++uid })),
      bank: profile.coins,
      race: buildRace(profile, raceInfo),
      payMult: (1 + WR.HOUSE_BONUS * (profile.house || 0)) * (1 + WR.reputationBonus(profile.level || 1)),
      events: WR.EVENTS.filter((e) => (profile.level || 1) >= e.level),
      eventAt: [rand(18, 28), rand(44, 56)].filter((t) => t < WR.CONFIG.roundSeconds - 8),
      event: null,
      eventsSeen: [],
      bloggerLeft: 0,
      character: profile.character || {},
      spent: 0,
      shelf,
      phase: 'countdown',
      paused: false,
      time: WR.CONFIG.roundSeconds,
      elapsed: 0,
      rush: false,
      served: 0,
      lost: 0,
      vipServed: 0,
      coins: 0,
      combo: 0,
      bestCombo: 0,
      album: new Set(profile.album || []), // stickers you already have
      newStickers: [], // stickers found today
      stickerQ: [], // sticker pops waiting to show
      stations,
      merges,
      byId: Object.fromEntries([...stations, ...shelf, ...merges].map((s) => [s.p.id, s])),
      seats: Array.from({ length: seats }, () => ({ customer: null, freeAt: 0, el: null })),
      spawnT: 0.6,
      helperLvl: g.helper || 0,
      helperT: 1,
      age: WR.ageInfo(profile.age),
      patienceMult: (1 + 0.12 * (g.patience || 0)) * (1 + fb.patience) * WR.ageInfo(profile.age).patience,
      stirMult: fb.stir,
      decorIds: (profile.decor || []).map((d) => d.id),
      spawnMult: Math.pow(0.9, g.banner || 0) * ((profile.arena && profile.arena.spawn) || 1) * WR.ageInfo(profile.age).spawn,
      net: null,
      fxq: [],     // co-op host: effects for the guests, sent with the next snapshot
      team: {},    // co-op: customers and coins per player
      tw: {},      // co-op guest: customers per player, from the host
      gone: {},    // co-op guest: messes you just cleaned (host id -> time)
      rival: null, // versus: { score, served, combo }
      tipMult: 1 + 0.2 * (g.tips || 0) + fb.tips,
      lastTick: Math.ceil(WR.CONFIG.roundSeconds),
      view: {},
    };
  }

  function renderStations() {
    const wrap = $('#stations');
    wrap.innerHTML = '';
    const n = S.stations.length;
    wrap.style.setProperty('--cols', n);
    wrap.style.setProperty('--mcols', n <= 4 ? n : Math.ceil(n / 2));
    wrap.classList.toggle('many', n > 4);
    S.stations.forEach((st, i) => {
      const el = document.createElement('div');
      el.className = 'station';
      el.dataset.pid = st.p.id;
      el.innerHTML = `
        <button class="cook-btn" aria-label="Cook ${st.p.name}">
          <div class="ring"><div class="ring-inner"><span class="st-emoji">${st.p.emoji}</span></div></div>
          <div class="st-name">${st.p.name}</div>
          <div class="st-hint">Tap to cook</div>
          <kbd class="k">${WR.COOK_KEYS[i]}</kbd>
          <div class="helper-tag" title="Helper">🧒</div>
        </button>
        <button class="serve-btn" aria-label="Serve ${st.p.name}">
          <span class="tray"></span>
          <span class="want"></span>
          <kbd class="k">${WR.SERVE_KEYS[i].toUpperCase()}</kbd>
        </button>`;
      el.querySelector('.cook-btn').addEventListener('pointerdown', (e) => { e.preventDefault(); cook(st); });
      el.querySelector('.serve-btn').addEventListener('pointerdown', (e) => { e.preventDefault(); serveFromStation(st); });
      st.el = el;
      st.ui = {
        ring: el.querySelector('.ring'),
        hint: el.querySelector('.st-hint'),
        tray: el.querySelector('.tray'),
        want: el.querySelector('.want'),
        serve: el.querySelector('.serve-btn'),
      };
      wrap.appendChild(el);
    });
  }

  function renderShelf() {
    const wrap = $('#shelf');
    wrap.innerHTML = '';
    wrap.classList.toggle('hidden', !S.shelf.length);
    wrap.style.setProperty('--shcols', S.shelf.length > 3 ? 2 : 1);
    S.shelf.forEach((sh, i) => {
      const el = document.createElement('div');
      el.className = 'shelf-item';
      el.dataset.pid = sh.p.id;
      el.innerHTML = `
        <button class="shelf-serve" aria-label="Serve ${sh.p.name}">
          <span class="st-emoji">${sh.p.emoji}</span>
          <span class="sh-info"><span class="sh-name">${sh.p.name}</span><span class="stock"></span></span>
          <span class="want"></span>
          <kbd class="k">${WR.SHELF_KEYS[i].toUpperCase()}</kbd>
        </button>
        <button class="cargo-btn" aria-label="Order a crate of ${sh.p.name}" title="Order a crate (Shift+${WR.SHELF_KEYS[i].toUpperCase()})">
          <span class="cargo-label">📦 +${WR.CRATE_SIZE}</span><b>🪙${sh.crate}</b>
          <i class="truck-bar"></i>
        </button>`;
      el.querySelector('.shelf-serve').addEventListener('pointerdown', (e) => { e.preventDefault(); serveFromStation(sh); });
      el.querySelector('.cargo-btn').addEventListener('pointerdown', (e) => { e.preventDefault(); orderCargo(sh); });
      sh.el = el;
      sh.ui = {
        stock: el.querySelector('.stock'),
        want: el.querySelector('.want'),
        serve: el.querySelector('.shelf-serve'),
        cargo: el.querySelector('.cargo-btn'),
        label: el.querySelector('.cargo-label'),
        bar: el.querySelector('.truck-bar'),
      };
      wrap.appendChild(el);
    });
  }

  function renderMerges() {
    const wrap = $('#merges');
    wrap.innerHTML = '';
    wrap.classList.toggle('hidden', !S.merges.length);
    $('#floor').classList.toggle('has-merge', !!S.merges.length);
    if (!S.merges.length) return;
    wrap.innerHTML = '<div class="merge-title">🍽️ Meja Racik <small>tap to combine</small></div>';
    S.merges.forEach((m, i) => {
      const el = document.createElement('div');
      el.className = 'merge-item';
      el.dataset.pid = m.p.id;
      el.innerHTML = `
        <button class="merge-btn" aria-label="Make ${m.p.name}">
          <span class="recipe"><i data-in="a">${m.a.p.emoji}</i>+<i data-in="b">${m.b.p.emoji}</i></span>
          <span class="st-emoji">${m.p.emoji}</span>
          <span class="mg-name">${m.p.name}</span>
          <span class="mg-price">🪙${m.price}</span>
          <kbd class="k">${WR.MERGE_KEYS[i] === ',' ? ',' : WR.MERGE_KEYS[i] === '.' ? '.' : WR.MERGE_KEYS[i].toUpperCase()}</kbd>
        </button>
        <button class="serve-btn" aria-label="Serve ${m.p.name}">
          <span class="tray"></span>
          <span class="want"></span>
        </button>`;
      el.querySelector('.merge-btn').addEventListener('pointerdown', (e) => { e.preventDefault(); mergeAct(m, true); });
      el.querySelector('.serve-btn').addEventListener('pointerdown', (e) => { e.preventDefault(); serveFromStation(m); });
      m.el = el;
      m.ui = {
        tray: el.querySelector('.tray'),
        want: el.querySelector('.want'),
        serve: el.querySelector('.serve-btn'),
        ina: el.querySelector('[data-in="a"]'),
        inb: el.querySelector('[data-in="b"]'),
      };
      wrap.appendChild(el);
    });
  }

  const canMerge = (m) => m.ready < m.cap && m.a.ready > 0 && m.b.ready > 0;

  /** Combine one of each ingredient into the merged dish. */
  function mergeAct(m, loud) {
    if (!S || S.phase !== 'playing' || S.paused) return false;
    if (isGuest()) {
      if (!loud) return false;
      if (m.ready >= m.cap) { bump(m.el, 'Plate full!'); WR.audio.sfx.full(); return false; }
      if (m.a.ready <= 0 || m.b.ready <= 0) { bump(m.el, `Need ${[m.a, m.b].filter((x) => x.ready <= 0).map((x) => x.p.emoji).join(' + ')}`); WR.audio.sfx.nope(); return false; }
      ask({ a: 'merge', p: m.p.id });
      WR.audio.sfx.merge();
      chefGo(m.el, 'cook');
      return true;
    }
    if (m.ready >= m.cap) { if (loud) { bump(m.el, 'Plate full!'); WR.audio.sfx.full(); } return false; }
    if (m.a.ready <= 0 || m.b.ready <= 0) {
      if (loud) {
        const miss = [m.a, m.b].filter((x) => x.ready <= 0).map((x) => x.p.emoji).join(' + ');
        bump(m.el, `Need ${miss}`);
        WR.audio.sfx.nope();
      }
      return false;
    }
    m.a.ready--;
    m.b.ready--;
    m.ready++;
    S.stats.merged++;
    sticker('merge:' + m.p.id);
    emitStats();
    WR.audio.sfx.merge();
    chefGo(m.el, 'cook');
    floatText(m.el, `${m.p.emoji} +1`, 'info', loud ? m.p.name : '');
    m.el.classList.remove('done-pop');
    void m.el.offsetWidth;
    m.el.classList.add('done-pop');
    return true;
  }

  const wallet = () => S.bank + S.coins - S.spent;

  function orderCargo(sh) {
    if (!S || S.phase !== 'playing' || S.paused) return;
    if (sh.truck > 0) { bump(sh.el, 'Truck is on the way'); return; }
    if (sh.ready >= sh.cap) { bump(sh.el, 'Shelf is full'); WR.audio.sfx.full(); return; }
    const cost = S.tutorial ? 0 : sh.crate;
    if (wallet() < cost) { bump(sh.el, `Need 🪙${sh.crate}`); WR.audio.sfx.nope(); return; }
    if (isGuest()) {
      ask({ a: 'cargo', p: sh.p.id });
      WR.audio.sfx.truck();
      chefGo(sh.el, 'cook');
      return;
    }
    S.spent += cost;
    S.stats.crates++;
    emitStats();
    WR.audio.sfx.truck();
    chefGo(sh.el, 'cook');
    if (S.tutorial) {
      floatText(sh.ui.cargo, 'Free!', 'info', '📦 a gift from Mbok Darmi');
      deliverCargo(sh);
      tutEvent('crate');
      return;
    }
    if (S.closed) {
      floatText(sh.ui.cargo, `-${sh.crate}`, 'spend', '📦 unloaded');
      deliverCargo(sh);
      return;
    }
    sh.truck = sh.truckDur;
    floatText(sh.ui.cargo, `-${sh.crate}`, 'spend', '🚚 ordered');
  }

  function deliverCargo(sh) {
    sh.truck = 0;
    sh.ready = Math.min(sh.cap, sh.ready + WR.CRATE_SIZE);
    if (!S || S.phase !== 'playing') return;
    WR.audio.sfx.ready();
    floatText(sh.el, `+${WR.CRATE_SIZE} ${sh.p.emoji}`, 'info');
    sh.el.classList.remove('done-pop');
    void sh.el.offsetWidth;
    sh.el.classList.add('done-pop');
  }

  function renderRace() {
    const wrap = $('#race-track');
    wrap.innerHTML = '';
    for (const r of S.race.racers) {
      const el = document.createElement('div');
      el.className = 'racer' + (r.you ? ' you' : '') + (r.ghost ? ' ghost' : '');
      el.dataset.lane = r.you ? 'you' : r.lane;
      el.title = r.name;
      el.innerHTML = `<span class="racer-icon"></span><span class="racer-name"></span>`;
      el.querySelector('.racer-icon').textContent = r.icon;
      el.querySelector('.racer-name').textContent = r.you ? (S.net && S.net.mode === 'coop' ? 'TEAM' : 'YOU') : r.name;
      r.el = el;
      wrap.appendChild(el);
    }
    $('#race-place').textContent = 'P1';
    $('#race-of').textContent = '/' + S.race.racers.length;
  }

  function raceCurve(x) { return 0.72 * x + 0.28 * x * x; } // speeds up toward rush hour

  function updateRace() {
    const R = S.race;
    const x = clamp(S.elapsed / WR.CONFIG.roundSeconds, 0, 1);
    let maxFinal = 10;
    for (const r of R.racers) {
      if (r.you) r.count = isVersus() ? vsScore() : S.served;
      else if (r.remote) r.count = S.rival ? S.rival.score : 0;
      else r.count = Math.max(0, r.final * raceCurve(x) + (r.ghost ? 0 : Math.sin(S.elapsed * 0.9 + r.phase) * 0.6 * x));
      maxFinal = Math.max(maxFinal, r.final, r.count);
    }
    R.len = maxFinal * 1.08;
    const you = R.racers[0];
    const place = 1 + R.racers.filter((r) => !r.you && r.count > you.count).length;
    if (place !== R.place) {
      if (S.phase === 'playing' && place < R.place) {
        const passed = R.racers.filter((r) => !r.you && r.count <= you.count).sort((a, b) => b.count - a.count)[0];
        floatText($('#race'), passed ? `Overtook ${passed.name}!` : 'Overtake!', 'race', `P${place}`);
        WR.audio.sfx.overtake();
      } else if (S.phase === 'playing') {
        WR.audio.sfx.passed();
      }
      R.place = place;
    }
  }

  function renderRaceFrame() {
    const R = S.race;
    for (const r of R.racers) {
      const pct = clamp(r.count / R.len, 0, 1) * 100;
      r.el.style.left = `calc(${pct}% * var(--track-w-ratio, 1))`;
    }
    const placeEl = $('#race-place');
    if (placeEl.textContent !== 'P' + R.place) {
      placeEl.textContent = 'P' + R.place;
      const box = $('#race-pos');
      box.classList.remove('pop');
      void box.offsetWidth;
      box.classList.add('pop');
    }
    $('#race-pos').dataset.place = R.place;
  }

  // ---------------------------------------------------------------- events
  function eventOn(id) { return !!(S && S.event && S.event.def.id === id); }

  function updateEvents(dt) {
    if (S.event) {
      S.event.left -= dt;
      if (S.event.left <= 0) endEvent();
    } else if (S.events.length && S.eventAt.length && S.elapsed >= S.eventAt[0]) {
      S.eventAt.shift();
      const fresh = S.events.filter((e) => !S.eventsSeen.includes(e.id));
      startEvent(pick(fresh.length ? fresh : S.events));
    }
    const chip = $('#event-chip');
    if (S.event) chip.querySelector('b').textContent = Math.ceil(S.event.left) + 's';
  }

  function startEvent(def) {
    S.event = { def, left: def.dur };
    S.eventsSeen.push(def.id);
    sticker('event:' + def.id);
    const b = $('#event-banner');
    b.innerHTML = `${def.icon} ${def.name}<small>${def.desc}</small>`;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
    const chip = $('#event-chip');
    chip.innerHTML = `<span>${def.icon} ${def.name.replace('!', '')}</span><b></b>`;
    chip.classList.add('on');
    document.body.dataset.event = def.id;
    WR.audio.sfx.event();
    if (def.id === 'blogger') S.bloggerLeft = 3;
    if (isGuest()) return; // the host's day makes things happen
    setTimeout(() => tipOnce('ev:' + def.id, `An <b>event</b>: ${def.icon} <b>${def.name.replace('!', '')}</b>. ${def.desc}. Events happen by themselves and last a few seconds; the chip at the top shows how long.`, () => $('#event-chip')), 900);
    if (def.id === 'bus' && !S.closed) { while (spawnCustomer(true)); }
    if (def.id === 'bus' && S.closed) sayAll($('#seats'), '🚌 The bus drove past — you were closed!', 'bad');
    if (def.id === 'cat') {
      const victims = [...S.stations].filter((st) => st.ready > 0).sort((a, b) => b.ready - a.ready).slice(0, 2);
      victims.forEach((st) => { st.ready--; sayAll(st.el, `🐈 stole ${st.p.emoji}`, 'bad'); });
      if (!victims.length) sayAll($('#stations'), '🐈 found nothing to steal!', 'info');
    }
  }

  function endEvent() {
    S.event = null;
    $('#event-chip').classList.remove('on');
    delete document.body.dataset.event;
  }

  // ---------------------------------------------------------------- your character
  /** Your chef, or a co-op friend's chef. */
  function chefEl(who) {
    if (!who) return $('#chef');
    return document.querySelector(`.chef.remote[data-who="${CSS.escape(who)}"]`);
  }

  function renderChef() {
    const el = $('#chef');
    const ch = S.character;
    el.querySelector('.chef-face').textContent = ch.face || '🧑🏽';
    el.querySelector('.chef-hat').textContent = ch.hat || '';
    el.style.setProperty('--apron', ch.apron || '#e63946');
    el.querySelector('.chef-name').textContent = (S.race.racers[0].name || 'You').slice(0, 12);
    el.classList.remove('carry', 'cook-pose', 'sweep');
    document.querySelectorAll('.chef.remote').forEach((x) => x.remove());
    delete el.dataset.home;
    if (S.net && S.net.mode === 'coop') {
      // Everyone gets a chef in the same kitchen, side by side.
      const all = S.net.players;
      all.forEach((p, i) => {
        const home = (i + 1) / (all.length + 1);
        if (p.id === S.net.me) { el.dataset.home = home; return; }
        const r = el.cloneNode(true);
        r.removeAttribute('id');
        r.classList.add('remote');
        r.dataset.who = p.id;
        r.dataset.home = home;
        r.querySelector('.chef-face').textContent = String(p.face || '🧑🏽').slice(0, 8);
        r.querySelector('.chef-hat').textContent = String(p.hat || '').slice(0, 8);
        r.querySelector('.chef-hold').textContent = '';
        r.style.setProperty('--apron', /^#[0-9a-f]{3,8}$/i.test(p.apron || '') ? p.apron : '#2ec4b6');
        r.querySelector('.chef-name').textContent = String(p.name || 'Teman').slice(0, 12);
        el.parentElement.appendChild(r);
        chefHome(true, r);
      });
    }
    chefHome(true);
  }

  /** Where the chef stands by default: the aisle between counter and stoves. */
  function aisleY() {
    const floor = $('#floor').getBoundingClientRect();
    const counter = $('#counter').getBoundingClientRect();
    const kitchen = $('#stations').getBoundingClientRect();
    return (counter.bottom + kitchen.top) / 2 - floor.top;
  }

  function chefHome(instant, el = $('#chef')) {
    const floor = $('#floor').getBoundingClientRect();
    if (instant) el.classList.add('no-walk');
    placeChef(floor.width * (parseFloat(el.dataset.home) || 0.42), aisleY(), el);
    if (instant) { void el.offsetWidth; el.classList.remove('no-walk'); }
  }

  function placeChef(x, y, el = $('#chef')) {
    const prev = parseFloat(el.dataset.x);
    if (!isNaN(prev) && Math.abs(x - prev) > 2) el.classList.toggle('flip', x < prev);
    el.dataset.x = x;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
  }

  /** Walk a chef (top-down, in 2D) to an element and play a little pose. who: a co-op friend, or yours. */
  function chefGo(target, mode, emoji, who) {
    if (muteChef || !target || !target.getBoundingClientRect) return;
    const el = chefEl(who);
    if (!el) return;
    const floor = $('#floor').getBoundingClientRect();
    const r = target.getBoundingClientRect();
    let x = r.left + r.width / 2 - floor.left;
    let y = r.top + r.height / 2 - floor.top;
    const ay = aisleY();
    if (mode === 'sweep') {
      // Walks right up to the mess, even out on the pavement.
      y += 10;
    } else if (target.closest && target.closest('#shelf') && floor.width > 760) {
      x = r.left - floor.left - 22; // stand beside the crates
    } else {
      y = ay; // serve over the counter / cook at the stove from the aisle
    }
    placeChef(clamp(x, 24, floor.width - 24), y, el);
    el.classList.remove('carry', 'cook-pose', 'sweep');
    void el.offsetWidth;
    if (mode === 'carry') {
      el.querySelector('.chef-hold').textContent = emoji || '';
      el.classList.add('carry');
    } else if (mode === 'cook') el.classList.add('cook-pose');
    else if (mode === 'sweep') {
      el.querySelector('.chef-hold').textContent = '🧹';
      el.classList.add('sweep', 'carry');
    }
    clearTimeout(el._pose);
    el._pose = setTimeout(() => el.classList.remove('carry', 'cook-pose', 'sweep'), mode === 'sweep' ? 700 : 600);
    // Off the floor? Come back to the aisle after a moment.
    clearTimeout(el._home);
    if (mode === 'sweep') el._home = setTimeout(() => { if (S && !S.deepClean) chefHome(false, el); }, 1600);
    // Co-op: the others see your chef walk too.
    if (!who && S && S.net && S.net.mode === 'coop') {
      const spec = specOf(target);
      if (spec) S.net.room.toAll({ t: 'chef', who: S.net.me, spec, mode, emoji: emoji || '' });
    }
  }

  // ---------------------------------------------------------------- shared names for things on screen
  // So a co-op message can say "this customer" or "that stove" on every screen.
  function specOf(el) {
    if (!el || !el.closest) return null;
    const d = el.closest('.dirt');
    if (d && d.dataset.hid) return 'd:' + d.dataset.hid;
    const cu = el.closest('.customer');
    if (cu && cu.dataset.cid) return 'c:' + cu.dataset.cid;
    const p = el.closest('[data-pid]');
    if (p) return 'p:' + p.dataset.pid;
    const seat = el.closest('.seat');
    if (seat && seat.parentElement) return 's:' + [...seat.parentElement.children].indexOf(seat);
    if (el.id) return 'i:' + el.id;
    return null;
  }
  function fromSpec(spec) {
    if (!S || typeof spec !== 'string') return null;
    const k = spec[0];
    const v = spec.slice(2);
    if (k === 'd') { const d = S.dirt.find((x) => String(x.hid != null ? x.hid : x.id) === v); return d && d.el; }
    if (k === 'c') { const c = findCust(Number(v)); return c && c.el; }
    if (k === 'p') { const st = S.byId[v]; return st && st.el; }
    if (k === 's') { const seat = S.seats[Number(v)]; return seat && seat.el; }
    if (k === 'i' && /^[\w-]+$/.test(v)) return document.getElementById(v);
    return null;
  }
  function findCust(id) {
    for (const seat of S.seats) if (seat.customer && seat.customer.id === id) return seat.customer;
    return null;
  }
  /** Float a message here and on every co-op guest's screen. */
  function sayAll(anchor, text, cls, sub) {
    floatText(anchor, text, cls, sub);
    if (isCoopHost()) { const spec = specOf(anchor); if (spec) fxOut('f', spec, text, cls || '', sub || ''); }
  }

  // ---------------------------------------------------------------- dirt & cleaning
  const TRASH = ['🥤', '🍢', '🧻', '📰', '🍂', '🥡', '🍌'];
  function cleanliness() {
    if (!S) return 100;
    return clamp(100 - CLEAN_STEP * S.dirt.length, 0, 100);
  }
  const cleanFrac = () => cleanliness() / 100;

  function addDirt(zone, near) {
    if (!S || S.dirt.length >= MAX_DIRT) return;
    let d;
    if (zone === 'lesson') {
      // The tutorial's trash: one tap, easy to see.
      d = { zone: 'street', x: 50 + (near || 0), y: 62, kind: 'trash', e: '🥤', hp: 1, r: -15 };
    } else if (zone === 'street') {
      // Between the stools, on the pavement in front of the counter.
      const n = S.seats.length;
      const i = near != null ? near : Math.floor(Math.random() * n);
      const edge = (i + (Math.random() < 0.5 ? 0 : 1)) / n;
      const x = clamp(edge * 100 + rand(-6, 6), 4, 96);
      const puddle = Math.random() < 0.3;
      d = { zone, x, y: rand(70, 92), kind: puddle ? 'puddle' : 'trash', e: puddle ? '' : pick(TRASH), hp: puddle ? 2 : 1, r: Math.round(rand(-40, 40)) };
    } else {
      d = { zone: 'counter', x: rand(18, 82), y: rand(25, 75), kind: 'spill', e: '', hp: 1, r: Math.round(rand(0, 360)) };
    }
    d.id = ++uid;
    d.hid = d.id;
    S.dirt.push(d);
    drawDirt(d, true);
  }

  function drawDirt(d, fresh) {
    const host = d.zone === 'street' ? $('#seats').parentElement : $('#counter');
    const el = document.createElement('button');
    el.className = `dirt ${d.kind}` + (fresh ? ' fresh' : '') + (d.hp < 2 && d.kind === 'puddle' ? ' half' : '');
    el.setAttribute('aria-label', 'Clean this');
    el.dataset.hid = d.hid != null ? d.hid : d.id;
    el.style.left = d.x + '%';
    el.style.top = d.y + '%';
    el.style.setProperty('--r', d.r + 'deg');
    el.textContent = d.e;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); cleanSpot(d); });
    d.el = el;
    host.appendChild(el);
  }

  function renderDirt() {
    document.querySelectorAll('.dirt').forEach((el) => el.remove());
    for (const d of S.dirt) drawDirt(d, false);
  }

  function canClean() {
    return !!S && !S.paused && !S.deepClean && (S.phase === 'playing' || S.phase === 'clean');
  }

  function cleanSpot(d) {
    if (!canClean() || !d.el) return;
    if (isGuest()) {
      // Sweep it here right away; the host makes it count.
      chefGo(d.el, 'sweep');
      WR.audio.sfx.sweep();
      ask({ a: 'clean', id: d.hid });
      d.hp--;
      if (d.hp > 0) { d.el.classList.add('half'); return; }
      S.gone[d.hid] = performance.now() + 3000;
      floatText(d.el, '✨', 'clean');
      dropDirt(d);
      return;
    }
    chefGo(d.el, 'sweep');
    WR.audio.sfx.sweep();
    d.hp--;
    if (d.hp > 0) {
      d.el.classList.add('half');
      floatText(d.el, 'Scrub!', 'info');
      return;
    }
    const el = d.el;
    d.el = null;
    S.dirt = S.dirt.filter((x) => x !== d);
    S.stats.cleaned++;
    emitStats();
    tutEvent('cleaned');
    el.classList.add('cleaned');
    setTimeout(() => el.remove(), 400);
    floatText(el, '✨', 'clean');
    if (!S.dirt.length) {
      floatText($('#hud-clean'), 'Sparkling!', 'clean');
      WR.audio.sfx.ready();
    }
    if (hooks.onClean) hooks.onClean(cleanliness());
  }

  /** A mess goes away (co-op guests: cleaned by someone). */
  function dropDirt(d) {
    S.dirt = S.dirt.filter((x) => x !== d);
    const el = d.el;
    if (!el) return;
    d.el = null;
    el.classList.add('cleaned');
    setTimeout(() => el.remove(), 400);
  }

  /** While closed: a full scrub that takes a few seconds of the day. */
  function startDeepClean() {
    if (!S || !S.closed || S.deepClean || S.paused) return;
    if (!S.dirt.length) { bump($('#btn-deep-clean'), 'Already sparkling ✨'); return; }
    if (isGuest()) { ask({ a: 'deep' }); return; }
    S.deepClean = DEEP_CLEAN_SECONDS;
    S.deepTick = 0;
    $('#btn-deep-clean').disabled = true;
    WR.audio.sfx.sweep();
  }

  function updateDeepClean(dt) {
    S.deepClean = Math.max(0, S.deepClean - dt);
    S.deepTick -= dt;
    const left = S.dirt.filter((d) => d.el);
    if (S.deepTick <= 0 && left.length) {
      // Sweep spots one after another.
      S.deepTick = DEEP_CLEAN_SECONDS / Math.max(1, left.length + 1);
      const d = left[0];
      chefGo(d.el, 'sweep');
      WR.audio.sfx.sweep();
      const el = d.el;
      d.el = null;
      S.dirt = S.dirt.filter((x) => x !== d);
      S.stats.cleaned++;
      el.classList.add('cleaned');
      setTimeout(() => el.remove(), 400);
    }
    $('#btn-deep-clean').textContent = `🧹 Cleaning… ${Math.ceil(S.deepClean)}s`;
    if (S.deepClean <= 0) {
      S.stats.cleaned += S.dirt.length;
      emitStats();
      S.dirt.forEach((d) => d.el && d.el.remove());
      S.dirt = [];
      $('#btn-deep-clean').disabled = false;
      $('#btn-deep-clean').textContent = '🧹 Deep clean';
      floatText($('#hud-clean'), 'Sparkling!', 'clean');
      WR.audio.sfx.ready();
      chefHome();
    }
  }

  // ---------------------------------------------------------------- open / closed sign
  function setClosed(closed) {
    if (!S || S.phase !== 'playing' || S.paused || S.closed === closed) return;
    if (!closed && S.deepClean) { bump($('#btn-reopen'), 'Finish cleaning first'); return; }
    if (isGuest()) { ask({ a: 'close', v: closed ? 1 : 0 }); return; }
    S.closed = closed;
    closedUi(closed);
    if (closed) {
      // Delivery trucks can park right at the front: everything on the way arrives now.
      S.shelf.forEach((sh) => { if (sh.truck > 0) deliverCargo(sh); });
      sayAll($('#closed-panel'), 'Closed for a moment', 'info', 'Restock & clean!');
    } else {
      S.spawnT = 0.6;
      sayAll($('#seats'), 'Buka lagi!', 'race');
    }
  }

  function closedUi(closed) {
    document.body.classList.toggle('shop-closed', closed);
    $('#sign-state').textContent = closed ? 'TUTUP' : 'BUKA';
    $('#btn-toggle-shop').classList.toggle('on', closed);
    WR.audio.sfx[closed ? 'close' : 'buy']();
    WR.audio.setTempo(closed ? 0.8 : S.rush ? 1.35 : 1);
  }

  function renderSeats() {
    const wrap = $('#seats');
    wrap.innerHTML = '';
    // A big co-op warung: two rows of stools.
    const rows2 = S.seats.length > 6;
    wrap.classList.toggle('two-rows', rows2);
    $('#stall').classList.toggle('big', rows2);
    document.body.classList.toggle('big-stall', rows2);
    wrap.style.setProperty('--seats', rows2 ? Math.ceil(S.seats.length / 2) : S.seats.length);
    S.seats.forEach((seat) => {
      const el = document.createElement('div');
      el.className = 'seat';
      el.innerHTML = '<div class="stool"></div>';
      seat.el = el;
      wrap.appendChild(el);
    });
  }

  // ---------------------------------------------------------------- customers
  function orderFor() {
    const progress = S.elapsed / WR.CONFIG.roundSeconds;
    const cooked = S.stations.map((s) => s.p);
    const goods = S.shelf.map((s) => s.p);
    const avail = cooked.length + goods.length;
    const small = S.age.lines < 3; // little chefs: smaller orders
    const maxLines = Math.min(avail, S.age.lines, progress < 0.25 ? 1 : progress < 0.6 ? 2 : 3);
    const r = Math.random();
    const lines = clamp(r < 0.5 ? 1 : r < 0.85 ? 2 : 3, 1, maxLines);
    // Bias slightly toward newer (better) products so upgrades matter.
    // Shelf goods show up in roughly a third of the picks.
    const pool = [
      ...cooked.flatMap((p, i) => Array(2 + Math.floor(i / 2) * 2).fill(p)),
      ...goods.flatMap((p) => Array(Math.max(1, Math.round(cooked.length * 1.2 / Math.max(1, goods.length)))).fill(p)),
      // Merged dishes after the first few seconds; the newest recipe is asked for a bit more.
      ...(S.elapsed > 6 ? S.merges.flatMap((m, i) => Array(2 + (i === S.merges.length - 1 ? 1 : 0)).fill(m.p)) : []),
    ];
    const chosen = [];
    while (chosen.length < lines) {
      const p = pick(pool);
      if (!chosen.includes(p)) chosen.push(p);
    }
    return chosen.map((p) => {
      if (S.byId[p.id].merge) return { pid: p.id, qty: !small && Math.random() < 0.15 ? 2 : 1, got: 0 };
      if (S.byId[p.id].shelf) return { pid: p.id, qty: Math.random() < (small ? 0.12 : 0.3) ? 2 : 1, got: 0 };
      const qty = p.batch > 1 ? 1 + Math.floor(Math.random() * (small ? 2 : 3)) : Math.random() < (small ? 0.1 : 0.2 + progress * 0.2) ? 2 : 1;
      return { pid: p.id, qty, got: 0 };
    });
  }

  /** Tante Borong wants a bit of almost everything, several of each. */
  function borongOrder() {
    const all = [...S.stations, ...S.shelf].map((s) => s.p);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    return all.slice(0, WR.BORONG.maxLines).map((p) => {
      const st = S.byId[p.id];
      const qty = st.shelf ? 3 + Math.floor(Math.random() * 3) : p.batch > 1 ? 3 + Math.floor(Math.random() * 4) : 2 + Math.floor(Math.random() * 3);
      return { pid: p.id, qty, got: 0 };
    });
  }

  /** Orders for the special customers (see WR.SPECIALS). */
  function specialOrder(sp) {
    const all = [...S.stations, ...S.shelf, ...S.merges];
    if (sp.order === 'small') {
      const cheap = all.filter((s) => !s.merge && s.price <= 6);
      const st = pick(cheap.length ? cheap : all);
      return [{ pid: st.p.id, qty: 1, got: 0 }];
    }
    if (sp.order === 'bulk') {
      const st = pick(S.stations.slice(-3));
      return [{ pid: st.p.id, qty: st.p.batch > 1 ? 4 + Math.floor(Math.random() * 3) : 3 + Math.floor(Math.random() * 2), got: 0 }];
    }
    if (sp.order === 'many') {
      const list = all.slice();
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      return list.slice(0, Math.min(3, list.length)).map((st) => ({ pid: st.p.id, qty: Math.random() < 0.35 ? 2 : 1, got: 0 }));
    }
    if (sp.order === 'newest') {
      const st = S.stations[S.stations.length - 1] || all[all.length - 1];
      return [{ pid: st.p.id, qty: st.p.batch > 1 ? 2 : 1, got: 0 }];
    }
    if (sp.order === 'best') {
      const best = all.reduce((a, b) => (b.price > a.price ? b : a));
      return [{ pid: best.p.id, qty: 1, got: 0 }];
    }
    return orderFor();
  }

  function rollSpecial() {
    if (S.elapsed < 5) return null;
    let r = Math.random();
    for (const { sp, chance } of WR.specialOdds(S.level)) {
      if (S.specials[sp.id] && S.specials[sp.id].here) continue; // one of each at a time
      if (sp.id === 'kuli' && !S.stations.length) continue;
      r -= chance;
      if (r < 0) return sp;
    }
    return null;
  }

  function spawnCustomer(force, special, fixedOrder) {
    const freeSeats = S.seats.filter((s) => !s.customer && (force || S.elapsed >= s.freeAt));
    if (!freeSeats.length) return false;
    const borong = special === 'borong';
    const sp = !borong && !fixedOrder && !S.tutorial ? (special && special.id ? special : special === 'friend' ? null : rollSpecial()) : null;
    const friend = special === 'friend';
    // She likes a seat in the middle where everyone can see her shopping.
    const seat = borong ? freeSeats.sort((a, b) => Math.abs(S.seats.indexOf(a) - (S.seats.length - 1) / 2) - Math.abs(S.seats.indexOf(b) - (S.seats.length - 1) / 2))[0] : pick(freeSeats);
    const order = fixedOrder || (borong ? borongOrder() : sp ? specialOrder(sp) : orderFor());
    const items = order.reduce((n, l) => n + l.qty, 0);
    const vip = !borong && !sp && !fixedOrder && S.elapsed > 8 && Math.random() < 0.07;
    // Seconds a customer waits: about 26s for one item, more for bigger orders.
    const base = borong ? 36 + items * 3 : 22 + items * 4.2;
    const patience = fixedOrder ? 999 : base * S.patienceMult * (vip ? 0.8 : 1) * (S.rush ? 0.9 : 1) * (eventOn('rain') ? 1.3 : 1) * (0.75 + 0.25 * cleanFrac()) * ((sp && sp.patience) || 1);
    const [face, kind] = borong ? [WR.BORONG.face, 'f'] : sp ? [sp.face, 'n'] : pick(WR.FACES);
    const name = borong ? WR.BORONG.name : sp ? sp.name : (friend ? 'Teman ' : '') + pick(WR.CUSTOMER_NAMES[kind]);
    const c = {
      id: ++uid,
      face,
      name: vip ? 'VIP ' + name : name,
      order,
      items,
      borong,
      vip,
      sp,
      friend,
      patience,
      max: patience,
      seat,
      view: {},
    };
    seat.customer = c;
    mountCustomer(c);
    if (!fixedOrder && !S.tutorial) setTimeout(() => { if (!c.done) tipOnce('patience', 'See the <b>⏳ bar</b> under each customer? It shows how long they will wait. The number is the <b>seconds left</b>. It goes <b>green → yellow → red</b>: serve them before it runs out!', () => c.el); }, 1500);
    if (vip) setTimeout(() => { if (!c.done) tipOnce('vip', 'A <b>VIP 👑</b>! VIPs pay <b>x2.5</b>, but they are a bit less patient. Serve them first!', () => c.el); }, 300);
    if (sp) {
      S.specials[sp.id] = { here: true };
      setTimeout(() => { if (!c.done) tipOnce('sp:' + sp.id, SPECIAL_TIPS[sp.id], () => c.el); }, 400);
    }
    if (borong) {
      S.borong.came++;
      setTimeout(() => { if (!c.done) tipOnce('borong', `<b>Tante Borong</b> 🛍️ wants ${items} things! The number under her name shows how many are left. Give her everything and she pays <b>x4</b>. Tip: serve her bit by bit while you serve others.`, () => c.el); }, 600);
    }
    return true;
  }

  /** Draw a customer on their stool (co-op guests draw the host's customers this way too). */
  function mountCustomer(c) {
    const { vip, borong, sp, friend } = c;
    const el = document.createElement('div');
    el.className = 'customer' + (vip ? ' vip' : '') + (borong ? ' borong' : '') + (sp ? ' special sp-' + sp.id : '') + (friend ? ' friend' : '');
    el.dataset.cid = c.id;
    el.innerHTML = `
      <div class="bubble">${c.order
        .map((l) => `<div class="oi" data-pid="${escH(l.pid)}"><span class="oi-e">${S.byId[l.pid].p.emoji}</span><span class="oi-q"></span></div>`)
        .join('')}</div>
      <div class="face"><span class="face-e">${escH(c.face)}</span><span class="mood">🙂</span>${vip ? '<span class="crown">👑</span>' : ''}${borong ? '<span class="bags">🛍️</span><span class="bags r">🛍️</span>' : ''}${sp ? `<span class="sp-badge">${sp.badge}</span>` : ''}${friend ? '<span class="sp-badge">💬</span>' : ''}</div>
      <div class="cname">${escH(c.name)}${borong ? ' <b class="left"></b>' : ''}</div>
      ${sp ? `<div class="ctag">${sp.tag}</div>` : ''}
      <div class="patience${c.max >= 999 ? ' calm' : ''}" title="Patience: seconds this customer will wait"><i></i><span class="pt-ico">⏳</span><b class="pt-s"></b></div>`;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); serveCustomer(c, true); });
    c.el = el;
    c.ui = { bar: el.querySelector('.patience i'), secs: el.querySelector('.pt-s'), mood: el.querySelector('.mood'), items: [...el.querySelectorAll('.oi')], left: el.querySelector('.left') };
    c.seat.el.appendChild(el);
    updateOrderView(c);
    if (vip) WR.audio.sfx.vip();
    if (sp) {
      WR.audio.sfx.special();
      setTimeout(() => { if (!c.done) floatText(c.el, `${sp.badge} ${sp.tag}`, 'info'); }, 250);
    }
    if (borong) {
      const b = $('#event-banner');
      b.innerHTML = `🛍️ Tante Borong datang!<small>She wants ${c.items} items — finish her whole order for x${WR.BORONG.pay} coins!</small>`;
      b.classList.remove('show');
      void b.offsetWidth;
      b.classList.add('show');
      WR.audio.sfx.vip();
      setTimeout(() => WR.audio.sfx.event(), 250);
    }
  }

  function need(line) { return line.qty - line.got; }

  function updateOrderView(c) {
    c.order.forEach((line, i) => {
      const el = c.ui.items[i];
      const left = need(line);
      el.querySelector('.oi-q').textContent = left > 1 ? '×' + left : '';
      el.classList.toggle('done', left === 0);
    });
    if (c.ui.left) c.ui.left.textContent = `${c.order.reduce((n, l) => n + need(l), 0)} left`;
  }

  function waitingCustomers() {
    return S.seats.map((s) => s.customer).filter(Boolean);
  }

  function give(c, st, n) {
    const line = c.order.find((l) => l.pid === st.p.id);
    st.ready -= n;
    line.got += n;
    if (st.shelf) {
      S.stats.shelfSold += n;
      sticker('shelf:' + st.p.id);
      if (st.ready === 0) setTimeout(() => tipOnce('soldout', `${st.p.emoji} <b>${st.p.name}</b> is sold out! Tap <b>📦</b> under it to order a crate. The truck 🚚 brings it in a few seconds. (Closing with 🪧 makes it arrive instantly.)`, () => st.ui && st.ui.cargo), 400);
    }
    updateOrderView(c);
    flyItem(st, c);
    fxOut('give', st.p.id, c.id);
    chefGo(c.el, 'carry', st.p.emoji);
    WR.audio.sfx.give();
    if (c.order.every((l) => need(l) === 0)) customerPaid(c);
  }

  /** Hand over whatever is in stock for this customer. */
  function serveCustomer(c, fromClick) {
    if (!S || S.phase !== 'playing' || S.paused || c.done) return false;
    if (isGuest()) {
      const line = c.order.find((l) => need(l) > 0 && (S.byId[l.pid].ready > 0 || (S.byId[l.pid].merge && canMerge(S.byId[l.pid]))));
      if (!line) {
        if (fromClick) { c.el.classList.remove('nudge'); void c.el.offsetWidth; c.el.classList.add('nudge'); WR.audio.sfx.nope(); }
        return false;
      }
      ask({ a: 'cust', id: c.id });
      chefGo(c.el, 'carry', S.byId[line.pid].p.emoji);
      return true;
    }
    let gave = false;
    for (const line of c.order) {
      const st = S.byId[line.pid];
      const n = Math.min(need(line), st.ready);
      if (n > 0) { give(c, st, n); gave = true; if (c.done) break; }
    }
    // Then plate merged dishes they still need, if the ingredients are there.
    if (!c.done) {
      for (const line of c.order) {
        const st = S.byId[line.pid];
        if (!st.merge) continue;
        while (need(line) > st.ready && canMerge(st)) mergeAct(st, false);
        const n = Math.min(need(line), st.ready);
        if (n > 0) { give(c, st, n); gave = true; if (c.done) break; }
      }
    }
    if (!gave && fromClick) {
      c.el.classList.remove('nudge');
      void c.el.offsetWidth;
      c.el.classList.add('nudge');
      WR.audio.sfx.nope();
    }
    return gave;
  }

  /** Give this station's food to the most impatient customers who want it. */
  function serveFromStation(st) {
    if (!S || S.phase !== 'playing' || S.paused) return;
    if (isGuest()) {
      const wants = waitingCustomers().some((c) => !c.done && c.order.some((l) => l.pid === st.p.id && need(l) > 0));
      if (st.ready <= 0 && !(st.merge && wants && canMerge(st))) { bump(st.el, st.shelf ? 'Sold out — order cargo!' : st.merge ? 'Tap the dish to combine' : 'Nothing ready'); return; }
      if (!wants) { bump(st.el, 'Nobody wants this'); return; }
      ask({ a: 'serve', p: st.p.id });
      chefGo(st.el, 'carry', st.p.emoji);
      return;
    }
    if (st.merge && st.ready <= 0 && demandFor(st) > 0) mergeAct(st, true);
    if (st.ready <= 0) { if (!(st.merge && demandFor(st) > 0)) bump(st.el, st.shelf ? 'Sold out — order cargo!' : st.merge ? 'Tap the dish to combine' : 'Nothing ready'); return; }
    const wanting = waitingCustomers()
      .filter((c) => !c.done && c.order.some((l) => l.pid === st.p.id && need(l) > 0))
      .sort((a, b) => a.patience / a.max - b.patience / b.max);
    if (!wanting.length) { bump(st.el, 'Nobody wants this'); return; }
    for (const c of wanting) {
      const line = c.order.find((l) => l.pid === st.p.id);
      if (st.merge) while (st.ready < need(line) && canMerge(st)) mergeAct(st, false);
      if (st.ready <= 0) break;
      give(c, st, Math.min(need(line), st.ready));
    }
  }

  function serveMostUrgent() {
    if (!S || S.phase !== 'playing' || S.paused) return;
    if (isGuest()) { ask({ a: 'urgent' }); return; }
    const list = waitingCustomers().filter((c) => !c.done).sort((a, b) => a.patience / a.max - b.patience / b.max);
    for (const c of list) if (serveCustomer(c, false)) return;
    WR.audio.sfx.nope();
  }

  function customerPaid(c) {
    c.done = true;
    const frac = clamp(c.patience / c.max, 0, 1);
    const base = c.order.reduce((sum, l) => sum + S.byId[l.pid].price * l.qty, 0);
    const tip = base * 0.6 * frac * S.tipMult * cleanFrac();
    S.combo++;
    S.bestCombo = Math.max(S.bestCombo, S.combo);
    const comboMult = 1 + Math.min(S.combo, 25) * 0.04;
    const total = Math.max(1, Math.round((base + tip) * comboMult * (c.vip ? 2.5 : 1) * (S.rush ? 1.5 : 1) * S.payMult * (S.bloggerLeft > 0 ? 3 : 1) * (eventOn('happy') ? 2 : 1) * (c.borong ? WR.BORONG.pay : 1) * ((c.sp && c.sp.pay) || 1) * (c.sp && c.sp.effect === 'combo' ? Math.min(3, 1 + S.combo * 0.1) : 1) * (S.partyT > 0 ? 1.25 : 1)));
    if (S.bloggerLeft > 0) S.bloggerLeft--;
    if (c.sp) specialPaid(c, frac);
    if (c.sp) sticker('cust:' + c.sp.id);
    if (c.vip) sticker('cust:vip');
    if (c.borong) sticker('cust:borong');
    S.coins += total;
    S.served++;
    if (S.net) {
      const who = actor || S.net.me;
      const t = S.team[who] || (S.team[who] = { served: 0, coins: 0 });
      t.served++;
      t.coins += total;
    }
    fxOut('pay', c.id, total, Math.round(frac * 100));
    if (c.vip) S.vipServed++;
    if (c.borong) {
      S.borong.served++;
      S.borong.coins += total;
      borongPop(total);
    }
    WR.audio.sfx.pay();
    if (frac > 0.6) S.stats.perfect++;
    emitStats();
    tutEvent('paid');
    const mood = frac > 0.6 ? '😍' : frac > 0.3 ? '😊' : '😅';
    c.ui.mood.textContent = mood;
    floatText(c.el, `+${total} 🪙`, 'coin', frac > 0.6 ? 'Perfect!' : frac > 0.3 ? 'Nice!' : 'Phew!');
    coinBurst(c.el, Math.min(8, 2 + Math.floor(total / 10)));
    if (S.combo >= 5 && S.combo % 5 === 0) {
      const bonus = S.combo * 2;
      S.coins += bonus;
      comboPop(S.combo, bonus);
      fxOut('combo', S.combo, bonus);
    }
    document.body.classList.toggle('fever', S.combo >= 10);
    if (S.combo === 5) setTimeout(() => tipOnce('combo', '<b>Combo x5!</b> 🔥 Every customer in a row pays a bit more (up to +100%). If someone walks out, the combo goes back to 0.', () => $('#hud-combo')), 500);
    leave(c, 'happy');
  }

  /** What a special customer does once you finish their order. */
  function specialPaid(c, frac) {
    const sp = c.sp;
    S.stats.special++;
    if (sp.effect === 'friends') {
      sayAll(c.el, '🗣️ "Ibu-ibu, ke sini!"', 'info', 'Bu RT tells her friends');
      [700, 1500].forEach((ms) => setTimeout(() => { if (S && S.phase === 'playing' && !S.closed) spawnCustomer(true, 'friend'); }, ms));
    }
    if (sp.effect === 'viral') {
      if (frac > 0.6) {
        S.bloggerLeft = Math.max(S.bloggerLeft, 3);
        announce('🤳 VIRAL!', 'Sasa posted your warung — the next 3 customers pay x3!');
        WR.audio.sfx.event();
      } else {
        sayAll(c.el, '🤳 "Lumayan…"', 'info', 'A so-so post');
      }
    }
    if (sp.id === 'critic' && frac > 0.6) sayAll(c.el, '⭐⭐⭐⭐⭐', 'coin', '"Luar biasa!"');
    if (sp.effect === 'calm') {
      // Everyone waiting calms down: +40% of their patience back.
      for (const o of waitingCustomers()) if (!o.done && o !== c) o.patience = Math.min(o.max, o.patience + o.max * 0.4);
      sayAll(c.el, '🚨 "Harap tenang!"', 'info', 'Everyone waits longer');
    }
    if (sp.effect === 'combo') sayAll(c.el, '⚡ POW!', 'coin', `Combo x${S.combo} power`);
    if (sp.effect === 'party') {
      S.partyT = WR.PARTY_SECONDS;
      S.spawnT = Math.min(S.spawnT, 0.6);
      document.body.classList.add('party');
      announce('🎤 GOYANG!', `Party time: for ${WR.PARTY_SECONDS} seconds customers come faster and pay +25%!`);
      WR.audio.sfx.event();
    }
    if (sp.effect === 'clean') {
      const n = Math.min(3, S.dirt.length);
      for (let i = 0; i < n; i++) { const d = S.dirt[0]; d.hp = 1; cleanSpot(d); }
      sayAll(c.el, '🧯 Swoosh!', 'info', n ? `Cleaned ${n} mess${n > 1 ? 'es' : ''}` : 'Already clean!');
    }
    if (sp.effect === 'wedding') {
      S.combo += 3;
      S.bestCombo = Math.max(S.bestCombo, S.combo);
      sayAll(c.el, '💍 +3 combo!', 'coin', 'Selamat menempuh hidup baru!');
      coinBurst(c.el, 8);
    }
    if (sp.effect === 'crops') {
      let got = 0;
      for (const sh of S.shelf) { const add = Math.min(3, sh.cap - sh.ready); sh.ready += add; got += add; }
      sayAll(c.el, '🌾 Fresh from the farm!', 'info', got ? `+${got} shelf goods` : 'Your shelf is full');
    }
  }

  function announce(title, sub) {
    fxOut('ann', title, sub);
    const b = $('#event-banner');
    b.innerHTML = `${title}<small>${sub}</small>`;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  function customerAngry(c) {
    c.done = true;
    S.lost++;
    fxOut('angry', c.id, S.combo);
    setTimeout(() => tipOnce('angry', 'Oh! A customer <b>walked out</b> 😤. The <b>⏳ bar</b> under each customer shows the <b>seconds</b> they will still wait: green, then yellow, then red. Serve before it runs out, or your combo resets. Cooking ahead helps!', () => $('#seats')), 700);
    if (c.sp && c.sp.effect === 'viral') {
      // A bad review keeps people away for a little while.
      S.quietT = 7;
      S.spawnT = Math.max(S.spawnT, 3);
      sayAll(c.el, '📉 Bad review!', 'bad', 'Fewer customers for a moment');
    }
    if (c.borong) { S.borong.lost++; sayAll(c.el, 'Tante Borong is upset!', 'bad', 'Hmph! 💅'); }
    if (S.combo >= 3) floatText(c.el, 'Combo lost!', 'bad');
    S.combo = 0;
    document.body.classList.remove('fever');
    c.ui.mood.textContent = '😡';
    floatText(c.el, '💢', 'bad');
    WR.audio.sfx.angry();
    const stall = $('#stall');
    stall.classList.remove('shake');
    void stall.offsetWidth;
    stall.classList.add('shake');
    leave(c, 'angry');
  }

  function leave(c, how) {
    if (c.sp && S.specials[c.sp.id]) S.specials[c.sp.id].here = false;
    const seat = c.seat;
    seat.customer = null;
    seat.freeAt = S.elapsed + (how === 'happy' ? 0.5 : 0.9);
    c.el.classList.add('leave-' + how);
    setTimeout(() => c.el.remove(), 650);
    if (!S.tutorial && Math.random() < (how === 'happy' ? Math.min(0.38, 0.18 + 0.01 * S.level) : 0.65)) {
      const i = S.seats.indexOf(seat);
      setTimeout(() => { if (S && S.phase === 'playing') addDirt('street', i); }, 500);
    }
    // A free seat after a long wait: let the next customer in quickly.
    if (S.spawnT > 1.2) S.spawnT = rand(0.5, 1.2);
  }

  // ---------------------------------------------------------------- stations
  function cook(st) {
    if (!S || S.phase !== 'playing' || S.paused) return;
    if (isGuest()) {
      // Shown here right away (the host's snapshot corrects it a moment later).
      if (!st.cooking && st.ready >= st.cap) { bump(st.el, 'Tray full!'); WR.audio.sfx.full(); return; }
      ask({ a: 'cook', p: st.p.id });
    }
    if (st.cooking) {
      // Stirring speeds things up.
      st.progress = Math.min(0.999, st.progress + 0.07 * (S.stirMult || 1));
      WR.audio.sfx.stir();
      chefGo(st.el, 'cook');
      st.el.classList.remove('stir');
      void st.el.offsetWidth;
      st.el.classList.add('stir');
      return;
    }
    if (st.ready >= st.cap) { bump(st.el, 'Tray full!'); WR.audio.sfx.full(); return; }
    st.cooking = true;
    st.progress = 0;
    chefGo(st.el, 'cook');
    tutEvent('cookStart');
    WR.audio.sfx.cook();
    WR.audio.sfx.sizzle();
  }

  function finishCooking(st) {
    st.cooking = false;
    st.progress = 0;
    st.ready = Math.min(st.cap, st.ready + st.p.batch);
    WR.audio.sfx.ready();
    S.stats.cooked += st.p.batch;
    sticker('food:' + st.p.id); // your own dishes aren't in the album, so they're ignored
    emitStats();
    tutEvent('cooked');
    if (!S.tutorial && Math.random() < 0.08) addDirt('counter');
    st.el.classList.remove('done-pop');
    void st.el.offsetWidth;
    st.el.classList.add('done-pop');
  }

  function demandFor(st) {
    let n = 0;
    for (const c of waitingCustomers()) {
      if (c.done) continue;
      for (const l of c.order) if (l.pid === st.p.id) n += need(l);
    }
    if (!st.merge) {
      for (const m of S.merges) {
        if (m.a === st || m.b === st) n += Math.max(0, demandFor(m) - m.ready);
      }
    }
    return n;
  }

  function helperAct() {
    let best = null;
    let bestGap = 0;
    for (const st of S.stations) {
      if (st.cooking || st.ready >= st.cap) continue;
      const gap = demandFor(st) - st.ready;
      if (gap > bestGap) { bestGap = gap; best = st; }
    }
    if (best) {
      best.cooking = true;
      best.progress = 0;
      best.el.classList.remove('helped');
      void best.el.offsetWidth;
      best.el.classList.add('helped');
    }
  }

  // ---------------------------------------------------------------- stuck hint
  // Food is ready and someone wants it, but nobody has been served yet: after 5 s,
  // point at the glowing tray (or shelf item) with a short hint.
  function stuckTarget() {
    for (const st of S.stations) if (st.ready > 0 && demandFor(st) > 0) return { el: st.ui.serve, text: "Food's ready! Tap the glowing tray or the customer." };
    for (const sh of S.shelf) if (sh.ready > 0 && demandFor(sh) > 0) return { el: sh.ui.serve, text: 'Tap the glowing shelf item to serve!' };
    return null;
  }

  function updateStuck(dt) {
    if (S.served > (S.servedBase || 0)) { if (S.stuckEl) hideStuck(); return; } // the tutorial's customer doesn't count
    const t = stuckTarget();
    if (!t) { S.stuckT = 0; if (S.stuckEl) hideStuck(); return; }
    S.stuckT = (S.stuckT || 0) + dt;
    if (S.stuckT < 5) return;
    if (!S.stuckEl) {
      const el = document.createElement('div');
      el.className = 'stuck-hint';
      el.innerHTML = '<span class="sh-arrow">👇</span><span class="sh-text"></span>';
      $('#fx').appendChild(el);
      S.stuckEl = el;
      WR.audio.sfx.click();
    }
    const txt = S.stuckEl.querySelector('.sh-text');
    if (txt.dataset.src !== t.text) { txt.dataset.src = t.text; txt.textContent = t.text; }
    const r = t.el.getBoundingClientRect();
    S.stuckEl.style.left = r.left + r.width / 2 + 'px';
    S.stuckEl.style.top = r.top + 'px';
  }

  function hideStuck() {
    if (S && S.stuckEl) { S.stuckEl.remove(); S.stuckEl = null; }
    document.querySelectorAll('.stuck-hint').forEach((el) => el.remove());
  }

  function rushOn() {
    S.rush = true;
    document.body.classList.add('rush');
    const b = $('#rush-banner');
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
    WR.audio.sfx.rush();
    WR.audio.setTempo(1.35);
    setTimeout(() => tipOnce('rush', `<b>RUSH HOUR!</b> 🔥 The last ${WR.CONFIG.rushSeconds} seconds: more customers come and everyone pays <b>x1.5</b>. Go go go!`, () => $('#timer')), 1200);
  }

  // ---------------------------------------------------------------- loop
  function update(dt) {
    if (S.tutorial) { updateTutorial(dt); return; }
    S.elapsed += dt;
    S.time -= dt;
    updateStuck(dt);

    if (!S.rush && S.time <= WR.CONFIG.rushSeconds) rushOn();

    const secs = Math.ceil(S.time);
    if (secs !== S.lastTick) {
      S.lastTick = secs;
      if (secs <= 10 && secs > 0) WR.audio.sfx.tick();
    }

    if (S.time <= 0) { S.time = 0; endRound(); return; }

    for (const st of S.stations) {
      if (st.cooking) {
        st.progress += (dt / st.dur) * (eventOn('outage') ? 0.6 : 1);
        if (st.progress >= 1) finishCooking(st);
      }
    }

    updateRace();
    updateEvents(dt);

    for (const sh of S.shelf) {
      if (sh.truck > 0) {
        sh.truck -= dt;
        if (sh.truck <= 0) deliverCargo(sh);
      }
    }

    if (S.deepClean) updateDeepClean(dt);

    S.spawnT -= dt * (S.partyT > 0 ? 1.4 : 1);
    if (S.quietT > 0) S.quietT -= dt;
    if (S.partyT > 0) {
      S.partyT -= dt;
      if (S.partyT <= 0) document.body.classList.remove('party');
    }
    if (S.closed) {
      S.spawnT = Math.max(S.spawnT, 0.6);
    } else if (S.spawnT <= 0) {
      if (spawnCustomer()) {
        const progress = S.elapsed / WR.CONFIG.roundSeconds;
        const base = 2.9 - 1.2 * progress; // 2.9s -> 1.7s over the round
        S.spawnT = base * S.spawnMult * (S.rush ? 0.6 : 1) * rand(0.75, 1.25) * (eventOn('festival') ? 0.5 : eventOn('rain') ? 1.6 : 1) * (S.quietT > 0 ? 2 : 1);
      } else {
        S.spawnT = 0.15; // no seat free yet, try again shortly
      }
    }

    // Tante Borong arrives at her time, as soon as a seat is free and you're open.
    if (S.borongAt.length && S.elapsed >= S.borongAt[0] && !S.closed && spawnCustomer(false, 'borong')) S.borongAt.shift();

    for (const c of waitingCustomers()) {
      if (c.done) continue;
      c.patience -= dt;
      if (c.patience <= 0) customerAngry(c);
    }

    if (S.helperLvl) {
      S.helperT -= dt;
      if (S.helperT <= 0) {
        S.helperT = WR.HELPER_INTERVAL[S.helperLvl];
        helperAct();
      }
    }
    if (S.net) netTick(dt);
  }

  // ---------------------------------------------------------------- online: sending
  function netTick(dt) {
    netT -= dt;
    if (netT > 0) return;
    const room = S.net.room;
    if (isVersus()) {
      netT = 0.5;
      room.toAll({ t: 'vs', score: vsScore(), served: S.served, combo: S.combo });
      return;
    }
    // Co-op host: what everyone should see. Slower when a guest is on the relay.
    const relay = S.net.players.some((p) => p.id !== S.net.me && room.linkState(p.id) !== 'p2p');
    netT = relay ? 0.2 : 0.125;
    room.toAll(snapshot());
    S.fxq = [];
  }

  const r1 = (v) => Math.round(v * 10) / 10;
  function snapshot() {
    S.snapQ = (S.snapQ || 0) + 1;
    return {
      t: 's',
      q: S.snapQ,
      tm: r1(S.time),
      el: r1(S.elapsed),
      co: S.coins,
      sp: S.spent,
      sv: S.served,
      cb: S.combo,
      ru: S.rush ? 1 : 0,
      cl: S.closed ? 1 : 0,
      dc: Math.ceil(S.deepClean || 0),
      pa: S.partyT > 0 ? 1 : 0,
      ev: S.event ? [S.event.def.id, r1(S.event.left)] : 0,
      st: S.stations.map((s) => [s.ready, s.cooking ? Math.round(s.progress * 1000) : -1]),
      sh: S.shelf.map((s) => [s.ready, Math.round(s.truck * 10)]),
      mg: S.merges.map((m) => m.ready),
      cu: S.seats.map((seat) => {
        const c = seat.customer;
        if (!c || c.done) return 0;
        return [c.id, c.face, c.name, (c.vip ? 1 : 0) | (c.borong ? 2 : 0) | (c.friend ? 4 : 0), c.sp ? c.sp.id : '', c.order.map((l) => [l.pid, l.qty, l.got]), Math.round(c.patience * 10), Math.round(c.max * 10)];
      }),
      di: S.dirt.map((d) => [d.id, d.zone === 'street' ? 's' : 'c', r1(d.x), r1(d.y), d.kind[0], d.e, d.hp, d.r]),
      tw: Object.fromEntries(Object.entries(S.team).map(([k, v]) => [k, v.served])),
      fx: S.fxq,
    };
  }

  // ---------------------------------------------------------------- online: receiving
  function onNet(from, m) {
    if (!S || !S.net || !m) return;
    if (m.t === 'vs' && isVersus()) {
      S.rival = { score: Math.max(0, Number(m.score) || 0), served: Math.max(0, Number(m.served) || 0), combo: Number(m.combo) || 0 };
    } else if (m.t === 'chef' && S.net.mode === 'coop') {
      if (m.who !== from && !(isGuest() && from === S.net.room.hostId)) return; // only your own chef, or the host passing one on
      if (m.who === S.net.me) return;
      chefGo(fromSpec(m.spec), m.mode, String(m.emoji || '').slice(0, 8), m.who);
      if (isCoopHost()) for (const p of S.net.players) if (p.id !== S.net.me && p.id !== from) S.net.room.send(p.id, m);
    } else if (m.t === 'act' && isCoopHost()) {
      remoteAct(from, m);
    } else if (m.t === 's' && isGuest() && from === S.net.room.hostId) {
      applySnap(m);
    }
  }

  /** Co-op host: a guest tapped something. Do it as if you did, but it's their chef that walks. */
  function remoteAct(from, m) {
    if (S.phase !== 'playing' && !(S.phase === 'clean')) return;
    actor = from;
    muteChef = true;
    try {
      const st = typeof m.p === 'string' ? S.byId[m.p] : null;
      if (m.a === 'cook' && st && !st.merge && !st.shelf) cook(st);
      else if (m.a === 'serve' && st) serveFromStation(st);
      else if (m.a === 'cust') { const c = findCust(Number(m.id)); if (c && !c.done) serveCustomer(c, false); }
      else if (m.a === 'urgent') serveMostUrgent();
      else if (m.a === 'cargo' && st && st.shelf) orderCargo(st);
      else if (m.a === 'merge' && st && st.merge) mergeAct(st, false);
      else if (m.a === 'clean') { const d = S.dirt.find((x) => x.id === Number(m.id)); if (d) cleanSpot(d); }
      else if (m.a === 'close') setClosed(!!m.v);
      else if (m.a === 'deep') startDeepClean();
    } catch (e) { console.warn('remote act', e); }
    actor = null;
    muteChef = false;
  }

  const KINDS = { t: 'trash', p: 'puddle', s: 'spill' };
  /** Co-op guest: show the host's day. */
  function applySnap(m) {
    if (S.phase === 'over' || !(m.q > (S.snapQ || 0))) return;
    S.snapQ = m.q;
    (Array.isArray(m.fx) ? m.fx : []).forEach((f) => { try { playFx(f); } catch (e) { console.warn('fx', e); } });
    S.time = Number(m.tm) || 0;
    S.elapsed = Number(m.el) || 0;
    S.coins = Number(m.co) || 0;
    S.spent = Number(m.sp) || 0;
    S.served = Number(m.sv) || 0;
    if (m.cb !== S.combo) { S.combo = Number(m.cb) || 0; document.body.classList.toggle('fever', S.combo >= 10); }
    S.bestCombo = Math.max(S.bestCombo, S.combo);
    if (m.ru && !S.rush) rushOn();
    if (!!m.cl !== S.closed) { S.closed = !!m.cl; closedUi(S.closed); }
    const dc = Number(m.dc) || 0;
    if (dc !== S.view.dc) {
      S.view.dc = dc;
      $('#btn-deep-clean').disabled = dc > 0;
      $('#btn-deep-clean').textContent = dc > 0 ? `🧹 Cleaning… ${dc}s` : '🧹 Deep clean';
    }
    if (!!m.pa !== S.partyT > 0) { S.partyT = m.pa ? 1 : 0; document.body.classList.toggle('party', !!m.pa); }
    if (Array.isArray(m.ev)) {
      if (!S.event || S.event.def.id !== m.ev[0]) { const def = WR.EVENTS.find((e) => e.id === m.ev[0]); if (def) startEvent(def); }
      if (S.event) S.event.left = Number(m.ev[1]) || 0;
    } else if (S.event) endEvent();
    (m.st || []).forEach(([ready, prog], i) => {
      const st = S.stations[i];
      if (!st) return;
      if (st.cooking && prog < 0 && ready > st.ready) {
        WR.audio.sfx.ready();
        st.el.classList.remove('done-pop');
        void st.el.offsetWidth;
        st.el.classList.add('done-pop');
      }
      st.ready = Number(ready) || 0;
      st.cooking = prog >= 0;
      st.progress = prog >= 0 ? prog / 1000 : 0;
    });
    (m.sh || []).forEach(([ready, truck], i) => {
      const sh = S.shelf[i];
      if (!sh) return;
      if (sh.truck > 0 && truck <= 0 && ready > sh.ready) {
        WR.audio.sfx.ready();
        sh.el.classList.remove('done-pop');
        void sh.el.offsetWidth;
        sh.el.classList.add('done-pop');
      }
      sh.ready = Number(ready) || 0;
      sh.truck = (Number(truck) || 0) / 10;
    });
    (m.mg || []).forEach((r, i) => { if (S.merges[i]) S.merges[i].ready = Number(r) || 0; });
    (m.cu || []).forEach((e, i) => {
      const seat = S.seats[i];
      if (!seat) return;
      let c = seat.customer;
      if (c && (!e || c.id !== e[0])) { vanish(c, 'angry'); c = null; }
      if (!Array.isArray(e)) return;
      const lines = (Array.isArray(e[5]) ? e[5] : []).filter((l) => S.byId[l[0]]);
      if (!lines.length) return;
      if (!c) {
        c = {
          id: e[0], face: String(e[1] || '🙂'), name: String(e[2] || ''), vip: !!(e[3] & 1), borong: !!(e[3] & 2), friend: !!(e[3] & 4),
          sp: e[4] ? WR.SPECIALS.find((x) => x.id === e[4]) || null : null,
          order: lines.map(([pid, qty, got]) => ({ pid, qty: Number(qty) || 1, got: Number(got) || 0 })),
          patience: e[6] / 10, max: e[7] / 10, seat, view: {},
        };
        c.items = c.order.reduce((n, l) => n + l.qty, 0);
        seat.customer = c;
        mountCustomer(c);
        return;
      }
      let changed = false;
      lines.forEach((l, j) => { if (c.order[j] && c.order[j].got !== l[2]) { c.order[j].got = Number(l[2]) || 0; changed = true; } });
      if (changed) updateOrderView(c);
      c.patience = e[6] / 10;
      c.max = e[7] / 10;
    });
    // Messes: add new ones, drop cleaned ones.
    const want = new Map((m.di || []).map((d) => [d[0], d]));
    for (const d of S.dirt.slice()) if (!want.has(d.hid)) dropDirt(d);
    const now = performance.now();
    for (const [hid, a] of want) {
      if (S.gone[hid] && S.gone[hid] > now) continue;
      const d = S.dirt.find((x) => x.hid === hid);
      if (!d) {
        const nd = { hid, id: ++uid, zone: a[1] === 's' ? 'street' : 'counter', x: clamp(Number(a[2]) || 50, 0, 100), y: clamp(Number(a[3]) || 50, 0, 100), kind: KINDS[a[4]] || 'trash', e: String(a[5] || '').slice(0, 4), hp: Number(a[6]) || 1, r: Number(a[7]) || 0 };
        S.dirt.push(nd);
        drawDirt(nd, true);
      } else if (d.hp !== a[6]) {
        d.hp = Number(a[6]) || 1;
        if (d.el) d.el.classList.toggle('half', d.hp < 2 && d.kind === 'puddle');
      }
    }
    if (m.tw && typeof m.tw === 'object') S.tw = m.tw;
  }

  /** Co-op guest: a customer leaves (the host decided). */
  function vanish(c, how) {
    c.done = true;
    if (c.seat.customer === c) c.seat.customer = null;
    if (!c.el) return;
    c.el.classList.add('leave-' + how);
    const el = c.el;
    setTimeout(() => el.remove(), 650);
  }

  /** Co-op guest: play something that happened on the host's screen. */
  function playFx(f) {
    const [k, a, b, c2, d] = f;
    if (k === 'pay') {
      const c = findCust(a);
      if (!c) return;
      const frac = (Number(c2) || 0) / 100;
      c.ui.mood.textContent = frac > 0.6 ? '😍' : frac > 0.3 ? '😊' : '😅';
      floatText(c.el, `+${Number(b) || 0} 🪙`, 'coin', frac > 0.6 ? 'Perfect!' : frac > 0.3 ? 'Nice!' : 'Phew!');
      coinBurst(c.el, Math.min(8, 2 + Math.floor((Number(b) || 0) / 10)));
      WR.audio.sfx.pay();
      vanish(c, 'happy');
    } else if (k === 'angry') {
      const c = findCust(a);
      if (!c) return;
      if (b >= 3) floatText(c.el, 'Combo lost!', 'bad');
      c.ui.mood.textContent = '😡';
      floatText(c.el, '💢', 'bad');
      WR.audio.sfx.angry();
      const stall = $('#stall');
      stall.classList.remove('shake');
      void stall.offsetWidth;
      stall.classList.add('shake');
      vanish(c, 'angry');
    } else if (k === 'give') {
      const st = S.byId[a];
      const c = findCust(b);
      if (st && c) { flyItem(st, c); WR.audio.sfx.give(); }
    } else if (k === 'combo') {
      comboPop(Number(a) || 0, Number(b) || 0);
    } else if (k === 'borong') {
      borongPop(Number(a) || 0);
    } else if (k === 'ann') {
      const el = $('#event-banner');
      el.innerHTML = `${escH(a)}<small>${escH(b)}</small>`;
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
      WR.audio.sfx.event();
    } else if (k === 'f') {
      const el = fromSpec(a);
      if (el) floatText(el, String(b || ''), /^[\w-]*$/.test(c2) ? c2 : '', String(d || ''));
    }
  }

  /** Co-op guest: tick the clocks between snapshots so bars move smoothly. */
  function mirrorTick(dt) {
    S.elapsed += dt;
    S.time = Math.max(0, S.time - dt);
    const secs = Math.ceil(S.time);
    if (secs !== S.lastTick) {
      S.lastTick = secs;
      if (secs <= 10 && secs > 0) WR.audio.sfx.tick();
    }
    for (const st of S.stations) if (st.cooking) st.progress = Math.min(0.999, st.progress + (dt / st.dur) * (eventOn('outage') ? 0.6 : 1));
    for (const sh of S.shelf) if (sh.truck > 0) sh.truck = Math.max(0.01, sh.truck - dt);
    for (const c of waitingCustomers()) if (!c.done) c.patience = Math.max(0, c.patience - dt);
    if (S.event) {
      S.event.left = Math.max(0, S.event.left - dt);
      $('#event-chip').querySelector('b').textContent = Math.ceil(S.event.left) + 's';
    }
    updateRace();
  }

  // ---------------------------------------------------------------- online: the bar above the warung
  function renderNetBar() {
    const bar = $('#netbar');
    bar.innerHTML = '';
    bar.hidden = !S.net;
    bar.className = 'netbar' + (S.net ? ' ' + S.net.mode : '');
    if (!S.net) return;
    const side = (p, cls) => {
      const el = document.createElement('div');
      el.className = 'vs-side ' + cls;
      el.innerHTML = '<span class="vs-face"></span><span class="vs-txt"><b class="vs-name"></b><small class="vs-served"></small></span><b class="vs-coins">🪙 <span></span></b>';
      el.querySelector('.vs-face').textContent = String(p.face || '🧑🏽').slice(0, 8);
      el.querySelector('.vs-name').textContent = String(p.name || '').slice(0, 14);
      return el;
    };
    if (S.net.mode === 'versus') {
      const me = S.net.players.find((p) => p.id === S.net.me) || {};
      const them = S.net.players.find((p) => p.id !== S.net.me) || {};
      bar.appendChild(side(me, 'me'));
      const mid = document.createElement('div');
      mid.className = 'vs-mid';
      mid.innerHTML = '<b>VS</b><span class="vs-tug"><i></i></span>';
      bar.appendChild(mid);
      bar.appendChild(side(them, 'them'));
    } else {
      const lab = document.createElement('span');
      lab.className = 'team-label';
      lab.textContent = '🤝 Co-op';
      bar.appendChild(lab);
      for (const p of S.net.players) {
        const el = document.createElement('span');
        el.className = 'team-chip' + (p.id === S.net.me ? ' me' : '');
        el.dataset.who = p.id;
        el.innerHTML = '<span class="tc-face"></span><b class="tc-name"></b><i class="tc-n">0</i>';
        el.querySelector('.tc-face').textContent = String(p.face || '🧑🏽').slice(0, 8);
        el.querySelector('.tc-name').textContent = String(p.name || '').slice(0, 12);
        bar.appendChild(el);
      }
    }
  }

  function renderNet() {
    const v = S.view;
    const bar = $('#netbar');
    if (S.net.mode === 'versus') {
      const me = vsScore();
      const them = S.rival ? S.rival.score : 0;
      const key = `${me}|${them}|${S.served}|${S.rival ? S.rival.served : 0}`;
      if (v.vs === key) return;
      v.vs = key;
      const [a, b] = bar.querySelectorAll('.vs-side');
      a.querySelector('.vs-coins span').textContent = me;
      a.querySelector('.vs-served').textContent = `👥 ${S.served}`;
      b.querySelector('.vs-coins span').textContent = them;
      b.querySelector('.vs-served').textContent = `👥 ${S.rival ? S.rival.served : 0}`;
      a.classList.toggle('lead', me > them);
      b.classList.toggle('lead', them > me);
      bar.querySelector('.vs-tug i').style.transform = `scaleX(${me + them > 0 ? me / (me + them) : 0.5})`;
      return;
    }
    const counts = isGuest() ? S.tw : Object.fromEntries(Object.entries(S.team).map(([k, x]) => [k, x.served]));
    const key = JSON.stringify(counts);
    if (v.tw === key) return;
    v.tw = key;
    bar.querySelectorAll('.team-chip').forEach((el) => { el.querySelector('.tc-n').textContent = counts[el.dataset.who] || 0; });
  }

  function setText(el, cache, key, val) {
    if (cache[key] !== val) { cache[key] = val; el.textContent = val; }
  }

  function render() {
    const v = S.view;
    const t = Math.max(0, S.time);
    const mm = Math.floor(Math.ceil(t) / 60);
    const ss = String(Math.ceil(t) % 60).padStart(2, '0');
    setText($('#hud-time'), v, 'time', `${mm}:${ss}`);
    $('#timer-fill').style.transform = `scaleX(${t / WR.CONFIG.roundSeconds})`;
    $('#timer').classList.toggle('low', t <= 10);
    setText($('#hud-served'), v, 'served', String(S.served));
    setText($('#hud-coins'), v, 'coins', String(wallet()));
    setText($('#hud-combo-n'), v, 'combo', 'x' + S.combo);
    $('#hud-combo').classList.toggle('hot', S.combo >= 5);
    $('#hud-combo').classList.toggle('on', S.combo >= 2);
    renderClean();
    renderStars();
    if (S.net) renderNet();
    if (S.tutorial) placeSpot();

    for (const st of S.stations) {
      const sv = st.view;
      st.ui.ring.style.setProperty('--p', st.cooking ? st.progress : 0);
      const state = st.cooking ? 'cooking' : st.ready >= st.cap ? 'full' : 'idle';
      if (sv.state !== state) {
        sv.state = state;
        st.el.classList.toggle('cooking', state === 'cooking');
        st.el.classList.toggle('full', state === 'full');
        st.ui.hint.textContent = state === 'cooking' ? 'Tap to stir!' : state === 'full' ? 'Tray full' : 'Tap to cook';
      }
      const want = demandFor(st);
      const trayTxt = st.ready > 0 ? `${st.p.emoji}×${st.ready}` : 'empty';
      setText(st.ui.tray, sv, 'tray', trayTxt);
      setText(st.ui.want, sv, 'want', want > 0 ? `${want} wanted` : '');
      const canServe = st.ready > 0 && want > 0;
      if (sv.canServe !== canServe) { sv.canServe = canServe; st.ui.serve.classList.toggle('glow', canServe); }
      const hasFood = st.ready > 0;
      if (sv.hasFood !== hasFood) { sv.hasFood = hasFood; st.el.classList.toggle('has-food', hasFood); }
      const needCook = want > st.ready && !st.cooking;
      if (sv.needCook !== needCook) { sv.needCook = needCook; st.el.classList.toggle('needed', needCook); }
    }

    renderRaceFrame();
    const money = wallet();
    for (const sh of S.shelf) {
      const sv = sh.view;
      const want = demandFor(sh);
      setText(sh.ui.stock, sv, 'stock', sh.ready > 0 ? `${sh.ready}/${sh.cap}` : 'SOLD OUT');
      setText(sh.ui.want, sv, 'want', want > 0 ? `${want} wanted` : '');
      const state = sh.truck > 0 ? 'truck' : sh.ready >= sh.cap ? 'full' : money < sh.crate ? 'poor' : 'ok';
      if (sv.state !== state) {
        sv.state = state;
        sh.el.classList.toggle('delivering', state === 'truck');
        sh.ui.cargo.classList.toggle('cant', state === 'full' || state === 'poor');
        sh.ui.label.textContent = state === 'truck' ? '🚚 on the way' : state === 'full' ? '📦 full' : `📦 +${WR.CRATE_SIZE}`;
      }
      sh.ui.bar.style.transform = `scaleX(${sh.truck > 0 ? 1 - sh.truck / sh.truckDur : 0})`;
      const empty = sh.ready === 0;
      if (sv.empty !== empty) { sv.empty = empty; sh.el.classList.toggle('empty', empty); }
      const canServe = sh.ready > 0 && want > 0;
      if (sv.canServe !== canServe) { sv.canServe = canServe; sh.ui.serve.classList.toggle('glow', canServe); }
      const restock = want > sh.ready && sh.truck <= 0 && state === 'ok';
      if (sv.restock !== restock) { sv.restock = restock; sh.el.classList.toggle('needed', restock); }
    }

    for (const m of S.merges) {
      const mv = m.view;
      const want = demandFor(m);
      setText(m.ui.tray, mv, 'tray', m.ready > 0 ? `${m.p.emoji}×${m.ready}` : 'empty');
      setText(m.ui.want, mv, 'want', want > 0 ? `${want} wanted` : '');
      const can = canMerge(m);
      if (mv.can !== can) { mv.can = can; m.el.classList.toggle('can', can); }
      const ha = m.a.ready > 0;
      const hb = m.b.ready > 0;
      if (mv.ha !== ha) { mv.ha = ha; m.ui.ina.classList.toggle('have', ha); }
      if (mv.hb !== hb) { mv.hb = hb; m.ui.inb.classList.toggle('have', hb); }
      const canServe = want > 0 && (m.ready > 0 || can);
      if (mv.canServe !== canServe) { mv.canServe = canServe; m.ui.serve.classList.toggle('glow', canServe); }
      const needed = want > m.ready;
      if (mv.needed !== needed) { mv.needed = needed; m.el.classList.toggle('needed', needed); }
    }

    for (const c of waitingCustomers()) {
      if (c.done) continue;
      const frac = clamp(c.patience / c.max, 0, 1);
      c.ui.bar.style.transform = `scaleX(${frac})`;
      const secs = c.max >= 999 ? '' : `${Math.max(0, Math.ceil(c.patience))}s`;
      if (c.view.secs !== secs) { c.view.secs = secs; c.ui.secs.textContent = secs; }
      const mood = frac > 0.6 ? '😊' : frac > 0.3 ? '😐' : '😠';
      const level = frac > 0.6 ? 'ok' : frac > 0.3 ? 'meh' : 'bad';
      if (c.view.level !== level) {
        c.view.level = level;
        c.ui.mood.textContent = mood;
        c.el.dataset.level = level;
      }
      // Highlight items that can be handed over right now.
      c.order.forEach((l, i) => {
        const st = S.byId[l.pid];
        const ok = need(l) > 0 && (st.ready > 0 || (st.merge && canMerge(st)));
        if (c.view['i' + i] !== ok) { c.view['i' + i] = ok; c.ui.items[i].classList.toggle('avail', ok); }
      });
    }
  }

  function renderStars() {
    const n = S.starT.filter((t) => S.served >= t).length;
    const v = S.view;
    if (v.starsKey !== n + ':' + S.served) {
      v.starsKey = n + ':' + S.served;
      $$('#hud-stars i').forEach((el, i) => el.classList.toggle('on', i < n));
      const next = S.starT[n];
      $('#hud-star-next').textContent = next ? `${S.served}/${next}` : '★MAX';
    }
    if (n > S.stars) {
      S.stars = n;
      if (S.phase === 'playing') {
        floatText($('#hud-stars'), n === 3 ? '⭐⭐⭐ Max stars!' : `⭐ Star ${n}!`, 'race');
        WR.audio.sfx.record();
        const p = $('#hud-stars');
        p.classList.remove('pulse');
        void p.offsetWidth;
        p.classList.add('pulse');
      }
    }
  }

  /** Live numbers for missions. */
  function liveStats() {
    return {
      served: S.served, combo: S.bestCombo, coins: S.coins, vip: S.vipServed, borong: S.borong.served,
      ...S.stats,
    };
  }
  function emitStats() {
    if (S && !S.tutorial && S.phase === 'playing' && hooks.onStat) hooks.onStat(liveStats());
  }

  function renderClean() {
    const pct = Math.round(cleanliness());
    const v = S.view;
    if (v.clean === pct) return;
    v.clean = pct;
    $('#hud-clean-n').textContent = pct + '%';
    $('#clean-pct').textContent = '✨ ' + pct + '%';
    const lvl = pct >= 80 ? 'good' : pct >= 50 ? 'meh' : 'bad';
    $('#hud-clean').dataset.level = lvl;
    $('#stall').dataset.dirty = lvl;
  }

  function loop(ts) {
    if (!S) return;
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
    lastTs = ts;
    if (S.phase === 'playing' && !S.paused && !S.tipPause) { if (isGuest()) mirrorTick(dt); else update(dt); }
    else if (S.phase === 'clean' && S.deepClean) updateDeepClean(dt);
    if (S) render();
    if (S && S.phase !== 'over' && S.phase !== 'idle') rafId = requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- fx
  function centerOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function floatText(anchor, text, cls, sub) {
    const p = centerOf(anchor);
    const el = document.createElement('div');
    el.className = 'float ' + (cls || '');
    el.innerHTML = `<b></b>${sub ? '<small></small>' : ''}`;
    el.querySelector('b').textContent = text;
    if (sub) el.querySelector('small').textContent = sub;
    el.style.left = p.x + 'px';
    el.style.top = p.y - 30 + 'px';
    $('#fx').appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  function bump(el, msg) {
    if (actor || !el) return; // a co-op friend's mistake shows on their own screen
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
    if (msg) floatText(el, msg, 'info');
  }

  function flyItem(st, c) {
    const a = centerOf(st.el.querySelector('.st-emoji'));
    const b = centerOf(c.el.querySelector('.bubble'));
    const el = document.createElement('div');
    el.className = 'fly';
    el.textContent = st.p.emoji;
    $('#fx').appendChild(el);
    const anim = el.animate(
      [
        { transform: `translate(${a.x}px, ${a.y}px) scale(1)` },
        { transform: `translate(${(a.x + b.x) / 2}px, ${Math.min(a.y, b.y) - 60}px) scale(1.4)` },
        { transform: `translate(${b.x}px, ${b.y}px) scale(0.6)`, opacity: 0.2 },
      ],
      { duration: 380, easing: 'ease-in-out' }
    );
    anim.onfinish = () => el.remove();
  }

  function coinBurst(anchor, n) {
    if (document.body.classList.contains('calm')) n = Math.min(n, 2);
    const a = centerOf(anchor);
    const b = centerOf($('#hud-coins-pill'));
    for (let i = 0; i < n; i++) {
      const el = document.createElement('div');
      el.className = 'fly coin';
      el.textContent = '🪙';
      $('#fx').appendChild(el);
      const mx = a.x + rand(-70, 70);
      const my = a.y + rand(-90, -30);
      const anim = el.animate(
        [
          { transform: `translate(${a.x}px, ${a.y}px) scale(0.6)` },
          { transform: `translate(${mx}px, ${my}px) scale(1.1)`, offset: 0.35 },
          { transform: `translate(${b.x}px, ${b.y}px) scale(0.5)`, opacity: 0.4 },
        ],
        { duration: 750 + i * 40, easing: 'cubic-bezier(.3,.7,.4,1)' }
      );
      anim.onfinish = () => {
        el.remove();
        if (i === n - 1) {
          const pill = $('#hud-coins-pill');
          pill.classList.remove('pulse');
          void pill.offsetWidth;
          pill.classList.add('pulse');
        }
      };
    }
  }

  function borongPop(total) {
    fxOut('borong', total);
    const el = document.createElement('div');
    el.className = 'combo-pop borong-pop';
    el.innerHTML = `<b>🛍️ BORONG!</b><small>Tante Borong paid 🪙${total}</small>`;
    $('#fx').appendChild(el);
    WR.audio.sfx.record();
    setTimeout(() => el.remove(), 1600);
  }

  // ---------------------------------------------------------------- stickers
  /** First time today you do something that's not in your album yet: a new sticker. */
  function sticker(key) {
    if (!S || S.net || !WR.Collect || !WR.Collect.isKey(key) || S.album.has(key)) return;
    S.album.add(key);
    S.newStickers.push(key);
    if (S.tutorial) return; // collected quietly; it shows on the results screen
    S.stickerQ.push(key);
    if (S.stickerQ.length === 1) stickerPop();
  }
  function stickerPop() {
    if (!S || !S.stickerQ.length) return;
    const key = S.stickerQ[0];
    const [pg, id] = key.split(':');
    const page = WR.ALBUM_PAGES.find((x) => x.id === pg);
    const it = page && page.items().find((x) => x.id === id);
    if (it) {
      const el = document.createElement('div');
      el.className = 'sticker-pop';
      el.innerHTML = `<span class="sp-e">${it.icon}</span><span class="sp-t"><b>New sticker!</b><small>${it.name}</small></span>`;
      $('#fx').appendChild(el);
      WR.audio.sfx.sticker();
      setTimeout(() => el.remove(), 2300);
      setTimeout(() => tipOnce('sticker', 'You found a <b>new sticker</b> 📖! Every new food, customer and event gives you one, and <b>coins</b> after the day. Collect them all in the <b>📖 Album</b>, at your warung.', () => $('.sticker-pop')), 600);
    }
    setTimeout(() => {
      if (!S) return;
      S.stickerQ.shift();
      stickerPop();
    }, it ? 1400 : 0);
  }

  // Combo milestones get louder the longer you keep it going.
  const COMBO_WORDS = ['Mantap!', 'Hebat!', 'Luar Biasa!', 'Super!', 'LEGENDA!'];
  function comboPop(n, bonus) {
    const el = document.createElement('div');
    const tier = Math.min(COMBO_WORDS.length - 1, Math.floor(n / 5) - 1);
    el.className = 'combo-pop t' + tier;
    el.innerHTML = `<em data-noi18n>${COMBO_WORDS[tier]}</em><b>${n} COMBO!</b><small>+${Math.min(n, 25) * 4}% coins · +${bonus} 🪙 bonus</small>`;
    $('#fx').appendChild(el);
    WR.audio.sfx.record();
    setTimeout(() => el.remove(), 1300);
  }

  // ---------------------------------------------------------------- first-day tutorial
  const $$ = (q) => [...document.querySelectorAll(q)];
  const stEl = (id, part) => { const st = S.byId[id]; return st && st.el && st.el.querySelector(part); };
  const tutCustomer = () => waitingCustomers().find((c) => !c.done);
  const firstShelf = () => S.shelf[0];

  // ---------------------------------------------------------------- first-time tips
  // The first time something new shows up, Mbok Darmi stops the clock and explains it.
  function tipOnce(id, text, target) {
    if (!S || S.net || !WR.Coach || S.tutorial || S.phase !== 'playing' || WR.Coach.seen(id)) return false;
    if (S.tipPause || (S.lastTipAt != null && S.elapsed - S.lastTipAt < 7)) return false; // one at a time; the rest come later
    const shown = WR.Coach.show(id, [{ text, target, scroll: true }], () => {
      if (!S) return;
      S.tipPause = false;
      lastTs = performance.now();
    });
    if (shown) { S.tipPause = true; S.lastTipAt = S.elapsed; }
    return shown;
  }

  function dayStartTips() {
    if (!S || S.tutorial) return;
    if (S.merges.length && tipOnce('merge', `New: the <b>Meja Racik</b> 🍽️! Some customers want a <b>merged dish</b>, like ${S.merges[0].a.p.emoji}+${S.merges[0].b.p.emoji} → ${S.merges[0].p.emoji} ${S.merges[0].p.name}. Make both foods, then <b>tap the dish</b> to combine them, and serve it. Merged dishes pay a lot more!`, () => $('#merges'))) return;
    if (S.helperLvl && tipOnce('helper', 'Your <b>Little Helper 🧒</b> is here! Every few seconds they cook the food customers are waiting for. You can still cook too.', () => S.stations[0] && S.stations[0].el)) return;
    const tools = WR.FURNITURE.filter((f) => f.kind === 'tool' && (S.decorIds || []).includes(f.id));
    if (tools.length && tipOnce('tools', `Your tools are working: ${tools.map((f) => `${f.emoji} ${f.desc.toLowerCase()}`).join(', ')}. Tools only work while they're placed in your warung.`, () => $('#decor'))) return;
  }

  const SPECIAL_TIPS = {
    opa: 'This is <b>Opa Sabar</b> 👴🏽. He is very patient and waits a long time. Serve the people in a hurry first!',
    kids: 'School kids 🧒🏻 are <b>in a hurry</b>! Their patience bar runs out fast, but they pay extra. Serve them quickly.',
    kuli: '<b>Pak Kuli</b> 👷🏽‍♂️ is super hungry: he wants a <b>big pile</b> of one food. Keep that stove busy!',
    ojol: '<b>Mas Ojol</b> 🛵 has a <b>delivery order</b>: three different things for his customers. Finish it all for x1.5 coins.',
    gossip: '<b>Bu RT</b> 🧕🏻 knows everyone. Serve her and she <b>brings two friends</b> right away!',
    seleb: '<b>Selebgram Sasa</b> 🤳 posts about your warung. Serve her <b>fast</b> (green bar) and you go <b>viral</b>: the next 3 customers pay x3. If she waits too long, a bad review keeps people away for a bit!',
    critic: 'The <b>food critic</b> 🧐 always orders your <b>most expensive dish</b>. Get it to him and he pays x3!',
    mhs: 'A <b>student</b> 🧑🏻‍🎓 on a budget: one cheap thing, and they pay a bit less. But they wait very patiently!',
    polisi: '<b>Pak Polisi</b> 👮🏽 keeps everyone calm. Serve him and <b>every waiting customer</b> gets more patience!',
    hero: 'The <b>little superhero</b> 🦸🏻 loves combos: the higher your <b>combo</b> 🔥, the more they pay (up to x3)!',
    biduan: 'The <b>dangdut singer</b> 💃🏽 starts a <b>party</b> when you serve her: for 10 seconds customers come faster and pay +25%!',
    pemadam: '<b>Pak Pemadam</b> 🧑🏽‍🚒 is in a hurry, but serve him and he <b>cleans up to 3 messes</b> for you!',
    nikah: 'A <b>wedding order</b> 👰🏻! Lots of food for the guests and it pays x2.2. Finish it for <b>+3 combo</b>!',
    turis: 'A <b>tourist</b> 📷 wants to try your <b>newest food</b>, and pays x2!',
    tani: '<b>Pak Tani</b> 👨🏽‍🌾 brings fresh crops: serve him and he <b>refills your shelf</b> with 3 of each good!',
  };

  // Day 1 lesson: cook, serve, clean. One short line each; the clock waits.
  const TUTORIAL = [
    {
      enter() { spawnCustomer(true, null, [{ pid: S.stations[0].p.id, qty: 1, got: 0 }]); },
      target: () => stEl(S.stations[0].p.id, '.cook-btn'),
      text: () => `A customer wants <b>${S.stations[0].p.emoji} ${S.stations[0].p.name}</b>: tap the <b>stove</b>!`,
      done: 'cookStart',
    },
    {
      target: () => stEl(S.stations[0].p.id, '.cook-btn'),
      text: 'Cooking! Tap the stove <b>again</b> to stir it faster.',
      done: 'cooked',
    },
    {
      target: () => stEl(S.stations[0].p.id, '.serve-btn'),
      text: 'Ready! Tap the <b>tray</b> (or the customer) to serve.',
      done: 'paid',
    },
    {
      enter() { addDirt('lesson', S.seats.length % 2 ? 8 : 0); },
      target: () => (S.dirt[S.dirt.length - 1] || {}).el,
      text: 'Trash makes customers grumpy: <b>tap it</b> to clean!',
      done: 'cleaned',
    },
    {
      target: () => $('#hud-served'),
      text: 'That\'s it! Serve as many customers as you can in <b>90 seconds</b>.',
      next: "Let's go! 🚀",
    },
  ];

  function tutGo(i) {
    while (i < TUTORIAL.length && TUTORIAL[i].skip && TUTORIAL[i].skip()) i++;
    if (i >= TUTORIAL.length) { tutFinish(false); return; }
    S.tutorial = { i, wait: 0 };
    const step = TUTORIAL[i];
    if (step.enter) step.enter();
    const coach = $('#coach');
    coach.hidden = false;
    $('#coach-text').innerHTML = typeof step.text === 'function' ? step.text() : step.text;
    const nb = $('#coach-next');
    nb.hidden = !step.next;
    nb.textContent = step.next || '';
    $('#coach-steps').innerHTML = TUTORIAL.map((_, j) => `<i class="${j < i ? 'done' : j === i ? 'on' : ''}"></i>`).join('');
    coach.classList.remove('pop');
    void coach.offsetWidth;
    coach.classList.add('pop');
    WR.audio.sfx.click();
    placeSpot();
  }

  function tutEvent(name) {
    if (!S || !S.tutorial || S.tutorial.wait) return;
    const step = TUTORIAL[S.tutorial.i];
    if (step.done !== name) return;
    S.tutorial.wait = 0.55; // a beat to enjoy the result
  }

  function updateTutorial(dt) {
    // Time stands still during the lesson; only cooking and trucks move.
    for (const st of S.stations) {
      if (st.cooking) {
        st.progress += dt / st.dur;
        if (st.progress >= 1) finishCooking(st);
      }
    }
    if (S.tutorial && S.tutorial.wait) {
      S.tutorial.wait -= dt;
      if (S.tutorial.wait <= 0) tutGo(S.tutorial.i + 1);
    }
  }

  function placeSpot() {
    const spot = $('#spot');
    const step = S && S.tutorial && TUTORIAL[S.tutorial.i];
    const el = step && step.target && step.target();
    const coach = $('#coach');
    if (!el || !el.getBoundingClientRect) { spot.hidden = true; coach.classList.remove('at-top'); return; }
    const r = el.getBoundingClientRect();
    spot.hidden = false;
    const pad = 6;
    spot.style.left = r.left - pad + 'px';
    spot.style.top = r.top - pad + 'px';
    spot.style.width = r.width + pad * 2 + 'px';
    spot.style.height = r.height + pad * 2 + 'px';
    spot.classList.toggle('below', r.top < 90);
    coach.classList.toggle('at-top', r.top + r.height / 2 > window.innerHeight * 0.5);
  }

  function tutFinish(silent) {
    if (!S || !S.tutorial) return;
    S.tutorial = null;
    $('#coach').hidden = true;
    $('#spot').hidden = true;
    if (hooks.onTutorialDone) hooks.onTutorialDone();
    if (silent) return;
    // The real day starts now, with a fresh clock.
    S.servedBase = S.served;
    S.stuckT = 0;
    S.time = WR.CONFIG.roundSeconds;
    S.elapsed = 0;
    S.lastTick = Math.ceil(S.time);
    S.spawnT = 0.8;
    S.eventAt = [rand(30, 40), rand(55, 65)].filter((t) => t < WR.CONFIG.roundSeconds - 8);
    const el = $('#countdown');
    el.textContent = 'BUKA!';
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    WR.audio.sfx.go();
    WR.audio.startMusic();
    setTimeout(() => el.classList.remove('show'), 600);
  }

  $('#coach-next').addEventListener('click', () => { if (S && S.tutorial) tutGo(S.tutorial.i + 1); });
  $('#coach-skip').addEventListener('click', () => { if (S && S.tutorial) tutFinish(false); });

  // ---------------------------------------------------------------- lifecycle
  function countdown() {
    const el = $('#countdown');
    const steps = ['3', '2', '1', 'BUKA!'];
    let i = 0;
    const next = () => {
      if (!S || S.phase !== 'countdown') return;
      el.textContent = steps[i];
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
      if (i < 3) WR.audio.sfx.count(); else WR.audio.sfx.go();
      i++;
      if (i < steps.length) setTimeout(next, 700);
      else {
        S.phase = 'playing';
        WR.audio.startMusic();
        setTimeout(() => el.classList.remove('show'), 600);
        setTimeout(dayStartTips, 700);
      }
    };
    next();
  }

  function saveDirt() {
    return S.dirt.map(({ zone, x, y, kind, e, hp, r }) => ({ zone, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, kind, e, hp, r }));
  }

  function resetStallUi() {
    hideStuck();
    document.body.classList.remove('rush', 'shop-closed', 'cleaning');
    $('#sign-state').textContent = 'BUKA';
    $('#btn-toggle-shop').classList.remove('on');
  }

  function endRound() {
    if (S.tutorial) tutFinish(true);
    hideStuck();
    if (S.tipPause && WR.Coach) WR.Coach.clear();
    S.tipPause = false;
    S.phase = 'over';
    WR.audio.stopMusic();
    WR.audio.setTempo(1);
    WR.audio.sfx.end();
    document.body.classList.remove('rush', 'shop-closed', 'fever', 'party');
    S.closed = false;
    S.deepClean = 0;
    $('#btn-deep-clean').disabled = false;
    $('#btn-deep-clean').textContent = '🧹 Deep clean';
    render();
    S.shelf.forEach((sh) => { if (sh.truck > 0) deliverCargo(sh); }); // already paid for
    if (S.event) endEvent();
    updateRace();
    const result = {
      events: S.eventsSeen.slice(),
      place: S.race.place,
      racers: S.race.racers.length,
      raceLine: S.race.racers.map((r) => ({ name: r.you ? 'You' : r.name, icon: r.icon, count: Math.round(r.count), you: !!r.you })).sort((a, b) => b.count - a.count || b.you - a.you),
      shelf: Object.fromEntries(S.shelf.map((sh) => [sh.p.id, sh.ready])),
      spent: S.spent,
      served: S.served,
      coins: S.coins,
      combo: S.bestCombo,
      lost: S.lost,
      vip: S.vipServed,
      dirt: saveDirt(),
      borong: { ...S.borong },
      stats: liveStats(),
      stars: S.starT.filter((t) => S.served >= t).length,
      clean: Math.round(cleanliness()),
      stickers: S.newStickers.slice(),
    };
    if (S.net) {
      result.mode = S.net.mode;
      result.team = Object.fromEntries(Object.entries(S.team).map(([k, v]) => [k, { ...v }]));
      result.score = vsScore();
      result.rival = S.rival ? { ...S.rival } : null;
      if (isCoopHost()) {
        S.fxq = [];
        S.net.room.toAll(snapshot()); // the final numbers
        const { served, coins, spent, combo, lost, place, racers, raceLine, stars, team, events } = result;
        S.net.room.toAll({ t: 'end', r: { served, coins, spent, combo, lost, place, racers, raceLine, stars, team, events } });
      }
    }
    shutters(result);
  }

  /** The day is over: customers leave, the shutters come down. */
  function shutters(result) {
    waitingCustomers().forEach((c) => { if (!c.done && c.el) c.el.classList.add('leave-angry'); });
    const el = $('#countdown');
    el.textContent = 'TUTUP!';
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show', 'closing');
    setTimeout(() => {
      el.classList.remove('show', 'closing');
      S = null;
      if (hooks.onEnd) hooks.onEnd(result);
    }, 1400);
  }

  /** Co-op guest: the host closed the warung. */
  function endMirror(r) {
    if (!S || S.phase === 'over' || !isGuest()) return;
    S.phase = 'over';
    WR.audio.stopMusic();
    WR.audio.setTempo(1);
    WR.audio.sfx.end();
    document.body.classList.remove('rush', 'shop-closed', 'fever', 'party');
    if (S.event) endEvent();
    render();
    const n = (k) => Math.max(0, Number(r && r[k]) || 0);
    shutters({
      mode: 'coop',
      served: n('served'), coins: n('coins'), spent: n('spent'), combo: n('combo'), lost: n('lost'),
      place: n('place') || 1, racers: n('racers') || 1,
      raceLine: Array.isArray(r && r.raceLine) ? r.raceLine.slice(0, 6) : [],
      stars: n('stars'), team: (r && r.team) || {}, events: Array.isArray(r && r.events) ? r.events : [],
    });
  }

  WR.Game = {
    start(profile, h, raceInfo, opts) {
      hooks = h || {};
      cancelAnimationFrame(rafId);
      document.body.classList.remove('fever', 'party');
      S = buildState(profile, raceInfo);
      S.net = (opts && opts.net) || null;
      netT = 0;
      document.body.classList.toggle('online', !!S.net);
      renderNetBar();
      resetStallUi();
      renderStations();
      renderShelf();
      renderMerges();
      if (WR.Decor) WR.Decor.render(profile);
      renderSeats();
      renderRace();
      renderChef();
      renderDirt();
      updateRace();
      render();
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
      if (opts && opts.tutorial && !S.net) {
        S.phase = 'playing';
        setTimeout(() => { if (S && S.phase === 'playing') tutGo(0); }, 300);
      } else countdown();
    },
    get inTutorial() { return !!S && !!S.tutorial; },
    /** Draw the stall (stations + empty stools) without starting a round. */
    preview(profile) {
      if (S) return;
      S = buildState(profile, null);
      renderNetBar();
      document.body.classList.remove('online');
      resetStallUi();
      renderStations();
      renderShelf();
      renderMerges();
      if (WR.Decor) WR.Decor.render(profile);
      renderSeats();
      renderRace();
      renderChef();
      renderDirt();
      updateRace();
      render();
      S = null;
    },
    /** Clean-up mode between days: tap trash, then done(remainingDirt). */
    clean(profile, h) {
      if (S) return;
      hooks = h || {};
      S = buildState(profile, null);
      S.phase = 'clean';
      resetStallUi();
      document.body.classList.add('cleaning');
      renderStations();
      renderShelf();
      renderMerges();
      if (WR.Decor) WR.Decor.render(profile);
      renderSeats();
      renderRace();
      renderChef();
      renderDirt();
      updateRace();
      render();
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
    },
    finishClean() {
      if (!S || S.phase !== 'clean') return null;
      const dirt = saveDirt();
      cancelAnimationFrame(rafId);
      S.phase = 'idle';
      S = null;
      document.body.classList.remove('cleaning');
      return dirt;
    },
    deepClean() { startDeepClean(); },
    get closed() { return !!S && S.closed; },
    setClosed(v) { setClosed(v); },
    toggleClosed() { if (S) setClosed(!S.closed); },
    get running() { return !!S && (S.phase === 'countdown' || S.phase === 'playing'); },
    get cleaning() { return !!S && S.phase === 'clean'; },
    get paused() { return !!S && S.paused; },
    pause() {
      if (!S || S.phase !== 'playing' || S.paused || S.net) return false; // friends can't be paused
      S.paused = true;
      WR.audio.stopMusic();
      return true;
    },
    resume() {
      if (!S || !S.paused) return;
      S.paused = false;
      lastTs = performance.now();
      WR.audio.startMusic();
      if (S.rush) WR.audio.setTempo(1.35);
    },
    /** Close the warung early: the day ends now and counts. */
    closeEarly() {
      if (!S || S.phase !== 'playing') return;
      S.paused = false;
      endRound();
    },
    abort() {
      if (!S) return;
      document.querySelectorAll('.chef.remote').forEach((x) => x.remove());
      document.body.classList.remove('online', 'fever', 'party');
      $('#netbar').hidden = true;
      $('#coach').hidden = true;
      $('#spot').hidden = true;
      if (S.event) endEvent();
      cancelAnimationFrame(rafId);
      WR.audio.stopMusic();
      resetStallUi();
      S = null;
      $('#seats').innerHTML = '';
    },
    key(k, shift) {
      if (!S || S.phase !== 'playing' || S.paused) return false;
      const shi = WR.SHELF_KEYS.indexOf(k);
      if (shi >= 0 && S.shelf[shi]) {
        if (shift) orderCargo(S.shelf[shi]); else serveFromStation(S.shelf[shi]);
        return true;
      }
      const ci = WR.COOK_KEYS.indexOf(k);
      if (ci >= 0 && S.stations[ci]) { cook(S.stations[ci]); return true; }
      const si = WR.SERVE_KEYS.indexOf(k);
      if (si >= 0 && S.stations[si]) { serveFromStation(S.stations[si]); return true; }
      const mi = WR.MERGE_KEYS.indexOf(k === '<' ? ',' : k === '>' ? '.' : k);
      if (mi >= 0 && S.merges[mi]) {
        const m = S.merges[mi];
        if (!shift && demandFor(m) > 0 && (m.ready > 0 || canMerge(m))) serveFromStation(m); else mergeAct(m, true);
        return true;
      }
      if (k === ' ') { serveMostUrgent(); return true; }
      if (k === 'c') { setClosed(!S.closed); return true; }
      return false;
    },
    // Online play (see multi.js).
    onNet(from, m) { try { onNet(from, m); } catch (e) { console.warn('net', e); } },
    endMirror(r) { endMirror(r); },
    get online() { return !!S && !!S.net; },
    /** Co-op: a friend left in the middle of the day. */
    netLeft(id) {
      if (!S || !S.net) return;
      const el = chefEl(id);
      if (el) el.remove();
      if (isVersus() && S.rival) S.rival.left = true;
      S.net.players = S.net.players.filter((p) => p.id !== id);
    },
    // Exposed for the idle "attract" scene and tests.
    _state: () => S,
    _spawn: (id) => !!S && spawnCustomer(true, id === 'borong' || id === 'friend' ? id : WR.SPECIALS.find((x) => x.id === id)),
  };
})();
