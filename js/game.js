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

  // ---------------------------------------------------------------- setup
  function buildState(profile) {
    const up = profile.upgrades;
    const g = up.g;
    const trayBase = 3 + (g.tray || 0);
    const stations = WR.PRODUCTS.filter((p) => up.owned[p.id]).map((p, i) => ({
      p,
      idx: i,
      ready: 0,
      cooking: false,
      progress: 0,
      dur: p.time * Math.pow(WR.PRODUCT_UPGRADES.speed.factor, up.speed[p.id] || 0),
      price: p.price * (1 + WR.PRODUCT_UPGRADES.price.bonus * (up.price[p.id] || 0)),
      cap: trayBase * (p.batch > 1 ? 2 : 1),
      el: null,
      view: {},
    }));
    const seats = 3 + (g.seats || 0);
    return {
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
      stations,
      byId: Object.fromEntries(stations.map((s) => [s.p.id, s])),
      seats: Array.from({ length: seats }, () => ({ customer: null, freeAt: 0, el: null })),
      spawnT: 0.6,
      helperLvl: g.helper || 0,
      helperT: 1,
      patienceMult: 1 + 0.12 * (g.patience || 0),
      spawnMult: Math.pow(0.9, g.banner || 0),
      tipMult: 1 + 0.2 * (g.tips || 0),
      lastTick: Math.ceil(WR.CONFIG.roundSeconds),
      view: {},
    };
  }

  function renderStations() {
    const wrap = $('#stations');
    wrap.innerHTML = '';
    wrap.style.setProperty('--cols', Math.min(S.stations.length, 4));
    wrap.classList.toggle('many', S.stations.length > 4);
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
    const avail = S.stations.map((s) => s.p);
    const maxLines = Math.min(avail.length, progress < 0.25 ? 1 : progress < 0.6 ? 2 : 3);
    const r = Math.random();
    const lines = clamp(r < 0.5 ? 1 : r < 0.85 ? 2 : 3, 1, maxLines);
    // Bias slightly toward newer (better) products so upgrades matter.
    const pool = avail.flatMap((p, i) => Array(1 + Math.floor(i / 2)).fill(p));
    const chosen = [];
    while (chosen.length < lines) {
      const p = pick(pool);
      if (!chosen.includes(p)) chosen.push(p);
    }
    return chosen.map((p) => {
      const qty = p.batch > 1 ? 1 + Math.floor(Math.random() * 3) : Math.random() < 0.2 + progress * 0.2 ? 2 : 1;
      return { pid: p.id, qty, got: 0 };
    });
  }

  function spawnCustomer() {
    const freeSeats = S.seats.filter((s) => !s.customer && S.elapsed >= s.freeAt);
    if (!freeSeats.length) return false;
    const seat = pick(freeSeats);
    const order = orderFor();
    const items = order.reduce((n, l) => n + l.qty, 0);
    const vip = S.elapsed > 8 && Math.random() < 0.07;
    const patience = (14 + items * 3.2) * S.patienceMult * (vip ? 0.75 : 1) * (S.rush ? 0.9 : 1);
    const [face, kind] = pick(WR.FACES);
    const name = pick(WR.CUSTOMER_NAMES[kind]);
    const c = {
      id: ++uid,
      face,
      name: vip ? 'VIP ' + name : name,
      order,
      vip,
      patience,
      max: patience,
      seat,
      view: {},
    };
    seat.customer = c;
    const el = document.createElement('div');
    el.className = 'customer' + (vip ? ' vip' : '');
    el.innerHTML = `
      <div class="bubble">${order
        .map((l) => `<div class="oi" data-pid="${l.pid}"><span class="oi-e">${S.byId[l.pid].p.emoji}</span><span class="oi-q"></span></div>`)
        .join('')}</div>
      <div class="face"><span class="face-e">${c.face}</span><span class="mood">🙂</span>${vip ? '<span class="crown">👑</span>' : ''}</div>
      <div class="cname">${c.name}</div>
      <div class="patience"><i></i></div>`;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); serveCustomer(c, true); });
    c.el = el;
    c.ui = { bar: el.querySelector('.patience i'), mood: el.querySelector('.mood'), items: [...el.querySelectorAll('.oi')] };
    seat.el.appendChild(el);
    updateOrderView(c);
    if (vip) WR.audio.sfx.vip();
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
  }

  function waitingCustomers() {
    return S.seats.map((s) => s.customer).filter(Boolean);
  }

  function give(c, st, n) {
    const line = c.order.find((l) => l.pid === st.p.id);
    st.ready -= n;
    line.got += n;
    updateOrderView(c);
    flyItem(st, c);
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
    if (st.ready <= 0) { bump(st.el, 'Nothing ready'); return; }
    const wanting = waitingCustomers()
      .filter((c) => !c.done && c.order.some((l) => l.pid === st.p.id && need(l) > 0))
      .sort((a, b) => a.patience / a.max - b.patience / b.max);
    if (!wanting.length) { bump(st.el, 'Nobody wants this'); return; }
    for (const c of wanting) {
      if (st.ready <= 0) break;
      const line = c.order.find((l) => l.pid === st.p.id);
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
    const tip = base * 0.6 * frac * S.tipMult;
    S.combo++;
    S.bestCombo = Math.max(S.bestCombo, S.combo);
    const comboMult = 1 + Math.min(S.combo, 25) * 0.04;
    const total = Math.max(1, Math.round((base + tip) * comboMult * (c.vip ? 2.5 : 1) * (S.rush ? 1.5 : 1)));
    S.coins += total;
    S.served++;
    if (c.vip) S.vipServed++;
    WR.audio.sfx.pay();
    const mood = frac > 0.6 ? '😍' : frac > 0.3 ? '😊' : '😅';
    c.ui.mood.textContent = mood;
    floatText(c.el, `+${total}`, 'coin', frac > 0.6 ? 'Perfect!' : frac > 0.3 ? 'Nice!' : 'Phew!');
    coinBurst(c.el, Math.min(8, 2 + Math.floor(total / 10)));
    if (S.combo >= 3 && S.combo % 5 === 0) comboPop(S.combo);
    leave(c, 'happy');
  }

  function customerAngry(c) {
    c.done = true;
    S.lost++;
    if (S.combo >= 3) floatText(c.el, 'Combo lost!', 'bad');
    S.combo = 0;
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
    const seat = c.seat;
    seat.customer = null;
    seat.freeAt = S.elapsed + (how === 'happy' ? 0.5 : 0.9);
    c.el.classList.add('leave-' + how);
    setTimeout(() => c.el.remove(), 650);
    // A free seat after a long wait: let the next customer in quickly.
    if (S.spawnT > 1.2) S.spawnT = rand(0.5, 1.2);
  }

  // ---------------------------------------------------------------- stations
  function cook(st) {
    if (!S || S.phase !== 'playing' || S.paused) return;
    if (st.cooking) {
      // Stirring speeds things up.
      st.progress = Math.min(0.999, st.progress + 0.07);
      WR.audio.sfx.stir();
      st.el.classList.remove('stir');
      void st.el.offsetWidth;
      st.el.classList.add('stir');
      return;
    }
    if (st.ready >= st.cap) { bump(st.el, 'Tray full!'); WR.audio.sfx.full(); return; }
    st.cooking = true;
    st.progress = 0;
    WR.audio.sfx.cook();
    WR.audio.sfx.sizzle();
  }

  function finishCooking(st) {
    st.cooking = false;
    st.progress = 0;
    st.ready = Math.min(st.cap, st.ready + st.p.batch);
    WR.audio.sfx.ready();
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

  // ---------------------------------------------------------------- loop
  function update(dt) {
    S.elapsed += dt;
    S.time -= dt;

    if (!S.rush && S.time <= WR.CONFIG.rushSeconds) {
      S.rush = true;
      document.body.classList.add('rush');
      const b = $('#rush-banner');
      b.classList.remove('show');
      void b.offsetWidth;
      b.classList.add('show');
      WR.audio.sfx.rush();
      WR.audio.setTempo(1.35);
    }

    const secs = Math.ceil(S.time);
    if (secs !== S.lastTick) {
      S.lastTick = secs;
      if (secs <= 10 && secs > 0) WR.audio.sfx.tick();
    }

    if (S.time <= 0) { S.time = 0; endRound(); return; }

    for (const st of S.stations) {
      if (st.cooking) {
        st.progress += dt / st.dur;
        if (st.progress >= 1) finishCooking(st);
      }
    }

    S.spawnT -= dt;
    if (S.spawnT <= 0) {
      if (spawnCustomer()) {
        const progress = S.elapsed / WR.CONFIG.roundSeconds;
        const base = 2.9 - 1.2 * progress; // 2.9s -> 1.7s over the round
        S.spawnT = base * S.spawnMult * (S.rush ? 0.6 : 1) * rand(0.75, 1.25);
      } else {
        S.spawnT = 0.15; // no seat free yet, try again shortly
      }
    }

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
    setText($('#hud-coins'), v, 'coins', String(S.coins));
    setText($('#hud-combo-n'), v, 'combo', 'x' + S.combo);
    $('#hud-combo').classList.toggle('hot', S.combo >= 5);
    $('#hud-combo').classList.toggle('on', S.combo >= 2);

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
      const needCook = want > st.ready && !st.cooking;
      if (sv.needCook !== needCook) { sv.needCook = needCook; st.el.classList.toggle('needed', needCook); }
    }

    for (const c of waitingCustomers()) {
      if (c.done) continue;
      const frac = clamp(c.patience / c.max, 0, 1);
      c.ui.bar.style.transform = `scaleX(${frac})`;
      const mood = frac > 0.6 ? '🙂' : frac > 0.3 ? '😐' : '😠';
      const level = frac > 0.6 ? 'ok' : frac > 0.3 ? 'meh' : 'bad';
      if (c.view.level !== level) {
        c.view.level = level;
        c.ui.mood.textContent = mood;
        c.el.dataset.level = level;
      }
      // Highlight items that can be handed over right now.
      c.order.forEach((l, i) => {
        const ok = need(l) > 0 && S.byId[l.pid].ready > 0;
        if (c.view['i' + i] !== ok) { c.view['i' + i] = ok; c.ui.items[i].classList.toggle('avail', ok); }
      });
    }
  }

  function loop(ts) {
    if (!S) return;
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
    lastTs = ts;
    if (S.phase === 'playing' && !S.paused) update(dt);
    if (S) render();
    if (S && S.phase !== 'over') rafId = requestAnimationFrame(loop);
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

  function comboPop(n) {
    const el = document.createElement('div');
    el.className = 'combo-pop';
    el.innerHTML = `<b>${n} COMBO!</b><small>+${Math.min(n, 25) * 4}% coins</small>`;
    $('#fx').appendChild(el);
    WR.audio.sfx.record();
    setTimeout(() => el.remove(), 1300);
  }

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
      }
    };
    next();
  }

  function endRound() {
    S.phase = 'over';
    WR.audio.stopMusic();
    WR.audio.setTempo(1);
    WR.audio.sfx.end();
    document.body.classList.remove('rush');
    render();
    const result = {
      served: S.served,
      coins: S.coins,
      combo: S.bestCombo,
      lost: S.lost,
      vip: S.vipServed,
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
    start(profile, h) {
      hooks = h || {};
      cancelAnimationFrame(rafId);
      S = buildState(profile);
      document.body.classList.remove('rush');
      renderStations();
      renderSeats();
      render();
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
      countdown();
    },
    /** Draw the stall (stations + empty stools) without starting a round. */
    preview(profile) {
      if (S) return;
      S = buildState(profile);
      renderStations();
      renderSeats();
      render();
      S = null;
    },
    get running() { return !!S && S.phase !== 'over'; },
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
    abort() {
      if (!S) return;
      cancelAnimationFrame(rafId);
      WR.audio.stopMusic();
      document.body.classList.remove('rush');
      S = null;
      $('#seats').innerHTML = '';
    },
    key(k) {
      if (!S || S.phase !== 'playing' || S.paused) return false;
      const ci = WR.COOK_KEYS.indexOf(k);
      if (ci >= 0 && S.stations[ci]) { cook(S.stations[ci]); return true; }
      const si = WR.SERVE_KEYS.indexOf(k);
      if (si >= 0 && S.stations[si]) { serveFromStation(S.stations[si]); return true; }
      if (k === ' ') { serveMostUrgent(); return true; }
      return false;
    },
    // Exposed for the idle "attract" scene and tests.
    _state: () => S,
  };
})();
