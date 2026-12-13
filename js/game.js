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
    RIVALS.forEach((r, i) =>
      racers.push({ ...r, final: Math.max(r.min, Math.round(best * r.k) + r.add), count: 0, phase: Math.random() * 6, lane: i % 3 })
    );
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
      patienceMult: (1 + 0.12 * (g.patience || 0)) * (1 + fb.patience),
      stirMult: fb.stir,
      decorIds: (profile.decor || []).map((d) => d.id),
      spawnMult: Math.pow(0.9, g.banner || 0),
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
      el.querySelector('.racer-name').textContent = r.you ? 'YOU' : r.name;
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
      if (r.you) r.count = S.served;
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
    setTimeout(() => tipOnce('ev:' + def.id, `An <b>event</b>: ${def.icon} <b>${def.name.replace('!', '')}</b>. ${def.desc}. Events happen by themselves and last a few seconds; the chip at the top shows how long.`, () => $('#event-chip')), 900);
    if (def.id === 'bus' && !S.closed) { while (spawnCustomer(true)); }
    if (def.id === 'bus' && S.closed) floatText($('#seats'), '🚌 The bus drove past — you were closed!', 'bad');
    if (def.id === 'cat') {
      const victims = [...S.stations].filter((st) => st.ready > 0).sort((a, b) => b.ready - a.ready).slice(0, 2);
      victims.forEach((st) => { st.ready--; floatText(st.el, `🐈 stole ${st.p.emoji}`, 'bad'); });
      if (!victims.length) floatText($('#stations'), '🐈 found nothing to steal!', 'info');
    }
  }

  function endEvent() {
    S.event = null;
    $('#event-chip').classList.remove('on');
    delete document.body.dataset.event;
  }

  // ---------------------------------------------------------------- your character
  function renderChef() {
    const el = $('#chef');
    const ch = S.character;
    el.querySelector('.chef-face').textContent = ch.face || '🧑🏽';
    el.querySelector('.chef-hat').textContent = ch.hat || '';
    el.style.setProperty('--apron', ch.apron || '#e63946');
    el.querySelector('.chef-name').textContent = (S.race.racers[0].name || 'You').slice(0, 12);
    el.classList.remove('carry', 'cook-pose', 'sweep');
    chefHome(true);
  }

  /** Where the chef stands by default: the aisle between counter and stoves. */
  function aisleY() {
    const floor = $('#floor').getBoundingClientRect();
    const counter = $('#counter').getBoundingClientRect();
    const kitchen = $('#stations').getBoundingClientRect();
    return (counter.bottom + kitchen.top) / 2 - floor.top;
  }

  function chefHome(instant) {
    const el = $('#chef');
    const floor = $('#floor').getBoundingClientRect();
    if (instant) el.classList.add('no-walk');
    placeChef(floor.width * 0.42, aisleY());
    if (instant) { void el.offsetWidth; el.classList.remove('no-walk'); }
  }

  function placeChef(x, y) {
    const el = $('#chef');
    const prev = parseFloat(el.dataset.x);
    if (!isNaN(prev) && Math.abs(x - prev) > 2) el.classList.toggle('flip', x < prev);
    el.dataset.x = x;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
  }

  let chefTimer = 0;
  let homeTimer = 0;
  /** Walk the chef (top-down, in 2D) to an element and play a little pose. */
  function chefGo(target, mode, emoji) {
    const el = $('#chef');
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
    placeChef(clamp(x, 24, floor.width - 24), y);
    el.classList.remove('carry', 'cook-pose', 'sweep');
    void el.offsetWidth;
    if (mode === 'carry') {
      el.querySelector('.chef-hold').textContent = emoji;
      el.classList.add('carry');
    } else if (mode === 'cook') el.classList.add('cook-pose');
    else if (mode === 'sweep') {
      el.querySelector('.chef-hold').textContent = '🧹';
      el.classList.add('sweep', 'carry');
    }
    clearTimeout(chefTimer);
    chefTimer = setTimeout(() => el.classList.remove('carry', 'cook-pose', 'sweep'), mode === 'sweep' ? 700 : 600);
    // Off the floor? Come back to the aisle after a moment.
    clearTimeout(homeTimer);
    if (mode === 'sweep') homeTimer = setTimeout(() => { if (S && !S.deepClean) chefHome(); }, 1600);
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
    S.dirt.push(d);
    drawDirt(d, true);
  }

  function drawDirt(d, fresh) {
    const host = d.zone === 'street' ? $('#seats').parentElement : $('#counter');
    const el = document.createElement('button');
    el.className = `dirt ${d.kind}` + (fresh ? ' fresh' : '') + (d.hp < 2 && d.kind === 'puddle' ? ' half' : '');
    el.setAttribute('aria-label', 'Clean this');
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

  /** While closed: a full scrub that takes a few seconds of the day. */
  function startDeepClean() {
    if (!S || !S.closed || S.deepClean || S.paused) return;
    if (!S.dirt.length) { bump($('#btn-deep-clean'), 'Already sparkling ✨'); return; }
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
    S.closed = closed;
    document.body.classList.toggle('shop-closed', closed);
    $('#sign-state').textContent = closed ? 'TUTUP' : 'BUKA';
    $('#btn-toggle-shop').classList.toggle('on', closed);
    WR.audio.sfx[closed ? 'close' : 'buy']();
    if (closed) {
      // Delivery trucks can park right at the front: everything on the way arrives now.
      S.shelf.forEach((sh) => { if (sh.truck > 0) deliverCargo(sh); });
      floatText($('#closed-panel'), 'Closed for a moment', 'info', 'Restock & clean!');
      WR.audio.setTempo(0.8);
    } else {
      S.spawnT = 0.6;
      floatText($('#seats'), 'Buka lagi!', 'race');
      WR.audio.setTempo(S.rush ? 1.35 : 1);
    }
  }

  function renderSeats() {
    const wrap = $('#seats');
    wrap.innerHTML = '';
    wrap.style.setProperty('--seats', S.seats.length);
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
    const maxLines = Math.min(avail, progress < 0.25 ? 1 : progress < 0.6 ? 2 : 3);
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
      if (S.byId[p.id].merge) return { pid: p.id, qty: Math.random() < 0.15 ? 2 : 1, got: 0 };
      if (S.byId[p.id].shelf) return { pid: p.id, qty: Math.random() < 0.3 ? 2 : 1, got: 0 };
      const qty = p.batch > 1 ? 1 + Math.floor(Math.random() * 3) : Math.random() < 0.2 + progress * 0.2 ? 2 : 1;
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
    if (sp.order === 'best') {
      const best = all.reduce((a, b) => (b.price > a.price ? b : a));
      return [{ pid: best.p.id, qty: 1, got: 0 }];
    }
    return orderFor();
  }

  function rollSpecial() {
    if (S.elapsed < 5) return null;
    let r = Math.random();
    for (const sp of WR.SPECIALS) {
      if (S.level < sp.level) continue;
      if (S.specials[sp.id] && S.specials[sp.id].here) continue; // one of each at a time
      if (sp.id === 'kuli' && !S.stations.length) continue;
      r -= sp.chance;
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
    const el = document.createElement('div');
    el.className = 'customer' + (vip ? ' vip' : '') + (borong ? ' borong' : '') + (sp ? ' special sp-' + sp.id : '') + (friend ? ' friend' : '');
    el.innerHTML = `
      <div class="bubble">${order
        .map((l) => `<div class="oi" data-pid="${l.pid}"><span class="oi-e">${S.byId[l.pid].p.emoji}</span><span class="oi-q"></span></div>`)
        .join('')}</div>
      <div class="face"><span class="face-e">${c.face}</span><span class="mood">🙂</span>${vip ? '<span class="crown">👑</span>' : ''}${borong ? '<span class="bags">🛍️</span><span class="bags r">🛍️</span>' : ''}${sp ? `<span class="sp-badge">${sp.badge}</span>` : ''}${friend ? '<span class="sp-badge">💬</span>' : ''}</div>
      <div class="cname">${c.name}${borong ? ' <b class="left"></b>' : ''}</div>
      ${sp ? `<div class="ctag">${sp.tag}</div>` : ''}
      <div class="patience${fixedOrder ? ' calm' : ''}" title="Patience: seconds this customer will wait"><i></i><span class="pt-ico">⏳</span><b class="pt-s"></b></div>`;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); serveCustomer(c, true); });
    c.el = el;
    c.ui = { bar: el.querySelector('.patience i'), secs: el.querySelector('.pt-s'), mood: el.querySelector('.mood'), items: [...el.querySelectorAll('.oi')], left: el.querySelector('.left') };
    seat.el.appendChild(el);
    updateOrderView(c);
    if (!fixedOrder && !S.tutorial) setTimeout(() => { if (!c.done) tipOnce('patience', 'See the <b>⏳ bar</b> under each customer? It shows how long they will wait. The number is the <b>seconds left</b>. It goes <b>green → yellow → red</b>: serve them before it runs out!', () => c.el); }, 1500);
    if (vip) {
      WR.audio.sfx.vip();
      setTimeout(() => { if (!c.done) tipOnce('vip', 'A <b>VIP 👑</b>! VIPs pay <b>x2.5</b>, but they are a bit less patient. Serve them first!', () => c.el); }, 300);
    }
    if (sp) {
      S.specials[sp.id] = { here: true };
      WR.audio.sfx.special();
      setTimeout(() => { if (!c.done) tipOnce('sp:' + sp.id, SPECIAL_TIPS[sp.id], () => c.el); }, 400);
      setTimeout(() => { if (!c.done) floatText(c.el, `${sp.badge} ${sp.tag}`, 'info'); }, 250);
    }
    if (borong) {
      S.borong.came++;
      const b = $('#event-banner');
      b.innerHTML = `🛍️ Tante Borong datang!<small>She wants ${items} items — finish her whole order for x${WR.BORONG.pay} coins!</small>`;
      b.classList.remove('show');
      void b.offsetWidth;
      b.classList.add('show');
      WR.audio.sfx.vip();
      setTimeout(() => WR.audio.sfx.event(), 250);
      setTimeout(() => { if (!c.done) tipOnce('borong', `<b>Tante Borong</b> 🛍️ wants ${items} things! The number under her name shows how many are left. Give her everything and she pays <b>x4</b>. Tip: serve her bit by bit while you serve others.`, () => c.el); }, 600);
    }
    return true;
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
    chefGo(c.el, 'carry', st.p.emoji);
    WR.audio.sfx.give();
    if (c.order.every((l) => need(l) === 0)) customerPaid(c);
  }

  /** Hand over whatever is in stock for this customer. */
  function serveCustomer(c, fromClick) {
    if (!S || S.phase !== 'playing' || S.paused || c.done) return false;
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
    const total = Math.max(1, Math.round((base + tip) * comboMult * (c.vip ? 2.5 : 1) * (S.rush ? 1.5 : 1) * S.payMult * (S.bloggerLeft > 0 ? 3 : 1) * (eventOn('happy') ? 2 : 1) * (c.borong ? WR.BORONG.pay : 1) * ((c.sp && c.sp.pay) || 1)));
    if (S.bloggerLeft > 0) S.bloggerLeft--;
    if (c.sp) specialPaid(c, frac);
    if (c.sp) sticker('cust:' + c.sp.id);
    if (c.vip) sticker('cust:vip');
    if (c.borong) sticker('cust:borong');
    S.coins += total;
    S.served++;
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
      floatText(c.el, '🗣️ "Ibu-ibu, ke sini!"', 'info', 'Bu RT tells her friends');
      [700, 1500].forEach((ms) => setTimeout(() => { if (S && S.phase === 'playing' && !S.closed) spawnCustomer(true, 'friend'); }, ms));
    }
    if (sp.effect === 'viral') {
      if (frac > 0.6) {
        S.bloggerLeft = Math.max(S.bloggerLeft, 3);
        announce('🤳 VIRAL!', 'Sasa posted your warung — the next 3 customers pay x3!');
        WR.audio.sfx.event();
      } else {
        floatText(c.el, '🤳 "Lumayan…"', 'info', 'A so-so post');
      }
    }
    if (sp.id === 'critic' && frac > 0.6) floatText(c.el, '⭐⭐⭐⭐⭐', 'coin', '"Luar biasa!"');
  }

  function announce(title, sub) {
    const b = $('#event-banner');
    b.innerHTML = `${title}<small>${sub}</small>`;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  function customerAngry(c) {
    c.done = true;
    S.lost++;
    setTimeout(() => tipOnce('angry', 'Oh! A customer <b>walked out</b> 😤. The <b>⏳ bar</b> under each customer shows the <b>seconds</b> they will still wait: green, then yellow, then red. Serve before it runs out, or your combo resets. Cooking ahead helps!', () => $('#seats')), 700);
    if (c.sp && c.sp.effect === 'viral') {
      // A bad review keeps people away for a little while.
      S.quietT = 7;
      S.spawnT = Math.max(S.spawnT, 3);
      floatText(c.el, '📉 Bad review!', 'bad', 'Fewer customers for a moment');
    }
    if (c.borong) { S.borong.lost++; floatText(c.el, 'Tante Borong is upset!', 'bad', 'Hmph! 💅'); }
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

  // ---------------------------------------------------------------- loop
  function update(dt) {
    if (S.tutorial) { updateTutorial(dt); return; }
    S.elapsed += dt;
    S.time -= dt;
    updateStuck(dt);

    if (!S.rush && S.time <= WR.CONFIG.rushSeconds) {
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

    S.spawnT -= dt;
    if (S.quietT > 0) S.quietT -= dt;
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
    if (S.phase === 'playing' && !S.paused && !S.tipPause) update(dt);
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
    if (!S || !WR.Collect || !WR.Collect.isKey(key) || S.album.has(key)) return;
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
    if (!S || !WR.Coach || S.tutorial || S.phase !== 'playing' || WR.Coach.seen(id)) return false;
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
    document.body.classList.remove('rush', 'shop-closed', 'fever');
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
    // Customers still waiting leave when the shutters come down.
    waitingCustomers().forEach((c) => { if (!c.done) c.el.classList.add('leave-angry'); });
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

  WR.Game = {
    start(profile, h, raceInfo, opts) {
      hooks = h || {};
      cancelAnimationFrame(rafId);
      document.body.classList.remove('fever');
      S = buildState(profile, raceInfo);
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
      if (opts && opts.tutorial) {
        S.phase = 'playing';
        setTimeout(() => { if (S && S.phase === 'playing') tutGo(0); }, 300);
      } else countdown();
    },
    get inTutorial() { return !!S && !!S.tutorial; },
    /** Draw the stall (stations + empty stools) without starting a round. */
    preview(profile) {
      if (S) return;
      S = buildState(profile, null);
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
      if (!S || S.phase !== 'playing' || S.paused) return false;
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
    // Exposed for the idle "attract" scene and tests.
    _state: () => S,
    _spawn: (id) => !!S && spawnCustomer(true, id === 'borong' || id === 'friend' ? id : WR.SPECIALS.find((x) => x.id === id)),
  };
})();
