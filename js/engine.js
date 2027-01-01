// The 90-second day as a pure simulation: customers, cooking, shelf, cargo, race, events, dirt.
// Nothing in here touches the page. It reports what happens with events ("spawn", "paid",
// "angry"…) and js/stage.js draws them. That also makes it testable: see test/engine.test.js.
//
// Things on screen are named with short strings, so a message can point at them on any device:
//   p:<product id>   c:<customer id>   d:<dirt id>   s:<seat index>   i:<element id>
(function () {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MAX_DIRT = 14;
  const CLEAN_STEP = 7; // each mess costs 7% cleanliness
  const DEEP_CLEAN_SECONDS = 4;
  const TRASH = ['🥤', '🍢', '🧻', '📰', '🍂', '🥡', '🍌'];

  // Rivals you race against every day. Their pace follows your own best, so the race stays close.
  const RIVALS = [
    { id: 'r1', name: 'Warung Bu Tejo', icon: '🛺', k: 0.75, add: 2, min: 8 },
    { id: 'r2', name: 'Kedai Koh Ahong', icon: '🚐', k: 0.95, add: 3, min: 11 },
    { id: 'r3', name: 'Depot Pak Kumis', icon: '🚚', k: 1.12, add: 4, min: 14 },
  ];

  const need = (line) => line.qty - line.got;
  const raceCurve = (x) => 0.72 * x + 0.28 * x * x; // speeds up toward rush hour

  class Day {
    /**
     * profile: the warung (see defaultProfile in profile.js). info: { best, top, rival, team } for the race.
     * opts.rng: random numbers 0..1 (tests pass a fixed sequence). opts.net: an online match.
     */
    constructor(profile, info, opts = {}) {
      this.rng = opts.rng || Math.random;
      this.handlers = {};
      this.queue = []; // [{ at, fn }] in day seconds, so pausing also pauses these
      this.clock = 0;
      this.uid = 0;
      this.net = opts.net || null;
      this.actor = null; // co-op host: the guest whose tap is being handled
      this.build(profile, info || {});
    }

    // -------------------------------------------------------------- events
    on(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); return this; }
    emit(type, ...args) {
      for (const fn of this.handlers[type] || []) fn(...args);
      for (const fn of this.handlers['*'] || []) fn(type, ...args);
    }
    after(seconds, fn) { this.queue.push({ at: this.clock + seconds, fn }); }
    say(ref, text, cls, sub) { this.emit('say', ref, text, cls || '', sub || ''); }
    /** An action that can't be done. A co-op friend's mistake shows on their own screen instead. */
    deny(ref, msg, sound) { if (!this.actor) this.emit('deny', ref, msg, sound || ''); return false; }

    rand(a, b) { return a + this.rng() * (b - a); }
    pick(arr) { return arr[Math.floor(this.rng() * arr.length)]; }
    shuffle(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      return a;
    }

    // -------------------------------------------------------------- setup
    build(profile, info) {
      const R = WR.CONFIG.roundSeconds;
      const up = profile.upgrades;
      const g = up.g;
      const level = profile.level || 1;
      const fb = WR.decorBonus(profile); // placed furniture and tools
      const age = WR.ageInfo(profile.age);
      const trayBase = 3 + (g.tray || 0);
      const P = WR.PRODUCT_UPGRADES;

      this.stations = WR.menuProducts(profile).map((p, i) => ({
        p, idx: i, ready: 0, cooking: false, progress: 0,
        dur: p.time * Math.pow(P.speed.factor, up.speed[p.id] || 0) * (fb.speed[p.id] || (p.custom && fb.speed.custom) || 1),
        price: p.price * (1 + P.price.bonus * (up.price[p.id] || 0)) * (1 + fb.cooked),
        cap: trayBase * (p.batch > 1 ? 2 : 1),
      }));
      const shelfCap = WR.SHELF_BASE_CAP + 4 * (g.shelf || 0);
      this.shelf = WR.SHELF.filter((it) => up.owned[it.id]).map((it, i) => ({
        p: it, shelf: true, idx: i, cap: shelfCap,
        ready: Math.min(shelfCap, (profile.shelf && profile.shelf[it.id]) || 0),
        price: it.price * (1 + fb.shelf), crate: WR.crateCost(it), truck: 0,
        truckDur: WR.TRUCK_SECONDS * Math.pow(0.75, g.truck || 0),
      }));
      // Meja Racik: a merged dish needs one of each ingredient, both already in the warung.
      const have = Object.fromEntries([...this.stations, ...this.shelf].map((s) => [s.p.id, s]));
      this.merges = WR.MERGES.filter((m) => level >= m.level && have[m.a] && have[m.b]).map((m, i) => ({
        p: m, merge: true, idx: i, a: have[m.a], b: have[m.b], ready: 0, cap: WR.MERGE_CAP,
        price: Math.round((have[m.a].price + have[m.b].price) * WR.MERGE_BONUS * (1 + fb.merged)),
      }));
      this.byId = Object.fromEntries([...this.stations, ...this.shelf, ...this.merges].map((s) => [s.p.id, s]));
      this.seats = Array.from({ length: 3 + (g.seats || 0) }, (_, i) => ({ i, customer: null, freeAt: 0 }));

      Object.assign(this, {
        phase: 'countdown', paused: false, held: false, // held: Mbok Darmi is explaining something
        level, age, time: R, elapsed: 0, rush: false, lastTick: Math.ceil(R),
        tutorial: null, closed: false, deepClean: 0, deepTick: 0,
        served: 0, lost: 0, vipServed: 0, coins: 0, spent: 0, bank: profile.coins || 0, combo: 0, bestCombo: 0,
        stats: { shelfSold: 0, perfect: 0, cleaned: 0, cooked: 0, crates: 0, merged: 0, special: 0 },
        borong: { came: 0, served: 0, lost: 0, coins: 0 }, borongAt: this.borongTimes(level),
        specials: {}, quietT: 0, partyT: 0, bloggerLeft: 0,
        starT: WR.starTargets(level), stars: 0,
        dirt: (profile.dirt || []).slice(0, MAX_DIRT).map((d) => ({ ...d, id: ++this.uid })),
        payMult: (1 + WR.HOUSE_BONUS * (profile.house || 0)) * (1 + WR.reputationBonus(level)),
        patienceMult: (1 + 0.12 * (g.patience || 0)) * (1 + fb.patience) * age.patience,
        spawnMult: Math.pow(0.9, g.banner || 0) * ((profile.arena && profile.arena.spawn) || 1) * age.spawn,
        tipMult: 1 + 0.2 * (g.tips || 0) + fb.tips, stirMult: fb.stir,
        helperLvl: g.helper || 0, helperT: 1, spawnT: 0.6,
        events: WR.EVENTS.filter((e) => level >= e.level), event: null, eventsSeen: [],
        eventAt: [this.rand(18, 28), this.rand(44, 56)].filter((t) => t < R - 8),
        album: new Set(profile.album || []), newStickers: [],
        decorIds: (profile.decor || []).map((d) => d.id), character: profile.character || {},
        team: {}, rival: null,
      });
      this.race = this.buildRace(profile, info);
      this.updateRace();
    }

    buildRace(profile, info) {
      const best = info.best || 0;
      const racers = [{ id: 'you', name: profile.name || 'You', icon: '🛵', you: true, final: 0, count: 0 }];
      if (info.rival) {
        // Versus: just the two of you, racing for coins.
        racers.push({ id: 'rival', name: info.rival.name || 'Rival', icon: '🏍️', remote: true, final: 0, count: 0, lane: 1 });
        return { racers, place: 1, len: 10 };
      }
      RIVALS.forEach((r, i) => racers.push({ ...r, final: Math.max(r.min, Math.round(best * r.k) + r.add), count: 0, phase: this.rng() * 6, lane: i % 3 }));
      if (!info.team) {
        if (best > 0) racers.push({ id: 'ghost', name: 'Your best', icon: '👻', ghost: true, final: best, count: 0, phase: 0, lane: 1 });
        if (info.top && info.top.served > 0) racers.push({ id: 'top', name: '#1 ' + info.top.name, icon: '🏆', ghost: true, final: info.top.served, count: 0, phase: 0, lane: 2 });
      }
      return { racers, place: 1, len: 10 };
    }

    /** When Tante Borong shows up today (seconds into the day). */
    borongTimes(level) {
      const B = WR.BORONG;
      const R = WR.CONFIG.roundSeconds;
      if (level < B.level) return [];
      const times = [this.rand(R * 0.22, R * 0.5)];
      if (level >= B.twiceLevel) times.push(this.rand(R * 0.58, R * 0.72));
      return times.filter((t) => t < R - 25);
    }

    // -------------------------------------------------------------- reading the day
    get playing() { return this.phase === 'playing' && !this.paused; }
    get versus() { return !!this.net && this.net.mode === 'versus'; }
    get wallet() { return this.bank + this.coins - this.spent; }
    /** Money made today (what Versus is about). */
    get score() { return Math.max(0, this.coins - this.spent); }
    get cleanliness() { return clamp(100 - CLEAN_STEP * this.dirt.length, 0, 100); }
    eventOn(id) { return !!this.event && this.event.def.id === id; }
    waiting() { return this.seats.map((s) => s.customer).filter((c) => c && !c.done); }
    customer(id) { return this.waiting().find((c) => c.id === id) || null; }
    byUrgency() { return this.waiting().sort((a, b) => a.patience / a.max - b.patience / b.max); }
    canMerge(m) { return m.ready < m.cap && m.a.ready > 0 && m.b.ready > 0; }
    /** Can this line of an order be handed over right now? */
    canGive(line) { const st = this.byId[line.pid]; return need(line) > 0 && (st.ready > 0 || (!!st.merge && this.canMerge(st))); }
    demand(st) {
      let n = 0;
      for (const c of this.waiting()) for (const l of c.order) if (l.pid === st.p.id) n += need(l);
      if (!st.merge) for (const m of this.merges) if (m.a === st || m.b === st) n += Math.max(0, this.demand(m) - m.ready);
      return n;
    }
    /** Live numbers for missions. */
    liveStats() { return { served: this.served, combo: this.bestCombo, coins: this.coins, vip: this.vipServed, borong: this.borong.served, ...this.stats }; }
    changed() { if (!this.tutorial && this.phase === 'playing') this.emit('stats', this.liveStats()); }
    act(kind, ref, emoji) { this.emit('act', kind, ref, emoji || '', this.actor); }

    // -------------------------------------------------------------- cooking
    cook(st) {
      if (!this.playing) return false;
      if (st.cooking) {
        // Stirring speeds things up.
        st.progress = Math.min(0.999, st.progress + 0.07 * (this.stirMult || 1));
        this.act('cook', 'p:' + st.p.id);
        this.emit('stir', st);
        return true;
      }
      if (st.ready >= st.cap) return this.deny('p:' + st.p.id, 'Tray full!', 'full');
      st.cooking = true;
      st.progress = 0;
      this.act('cook', 'p:' + st.p.id);
      this.emit('cook', st);
      return true;
    }

    cooked(st) {
      st.cooking = false;
      st.progress = 0;
      st.ready = Math.min(st.cap, st.ready + st.p.batch);
      this.stats.cooked += st.p.batch;
      this.emit('ready', st);
      this.sticker('food:' + st.p.id); // your own dishes aren't in the album
      this.changed();
      if (!this.tutorial && this.rng() < 0.08) this.addDirt('counter');
    }

    /** Combine one of each ingredient. loud: the player tapped the dish itself. */
    merge(m, loud) {
      if (!this.playing) return false;
      const ref = 'p:' + m.p.id;
      if (m.ready >= m.cap) return loud ? this.deny(ref, 'Plate full!', 'full') : false;
      if (m.a.ready <= 0 || m.b.ready <= 0) {
        return loud ? this.deny(ref, 'Need ' + [m.a, m.b].filter((x) => x.ready <= 0).map((x) => x.p.emoji).join(' + '), 'nope') : false;
      }
      m.a.ready--;
      m.b.ready--;
      m.ready++;
      this.stats.merged++;
      this.act('cook', ref);
      this.emit('merge', m, !!loud);
      this.sticker('merge:' + m.p.id);
      this.changed();
      return true;
    }

    // -------------------------------------------------------------- cargo
    order(sh) {
      if (!this.playing) return false;
      const ref = 'p:' + sh.p.id;
      if (sh.truck > 0) return this.deny(ref, 'Truck is on the way');
      if (sh.ready >= sh.cap) return this.deny(ref, 'Shelf is full', 'full');
      if (this.wallet < sh.crate) return this.deny(ref, `Need 🪙${sh.crate}`, 'nope');
      this.spent += sh.crate;
      this.stats.crates++;
      this.act('cook', ref);
      this.emit('crate', sh);
      this.changed();
      if (this.closed) this.deliver(sh); // the truck parks right at the front
      else sh.truck = sh.truckDur;
      return true;
    }
    deliver(sh) {
      sh.truck = 0;
      sh.ready = Math.min(sh.cap, sh.ready + WR.CRATE_SIZE);
      if (this.phase === 'playing') this.emit('delivered', sh);
    }

    // -------------------------------------------------------------- serving
    give(c, st, n) {
      const line = c.order.find((l) => l.pid === st.p.id);
      st.ready -= n;
      line.got += n;
      this.act('carry', 'c:' + c.id, st.p.emoji);
      this.emit('give', c, st, n);
      if (st.shelf) {
        this.stats.shelfSold += n;
        this.sticker('shelf:' + st.p.id);
        if (st.ready === 0) this.emit('soldout', st);
      }
      if (c.order.every((l) => need(l) === 0)) this.paid(c);
    }

    /** Hand over whatever is in stock for this customer. */
    serveCustomer(c, tapped) {
      if (!this.playing || !c || c.done) return false;
      let gave = false;
      const hand = (st, line) => {
        const n = Math.min(need(line), st.ready);
        if (n > 0) { this.give(c, st, n); gave = true; }
      };
      for (const line of c.order) { if (c.done) break; hand(this.byId[line.pid], line); }
      // Then plate the merged dishes they still need, if the ingredients are there.
      for (const line of c.order) {
        if (c.done) break;
        const st = this.byId[line.pid];
        if (!st.merge) continue;
        while (need(line) > st.ready && this.merge(st, false));
        hand(st, line);
      }
      if (!gave && tapped) this.deny('c:' + c.id, '', 'nope');
      return gave;
    }

    /** Give this food to the most impatient customers who want it. */
    serve(st) {
      if (!this.playing) return false;
      const ref = 'p:' + st.p.id;
      const wanting = this.byUrgency().filter((c) => c.order.some((l) => l.pid === st.p.id && need(l) > 0));
      if (st.merge && st.ready <= 0 && wanting.length && !this.canMerge(st)) return this.merge(st, true);
      if (st.ready <= 0 && !(st.merge && wanting.length)) return this.deny(ref, st.shelf ? 'Sold out — order cargo!' : st.merge ? 'Tap the dish to combine' : 'Nothing ready');
      if (!wanting.length) return this.deny(ref, 'Nobody wants this');
      for (const c of wanting) {
        const line = c.order.find((l) => l.pid === st.p.id);
        if (st.merge) while (st.ready < need(line) && this.merge(st, false));
        if (st.ready <= 0) break;
        this.give(c, st, Math.min(need(line), st.ready));
      }
      return true;
    }

    serveUrgent() {
      if (!this.playing) return false;
      for (const c of this.byUrgency()) if (this.serveCustomer(c, false)) return true;
      return this.deny('', '', 'nope');
    }

    /** What a finished order pays. */
    price(c, frac) {
      const base = c.order.reduce((sum, l) => sum + this.byId[l.pid].price * l.qty, 0);
      const tip = base * 0.6 * frac * this.tipMult * (this.cleanliness / 100);
      const sp = c.sp || {};
      const mult = (1 + Math.min(this.combo, 25) * 0.04)
        * (c.vip ? 2.5 : 1)
        * (this.rush ? 1.5 : 1)
        * this.payMult
        * (this.bloggerLeft > 0 ? 3 : 1)
        * (this.eventOn('happy') ? 2 : 1)
        * (c.borong ? WR.BORONG.pay : 1)
        * (sp.pay || 1)
        * (sp.effect === 'combo' ? Math.min(3, 1 + this.combo * 0.1) : 1)
        * (this.partyT > 0 ? 1.25 : 1);
      return Math.max(1, Math.round((base + tip) * mult));
    }

    paid(c) {
      c.done = true;
      const frac = clamp(c.patience / c.max, 0, 1);
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      const total = this.price(c, frac);
      if (this.bloggerLeft > 0) this.bloggerLeft--;
      this.coins += total;
      this.served++;
      if (this.net) {
        const who = this.actor || this.net.me;
        const t = this.team[who] || (this.team[who] = { served: 0, coins: 0 });
        t.served++;
        t.coins += total;
      }
      if (c.vip) this.vipServed++;
      if (frac > 0.6) this.stats.perfect++;
      this.emit('paid', c, total, frac);
      if (c.sp) { this.special(c, frac); this.sticker('cust:' + c.sp.id); }
      if (c.vip) this.sticker('cust:vip');
      if (c.borong) {
        this.sticker('cust:borong');
        this.borong.served++;
        this.borong.coins += total;
        this.emit('borongPaid', total);
      }
      this.changed();
      if (this.combo >= 5 && this.combo % 5 === 0) {
        const bonus = this.combo * 2;
        this.coins += bonus;
        this.emit('combo', this.combo, bonus);
      }
      this.leave(c, 'happy');
    }

    /** What a special customer does once you finish their order. */
    special(c, frac) {
      const sp = c.sp;
      const at = 'c:' + c.id;
      this.stats.special++;
      switch (sp.effect) {
        case 'friends':
          this.say(at, '🗣️ "Ibu-ibu, ke sini!"', 'info', 'Bu RT tells her friends');
          for (const t of [0.7, 1.5]) this.after(t, () => { if (this.phase === 'playing' && !this.closed) this.spawn({ force: true, friend: true }); });
          break;
        case 'viral':
          if (frac > 0.6) {
            this.bloggerLeft = Math.max(this.bloggerLeft, 3);
            this.emit('announce', '🤳 VIRAL!', 'Sasa posted your warung — the next 3 customers pay x3!');
          } else this.say(at, '🤳 "Lumayan…"', 'info', 'A so-so post');
          break;
        case 'calm':
          // Everyone waiting calms down: +40% of their patience back.
          for (const o of this.waiting()) o.patience = Math.min(o.max, o.patience + o.max * 0.4);
          this.say(at, '🚨 "Harap tenang!"', 'info', 'Everyone waits longer');
          break;
        case 'combo':
          this.say(at, '⚡ POW!', 'coin', `Combo x${this.combo} power`);
          break;
        case 'party':
          this.partyT = WR.PARTY_SECONDS;
          this.spawnT = Math.min(this.spawnT, 0.6);
          this.emit('party', true);
          this.emit('announce', '🎤 GOYANG!', `Party time: for ${WR.PARTY_SECONDS} seconds customers come faster and pay +25%!`);
          break;
        case 'clean': {
          const n = Math.min(3, this.dirt.length);
          for (const d of this.dirt.slice(0, n)) { d.hp = 1; this.clean(d, true); }
          this.say(at, '🧯 Swoosh!', 'info', n ? `Cleaned ${n} mess${n > 1 ? 'es' : ''}` : 'Already clean!');
          break;
        }
        case 'wedding':
          this.combo += 3;
          this.bestCombo = Math.max(this.bestCombo, this.combo);
          this.say(at, '💍 +3 combo!', 'coin', 'Selamat menempuh hidup baru!');
          break;
        case 'crops': {
          let got = 0;
          for (const sh of this.shelf) { const add = Math.min(3, sh.cap - sh.ready); sh.ready += add; got += add; }
          this.say(at, '🌾 Fresh from the farm!', 'info', got ? `+${got} shelf goods` : 'Your shelf is full');
          break;
        }
        default:
          if (sp.id === 'critic' && frac > 0.6) this.say(at, '⭐⭐⭐⭐⭐', 'coin', '"Luar biasa!"');
      }
    }

    walkOut(c) {
      c.done = true;
      this.lost++;
      const before = this.combo;
      this.combo = 0;
      this.emit('angry', c, before);
      if (c.sp && c.sp.effect === 'viral') {
        // A bad review keeps people away for a little while.
        this.quietT = 7;
        this.spawnT = Math.max(this.spawnT, 3);
        this.say('c:' + c.id, '📉 Bad review!', 'bad', 'Fewer customers for a moment');
      }
      if (c.borong) { this.borong.lost++; this.say('c:' + c.id, 'Tante Borong is upset!', 'bad', 'Hmph! 💅'); }
      this.leave(c, 'angry');
    }

    leave(c, how) {
      if (c.sp && this.specials[c.sp.id]) this.specials[c.sp.id].here = false;
      const seat = c.seat;
      seat.customer = null;
      seat.freeAt = this.elapsed + (how === 'happy' ? 0.5 : 0.9);
      this.emit('leave', c, how);
      if (!this.tutorial && this.rng() < (how === 'happy' ? Math.min(0.38, 0.18 + 0.01 * this.level) : 0.65)) {
        this.after(0.5, () => { if (this.phase === 'playing') this.addDirt('street', seat.i); });
      }
      // A free seat after a long wait: let the next customer in quickly.
      if (this.spawnT > 1.2) this.spawnT = this.rand(0.5, 1.2);
    }

    // -------------------------------------------------------------- customers arriving
    normalOrder() {
      const progress = this.elapsed / WR.CONFIG.roundSeconds;
      const cooked = this.stations.map((s) => s.p);
      const goods = this.shelf.map((s) => s.p);
      const small = this.age.lines < 3; // little chefs: smaller orders
      const maxLines = Math.min(cooked.length + goods.length, this.age.lines, progress < 0.25 ? 1 : progress < 0.6 ? 2 : 3);
      const r = this.rng();
      const lines = clamp(r < 0.5 ? 1 : r < 0.85 ? 2 : 3, 1, maxLines);
      // Newer (better) products are asked for more, so upgrades matter. Shelf goods are about a third.
      const pool = [
        ...cooked.flatMap((p, i) => Array(2 + Math.floor(i / 2) * 2).fill(p)),
        ...goods.flatMap((p) => Array(Math.max(1, Math.round((cooked.length * 1.2) / Math.max(1, goods.length)))).fill(p)),
        ...(this.elapsed > 6 ? this.merges.flatMap((m, i) => Array(2 + (i === this.merges.length - 1 ? 1 : 0)).fill(m.p)) : []),
      ];
      const chosen = [];
      while (chosen.length < lines) {
        const p = this.pick(pool);
        if (!chosen.includes(p)) chosen.push(p);
      }
      return chosen.map((p) => {
        const st = this.byId[p.id];
        if (st.merge) return { pid: p.id, qty: !small && this.rng() < 0.15 ? 2 : 1, got: 0 };
        if (st.shelf) return { pid: p.id, qty: this.rng() < (small ? 0.12 : 0.3) ? 2 : 1, got: 0 };
        const qty = p.batch > 1 ? 1 + Math.floor(this.rng() * (small ? 2 : 3)) : this.rng() < (small ? 0.1 : 0.2 + progress * 0.2) ? 2 : 1;
        return { pid: p.id, qty, got: 0 };
      });
    }

    /** Tante Borong wants a bit of almost everything, several of each. */
    borongOrder() {
      return this.shuffle([...this.stations, ...this.shelf]).slice(0, WR.BORONG.maxLines).map((st) => ({
        pid: st.p.id, got: 0,
        qty: st.shelf ? 3 + Math.floor(this.rng() * 3) : st.p.batch > 1 ? 3 + Math.floor(this.rng() * 4) : 2 + Math.floor(this.rng() * 3),
      }));
    }

    specialOrder(sp) {
      const all = [...this.stations, ...this.shelf, ...this.merges];
      const one = (st, qty) => [{ pid: st.p.id, qty, got: 0 }];
      switch (sp.order) {
        case 'small': {
          const cheap = all.filter((s) => !s.merge && s.price <= 6);
          return one(this.pick(cheap.length ? cheap : all), 1);
        }
        case 'bulk': {
          const st = this.pick(this.stations.slice(-3));
          return one(st, st.p.batch > 1 ? 4 + Math.floor(this.rng() * 3) : 3 + Math.floor(this.rng() * 2));
        }
        case 'many': return this.shuffle(all).slice(0, 3).map((st) => ({ pid: st.p.id, qty: this.rng() < 0.35 ? 2 : 1, got: 0 }));
        case 'newest': {
          const st = this.stations[this.stations.length - 1] || all[all.length - 1];
          return one(st, st.p.batch > 1 ? 2 : 1);
        }
        case 'best': return one(all.reduce((a, b) => (b.price > a.price ? b : a)), 1);
        default: return this.normalOrder();
      }
    }

    rollSpecial() {
      if (this.elapsed < 5) return null;
      let r = this.rng();
      for (const { sp, chance } of WR.specialOdds(this.level)) {
        if (this.specials[sp.id] && this.specials[sp.id].here) continue; // one of each at a time
        if (sp.id === 'kuli' && !this.stations.length) continue;
        r -= chance;
        if (r < 0) return sp;
      }
      return null;
    }

    /** A customer sits down. o: { force, borong, friend, sp, order }. Returns the customer, or null if no seat is free. */
    spawn(o = {}) {
      const free = this.seats.filter((s) => !s.customer && (o.force || this.elapsed >= s.freeAt));
      if (!free.length) return null;
      const sp = o.borong || o.friend || o.order || this.tutorial ? null : o.sp || this.rollSpecial();
      // Tante Borong likes the middle, where everyone can see her shopping.
      const mid = (this.seats.length - 1) / 2;
      const seat = o.borong ? free.sort((a, b) => Math.abs(a.i - mid) - Math.abs(b.i - mid))[0] : this.pick(free);
      const order = o.order || (o.borong ? this.borongOrder() : sp ? this.specialOrder(sp) : this.normalOrder());
      const items = order.reduce((n, l) => n + l.qty, 0);
      const vip = !o.borong && !sp && !o.order && this.elapsed > 8 && this.rng() < 0.07;
      // Seconds a customer waits: about 26 for one item, more for bigger orders.
      const base = o.borong ? 36 + items * 3 : 22 + items * 4.2;
      const patience = o.order ? 999 : base * this.patienceMult
        * (vip ? 0.8 : 1)
        * (this.rush ? 0.9 : 1)
        * (this.eventOn('rain') ? 1.3 : 1)
        * (0.75 + 0.25 * (this.cleanliness / 100))
        * ((sp && sp.patience) || 1);
      const [face, kind] = o.borong ? [WR.BORONG.face, 'f'] : sp ? [sp.face, 'n'] : this.pick(WR.FACES);
      const name = o.borong ? WR.BORONG.name : sp ? sp.name : (o.friend ? 'Teman ' : '') + this.pick(WR.CUSTOMER_NAMES[kind]);
      const c = {
        id: ++this.uid, face, name: vip ? 'VIP ' + name : name, order, items, vip, sp: sp || null,
        borong: !!o.borong, friend: !!o.friend, patience, max: patience, seat, done: false,
      };
      seat.customer = c;
      if (sp) this.specials[sp.id] = { here: true };
      if (o.borong) this.borong.came++;
      this.emit('spawn', c);
      return c;
    }

    // -------------------------------------------------------------- the race
    updateRace() {
      const R = this.race;
      const x = clamp(this.elapsed / WR.CONFIG.roundSeconds, 0, 1);
      let max = 10;
      for (const r of R.racers) {
        if (r.you) r.count = this.versus ? this.score : this.served;
        else if (r.remote) r.count = this.rival ? this.rival.score : 0;
        else r.count = Math.max(0, r.final * raceCurve(x) + (r.ghost ? 0 : Math.sin(this.elapsed * 0.9 + r.phase) * 0.6 * x));
        max = Math.max(max, r.final, r.count);
      }
      R.len = max * 1.08;
      const you = R.racers[0];
      const place = 1 + R.racers.filter((r) => !r.you && r.count > you.count).length;
      if (place === R.place) return;
      const up = place < R.place;
      R.place = place;
      if (this.phase !== 'playing') return;
      const passed = up && R.racers.filter((r) => !r.you && r.count <= you.count).sort((a, b) => b.count - a.count)[0];
      this.emit('place', place, up, passed ? passed.name : '');
    }

    // -------------------------------------------------------------- things that happen by themselves
    startEvent(def) {
      this.event = { def, left: def.dur };
      this.eventsSeen.push(def.id);
      this.sticker('event:' + def.id);
      this.emit('event', def);
      if (def.id === 'blogger') this.bloggerLeft = 3;
      if (def.id === 'bus') {
        if (this.closed) this.say('i:seats', '🚌 The bus drove past — you were closed!', 'bad');
        else while (this.spawn({ force: true }));
      }
      if (def.id === 'cat') {
        const victims = this.stations.filter((st) => st.ready > 0).sort((a, b) => b.ready - a.ready).slice(0, 2);
        for (const st of victims) { st.ready--; this.say('p:' + st.p.id, `🐈 stole ${st.p.emoji}`, 'bad'); }
        if (!victims.length) this.say('i:stations', '🐈 found nothing to steal!', 'info');
      }
    }
    endEvent() { if (this.event) { const def = this.event.def; this.event = null; this.emit('eventEnd', def); } }
    updateEvents(dt) {
      if (this.event) {
        this.event.left -= dt;
        if (this.event.left <= 0) this.endEvent();
      } else if (this.events.length && this.eventAt.length && this.elapsed >= this.eventAt[0]) {
        this.eventAt.shift();
        const fresh = this.events.filter((e) => !this.eventsSeen.includes(e.id));
        this.startEvent(this.pick(fresh.length ? fresh : this.events));
      }
    }

    helperAct() {
      let best = null;
      let gap = 0;
      for (const st of this.stations) {
        if (st.cooking || st.ready >= st.cap) continue;
        const g = this.demand(st) - st.ready;
        if (g > gap) { gap = g; best = st; }
      }
      if (!best) return;
      best.cooking = true;
      best.progress = 0;
      this.emit('helper', best);
    }

    // -------------------------------------------------------------- dirt & cleaning
    addDirt(zone, near) {
      if (this.dirt.length >= MAX_DIRT) return null;
      let d;
      if (zone === 'lesson') d = { zone: 'street', x: 50 + (near || 0), y: 62, kind: 'trash', e: '🥤', hp: 1, r: -15 };
      else if (zone === 'street') {
        // Left behind between two stools.
        const n = this.seats.length;
        const i = near != null ? near : Math.floor(this.rng() * n);
        const edge = (i + (this.rng() < 0.5 ? 0 : 1)) / n;
        const puddle = this.rng() < 0.3;
        d = { zone, x: clamp(edge * 100 + this.rand(-6, 6), 4, 96), y: this.rand(70, 92), kind: puddle ? 'puddle' : 'trash', e: puddle ? '' : this.pick(TRASH), hp: puddle ? 2 : 1, r: Math.round(this.rand(-40, 40)) };
      } else d = { zone: 'counter', x: this.rand(18, 82), y: this.rand(25, 75), kind: 'spill', e: '', hp: 1, r: Math.round(this.rand(0, 360)) };
      d.id = ++this.uid;
      this.dirt.push(d);
      this.emit('dirt', d);
      return d;
    }

    get canClean() { return !this.paused && !this.deepClean && (this.phase === 'playing' || this.phase === 'clean'); }

    clean(d, byOther) {
      if (!d || !this.dirt.includes(d) || (!byOther && !this.canClean)) return false;
      if (!byOther) this.act('sweep', 'd:' + d.id);
      d.hp--;
      if (d.hp > 0) { this.emit('scrub', d); return true; }
      this.dirt = this.dirt.filter((x) => x !== d);
      this.stats.cleaned++;
      this.emit('cleaned', d);
      this.changed();
      if (!this.dirt.length) this.emit('sparkling');
      return true;
    }

    /** While closed: a full scrub that takes a few seconds of the day. */
    startDeepClean() {
      if (!this.closed || this.deepClean || this.paused) return false;
      if (!this.dirt.length) return this.deny('i:btn-deep-clean', 'Already sparkling ✨');
      this.deepClean = DEEP_CLEAN_SECONDS;
      this.deepTick = 0;
      this.emit('deepClean', Math.ceil(this.deepClean));
      return true;
    }
    updateDeepClean(dt) {
      const before = Math.ceil(this.deepClean);
      this.deepClean = Math.max(0, this.deepClean - dt);
      this.deepTick -= dt;
      if (this.deepTick <= 0 && this.dirt.length) {
        this.deepTick = this.deepClean / (this.dirt.length + 1);
        const d = this.dirt.shift();
        this.stats.cleaned++;
        this.act('sweep', 'd:' + d.id);
        this.emit('cleaned', d);
      }
      if (this.deepClean <= 0) {
        for (const d of this.dirt.splice(0)) { this.stats.cleaned++; this.emit('cleaned', d); }
        this.changed();
        this.emit('sparkling');
        this.emit('deepClean', 0);
      } else if (Math.ceil(this.deepClean) !== before) this.emit('deepClean', Math.ceil(this.deepClean));
    }

    // -------------------------------------------------------------- the open / closed sign
    setClosed(closed) {
      if (!this.playing || this.closed === closed || this.tutorial) return false;
      if (!closed && this.deepClean) return this.deny('i:btn-reopen', 'Finish cleaning first');
      this.closed = closed;
      this.emit('closed', closed);
      if (closed) {
        // Delivery trucks can park right at the front: everything on the way arrives now.
        for (const sh of this.shelf) if (sh.truck > 0) this.deliver(sh);
        this.say('i:closed-panel', 'Closed for a moment', 'info', 'Restock & clean!');
      } else {
        this.spawnT = 0.6;
        this.say('i:seats', 'Buka lagi!', 'race');
      }
      return true;
    }

    // -------------------------------------------------------------- stickers
    /** First time you do something that isn't in your album yet: a new sticker. */
    sticker(key) {
      if (this.net || !WR.Collect || !WR.Collect.isKey(key) || this.album.has(key)) return;
      this.album.add(key);
      this.newStickers.push(key);
      if (!this.tutorial) this.emit('sticker', key);
    }

    // -------------------------------------------------------------- time
    tickCooking(dt) {
      for (const st of this.stations) {
        if (!st.cooking) continue;
        st.progress += (dt / st.dur) * (this.eventOn('outage') ? 0.6 : 1);
        if (st.progress >= 1) this.cooked(st);
      }
    }

    tickClock() {
      const secs = Math.ceil(this.time);
      if (secs === this.lastTick) return;
      this.lastTick = secs;
      this.emit('second', secs);
    }

    tick(dt) {
      if (this.phase === 'clean') { if (this.deepClean) this.updateDeepClean(dt); return; }
      if (!this.playing || this.held) return;
      this.clock += dt;
      if (this.tutorial) { this.tickCooking(dt); return; } // the clock waits during the lesson
      for (const q of this.queue.filter((x) => x.at <= this.clock)) { this.queue.splice(this.queue.indexOf(q), 1); q.fn(); }

      this.elapsed += dt;
      this.time = Math.max(0, this.time - dt);
      if (!this.rush && this.time <= WR.CONFIG.rushSeconds) { this.rush = true; this.emit('rush'); }
      this.tickClock();
      if (this.time <= 0) { this.end(); return; }

      this.tickCooking(dt);
      this.updateEvents(dt);
      for (const sh of this.shelf) if (sh.truck > 0) { sh.truck -= dt; if (sh.truck <= 0) this.deliver(sh); }
      if (this.deepClean) this.updateDeepClean(dt);

      if (this.quietT > 0) this.quietT -= dt;
      this.spawnT -= dt * (this.partyT > 0 ? 1.4 : 1);
      if (this.partyT > 0) { this.partyT -= dt; if (this.partyT <= 0) this.emit('party', false); }
      if (this.closed) this.spawnT = Math.max(this.spawnT, 0.6);
      else if (this.spawnT <= 0) this.spawnT = this.spawn() ? this.nextSpawn() : 0.15; // no seat free: try again shortly
      // Tante Borong comes at her time, as soon as a seat is free and you're open.
      if (this.borongAt.length && this.elapsed >= this.borongAt[0] && !this.closed && this.spawn({ borong: true })) this.borongAt.shift();

      for (const c of this.waiting()) { c.patience -= dt; if (c.patience <= 0) this.walkOut(c); }
      if (this.helperLvl) {
        this.helperT -= dt;
        if (this.helperT <= 0) { this.helperT = WR.HELPER_INTERVAL[this.helperLvl]; this.helperAct(); }
      }
      this.updateRace();
      const stars = this.starT.filter((t) => this.served >= t).length;
      if (stars > this.stars) { this.stars = stars; this.emit('star', stars); }
    }

    /** Seconds until the next customer: 2.9 at the start of the day, 1.7 at the end. */
    nextSpawn() {
      const base = 2.9 - 1.2 * (this.elapsed / WR.CONFIG.roundSeconds);
      return base * this.spawnMult
        * (this.rush ? 0.6 : 1)
        * this.rand(0.75, 1.25)
        * (this.eventOn('festival') ? 0.5 : this.eventOn('rain') ? 1.6 : 1)
        * (this.quietT > 0 ? 2 : 1);
    }

    /** The real day starts after the lesson, with a fresh clock. */
    endTutorial() {
      this.tutorial = null;
      const R = WR.CONFIG.roundSeconds;
      Object.assign(this, { time: R, elapsed: 0, lastTick: Math.ceil(R), spawnT: 0.8, eventAt: [this.rand(30, 40), this.rand(55, 65)].filter((t) => t < R - 8) });
    }

    savedDirt() {
      const r1 = (v) => Math.round(v * 10) / 10;
      return this.dirt.map(({ zone, x, y, kind, e, hp, r }) => ({ zone, x: r1(x), y: r1(y), kind, e, hp, r }));
    }

    /** The day is over. Emits "end" with everything the results screen needs. */
    end() {
      if (this.phase === 'over') return null;
      this.tutorial = null;
      this.phase = 'over';
      this.closed = false;
      this.deepClean = 0;
      for (const sh of this.shelf) if (sh.truck > 0) this.deliver(sh); // already paid for
      this.endEvent();
      this.updateRace();
      const result = {
        served: this.served, coins: this.coins, spent: this.spent, combo: this.bestCombo, lost: this.lost, vip: this.vipServed,
        place: this.race.place, racers: this.race.racers.length,
        raceLine: this.race.racers.map((r) => ({ name: r.you ? 'You' : r.name, icon: r.icon, count: Math.round(r.count), you: !!r.you })).sort((a, b) => b.count - a.count || b.you - a.you),
        shelf: Object.fromEntries(this.shelf.map((sh) => [sh.p.id, sh.ready])),
        dirt: this.savedDirt(), clean: Math.round(this.cleanliness),
        borong: { ...this.borong }, stats: this.liveStats(), events: this.eventsSeen.slice(),
        stars: this.starT.filter((t) => this.served >= t).length, stickers: this.newStickers.slice(),
      };
      if (this.net) {
        result.mode = this.net.mode;
        result.team = Object.fromEntries(Object.entries(this.team).map(([k, v]) => [k, { ...v }]));
        result.score = this.score;
        result.rival = this.rival ? { ...this.rival } : null;
      }
      this.emit('end', result);
      return result;
    }
  }

  Day.need = need;
  WR.Day = Day;
})();
