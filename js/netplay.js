// One day shared online. Co-op: the host's device runs the day and sends what everyone should see a few
// times a second; guests show it and send their taps to the host. Versus: both run their own day and
// swap scores. Rooms and connections are in net.js, the lobby in multi.js.
(function () {
  const r1 = (v) => Math.round(v * 10) / 10;
  const num = (v) => Number(v) || 0;
  const KINDS = { t: 'trash', p: 'puddle', s: 'spill' };
  let sendT = 0;
  let fx = []; // host: happenings to pass on with the next snapshot
  let seq = 0;

  const isGuest = (d) => !!(d && d.net && d.net.mode === 'coop' && !d.net.host);
  const isHost = (d) => !!(d && d.net && d.net.mode === 'coop' && d.net.host);

  /** Get a day ready to be shared. */
  function share(day) {
    sendT = 0;
    fx = [];
    seq = 0;
    if (!isHost(day)) return;
    day.on('give', (c, st) => fx.push(['give', st.p.id, c.id]));
    day.on('paid', (c, total, frac) => fx.push(['pay', c.id, total, Math.round(frac * 100)]));
    day.on('angry', (c, combo) => fx.push(['angry', c.id, combo]));
    day.on('combo', (n, bonus) => fx.push(['combo', n, bonus]));
    day.on('borongPaid', (total) => fx.push(['borong', total]));
    day.on('announce', (title, sub) => fx.push(['ann', title, sub]));
    day.on('say', (ref, text, cls, sub) => fx.push(['f', ref, text, cls, sub]));
    day.on('act', (kind, ref, emoji, who) => day.net.room.toAll({ t: 'chef', who: who || day.net.me, k: kind, r: ref, e: emoji }));
  }

  /** Everything the guests need to draw, as small as possible. */
  function snapshot(d) {
    return {
      t: 's', q: ++seq,
      tm: r1(d.time), el: r1(d.elapsed), co: d.coins, sp: d.spent, sv: d.served, cb: d.combo,
      ru: d.rush ? 1 : 0, cl: d.closed ? 1 : 0, dc: Math.ceil(d.deepClean), pa: d.partyT > 0 ? 1 : 0,
      ev: d.event ? [d.event.def.id, r1(d.event.left)] : 0,
      st: d.stations.map((s) => [s.ready, s.cooking ? Math.round(s.progress * 1000) : -1]),
      sh: d.shelf.map((s) => [s.ready, Math.round(s.truck * 10)]),
      mg: d.merges.map((m) => m.ready),
      cu: d.seats.map(({ customer: c }) => (!c || c.done ? 0 : [c.id, c.face, c.name, (c.vip ? 1 : 0) | (c.borong ? 2 : 0) | (c.friend ? 4 : 0), c.sp ? c.sp.id : '', c.order.map((l) => [l.pid, l.qty, l.got]), Math.round(c.patience * 10), Math.round(c.max * 10)])),
      di: d.dirt.map((x) => [x.id, x.zone === 'street' ? 's' : 'c', r1(x.x), r1(x.y), x.kind[0], x.e, x.hp, x.r]),
      tw: Object.fromEntries(Object.entries(d.team).map(([k, v]) => [k, v.served])),
      fx: fx.splice(0),
    };
  }

  /** Called every frame: send scores (Versus) or a snapshot (Co-op host) when it's time. */
  function tick(d, dt) {
    if (!d.net || isGuest(d)) return;
    sendT -= dt;
    if (sendT > 0) return;
    const room = d.net.room;
    if (d.versus) {
      sendT = 0.5;
      room.toAll({ t: 'vs', score: d.score, served: d.served, combo: d.combo });
      return;
    }
    // Slower when a guest is on the relay.
    sendT = d.net.players.some((p) => p.id !== d.net.me && room.linkState(p.id) !== 'p2p') ? 0.2 : 0.125;
    room.toAll(snapshot(d));
  }

  // ------------------------------------------------------------------ guest: showing the host's day
  const LATER = { pay: 1, angry: 1 };
  function playFx(d, f) {
    const [k, a, b, c2, e] = f;
    const c = k === 'give' ? d.customer(num(b)) : LATER[k] ? d.customer(num(a)) : null;
    const go = (how) => { c.done = true; if (c.seat.customer === c) c.seat.customer = null; d.emit('leave', c, how); };
    if (k === 'give' && c && d.byId[a]) { const l = c.order.find((x) => x.pid === a); if (l) l.got = l.qty; d.emit('give', c, d.byId[a], 1); }
    else if (k === 'pay' && c) { d.emit('paid', c, num(b), num(c2) / 100); go('happy'); }
    else if (k === 'angry' && c) { d.emit('angry', c, num(b)); go('angry'); }
    else if (k === 'combo') d.emit('combo', num(a), num(b));
    else if (k === 'borong') d.emit('borongPaid', num(a));
    else if (k === 'ann') d.emit('announce', String(a), String(b || ''));
    else if (k === 'f') d.say(String(a), String(b || ''), /^[\w-]*$/.test(c2) ? c2 : '', String(e || ''));
  }

  function apply(d, m) {
    if (d.phase === 'over' || !(m.q > (d.snapQ || 0))) return;
    d.snapQ = m.q;
    for (const f of Array.isArray(m.fx) ? m.fx : []) { try { playFx(d, f); } catch (e) { console.warn('fx', e); } }
    d.time = num(m.tm); d.elapsed = num(m.el); d.coins = num(m.co); d.spent = num(m.sp); d.served = num(m.sv); d.combo = num(m.cb);
    d.bestCombo = Math.max(d.bestCombo, d.combo);
    if (m.ru && !d.rush) { d.rush = true; d.emit('rush'); }
    if (!!m.cl !== d.closed) { d.closed = !!m.cl; d.emit('closed', d.closed); }
    if (num(m.dc) !== d.deepClean) { d.deepClean = num(m.dc); d.emit('deepClean', d.deepClean); }
    if (!!m.pa !== d.partyT > 0) { d.partyT = m.pa ? 1 : 0; d.emit('party', !!m.pa); }
    if (Array.isArray(m.ev)) {
      if (!d.eventOn(m.ev[0])) { const def = WR.EVENTS.find((e) => e.id === m.ev[0]); if (def) { d.event = { def, left: 0 }; d.emit('event', def); } }
      if (d.event) d.event.left = num(m.ev[1]);
    } else d.endEvent();

    (m.st || []).forEach(([ready, prog], i) => {
      const st = d.stations[i];
      if (!st) return;
      const done = st.cooking && prog < 0 && ready > st.ready;
      st.ready = num(ready);
      st.cooking = prog >= 0;
      st.progress = prog >= 0 ? prog / 1000 : 0;
      if (done) d.emit('ready', st);
    });
    (m.sh || []).forEach(([ready, truck], i) => {
      const sh = d.shelf[i];
      if (!sh) return;
      const came = sh.truck > 0 && truck <= 0 && ready > sh.ready;
      sh.ready = num(ready);
      sh.truck = num(truck) / 10;
      if (came) d.emit('delivered', sh);
    });
    (m.mg || []).forEach((r, i) => { if (d.merges[i]) d.merges[i].ready = num(r); });

    (m.cu || []).forEach((e, i) => {
      const seat = d.seats[i];
      if (!seat) return;
      let c = seat.customer;
      if (c && (!e || c.id !== e[0])) { c.done = true; seat.customer = null; d.emit('leave', c, 'happy'); c = null; }
      if (!Array.isArray(e)) return;
      const lines = (Array.isArray(e[5]) ? e[5] : []).filter((l) => d.byId[l[0]]);
      if (!lines.length) return;
      if (c) {
        lines.forEach((l, j) => { if (c.order[j]) c.order[j].got = num(l[2]); });
        c.patience = e[6] / 10;
        c.max = e[7] / 10;
        d.emit('orderChanged', c);
        return;
      }
      c = {
        id: num(e[0]), face: String(e[1] || '🙂').slice(0, 16), name: String(e[2] || '').slice(0, 40), vip: !!(e[3] & 1), borong: !!(e[3] & 2), friend: !!(e[3] & 4),
        sp: (e[4] && WR.SPECIALS.find((x) => x.id === e[4])) || null,
        order: lines.map(([pid, qty, got]) => ({ pid, qty: num(qty) || 1, got: num(got) })), patience: e[6] / 10, max: e[7] / 10, seat, done: false,
      };
      c.items = c.order.reduce((n, l) => n + l.qty, 0);
      seat.customer = c;
      d.emit('spawn', c);
    });

    // Messes: add new ones, drop the cleaned ones.
    const want = new Map((m.di || []).map((x) => [num(x[0]), x]));
    for (const x of d.dirt.slice()) if (!want.has(x.id)) { d.dirt = d.dirt.filter((y) => y !== x); d.emit('cleaned', x); }
    for (const [id, a] of want) {
      if (d.swept && d.swept[id] > performance.now()) continue; // you just cleaned it
      const x = d.dirt.find((y) => y.id === id);
      if (x) { x.hp = num(a[6]) || 1; continue; }
      const pct = (v) => Math.max(0, Math.min(100, num(v)));
      const mess = { id, zone: a[1] === 's' ? 'street' : 'counter', x: pct(a[2]), y: pct(a[3]), kind: KINDS[a[4]] || 'trash', e: String(a[5] || '').slice(0, 4), hp: num(a[6]) || 1, r: num(a[7]) };
      d.dirt.push(mess);
      d.emit('dirt', mess);
    }
    if (m.tw && typeof m.tw === 'object') d.team = Object.fromEntries(Object.entries(m.tw).map(([k, v]) => [k, { served: num(v), coins: 0 }]));
    d.stars = d.starT.filter((t) => d.served >= t).length;
  }

  /** Guest: keep the clocks and bars moving between snapshots. */
  function mirror(d, dt) {
    if (d.phase !== 'playing') return;
    d.elapsed += dt;
    d.time = Math.max(0, d.time - dt);
    d.tickClock();
    for (const st of d.stations) if (st.cooking) st.progress = Math.min(0.999, st.progress + (dt / st.dur) * (d.eventOn('outage') ? 0.6 : 1));
    for (const sh of d.shelf) if (sh.truck > 0) sh.truck = Math.max(0.01, sh.truck - dt);
    for (const c of d.waiting()) c.patience = Math.max(0, c.patience - dt);
    if (d.event) d.event.left = Math.max(0, d.event.left - dt);
    d.updateRace();
  }

  /** Guest taps: a quick check here, then the host decides. */
  function guestActions(d) {
    const ask = (m) => d.net.room.toAll({ t: 'act', ...m });
    const go = (kind, ref, emoji) => WR.Stage.chefGo(kind, ref, emoji);
    const ref = (st) => 'p:' + st.p.id;
    const live = () => d.phase === 'playing';
    return {
      cook(st) {
        if (!live()) return;
        if (!st.cooking && st.ready >= st.cap) { d.deny(ref(st), 'Tray full!', 'full'); return; }
        ask({ a: 'cook', p: st.p.id });
        go('cook', ref(st));
        if (st.cooking) { st.progress = Math.min(0.999, st.progress + 0.07); d.emit('stir', st); } else { st.cooking = true; st.progress = 0; d.emit('cook', st); }
      },
      serve(st) {
        if (!live()) return;
        const wanted = d.demand(st) > 0;
        if (st.ready <= 0 && !(st.merge && wanted && d.canMerge(st))) { d.deny(ref(st), st.shelf ? 'Sold out — order cargo!' : 'Nothing ready'); return; }
        if (!wanted) { d.deny(ref(st), 'Nobody wants this'); return; }
        ask({ a: 'serve', p: st.p.id });
      },
      merge(m) {
        if (!live()) return;
        if (d.demand(m) > 0 && (m.ready > 0 || d.canMerge(m))) { ask({ a: 'serve', p: m.p.id }); return; }
        if (!d.canMerge(m)) { d.deny(ref(m), m.ready >= m.cap ? 'Plate full!' : 'Need ' + [m.a, m.b].filter((x) => x.ready <= 0).map((x) => x.p.emoji).join(' + '), 'nope'); return; }
        ask({ a: 'merge', p: m.p.id });
        go('cook', ref(m));
      },
      order(sh) {
        if (!live()) return;
        if (sh.truck > 0) { d.deny(ref(sh), 'Truck is on the way'); return; }
        if (sh.ready >= sh.cap) { d.deny(ref(sh), 'Shelf is full', 'full'); return; }
        if (d.wallet < sh.crate) { d.deny(ref(sh), `Need 🪙${sh.crate}`, 'nope'); return; }
        ask({ a: 'cargo', p: sh.p.id });
        go('cook', ref(sh));
      },
      customer(c) {
        if (!live() || c.done) return;
        const line = c.order.find((l) => d.canGive(l));
        if (!line) { d.deny('c:' + c.id, '', 'nope'); return; }
        ask({ a: 'cust', id: c.id });
        go('carry', 'c:' + c.id, d.byId[line.pid].p.emoji);
      },
      clean(x) {
        if (!live()) return;
        ask({ a: 'clean', id: x.id });
        go('sweep', 'd:' + x.id);
        x.hp--;
        if (x.hp > 0) { d.emit('scrub', x); return; }
        (d.swept = d.swept || {})[x.id] = performance.now() + 3000;
        d.dirt = d.dirt.filter((y) => y !== x);
        d.emit('cleaned', x);
      },
      urgent() { if (live()) ask({ a: 'urgent' }); },
      closed(v) { if (live()) ask({ a: 'close', v: v ? 1 : 0 }); },
      deep() { if (live()) ask({ a: 'deep' }); },
    };
  }

  /** Host: a guest tapped something. Do it as if you did, but it's their chef that walks. */
  function remoteAct(d, from, m) {
    d.actor = from;
    try {
      const st = typeof m.p === 'string' ? d.byId[m.p] : null;
      if (m.a === 'cook' && st && !st.merge && !st.shelf) d.cook(st);
      else if (m.a === 'serve' && st) d.serve(st);
      else if (m.a === 'cust') d.serveCustomer(d.customer(num(m.id)), false);
      else if (m.a === 'urgent') d.serveUrgent();
      else if (m.a === 'cargo' && st && st.shelf) d.order(st);
      else if (m.a === 'merge' && st && st.merge) d.merge(st, false);
      else if (m.a === 'clean') d.clean(d.dirt.find((x) => x.id === num(m.id)));
      else if (m.a === 'close') d.setClosed(!!m.v);
      else if (m.a === 'deep') d.startDeepClean();
    } finally { d.actor = null; }
  }

  /** A message from someone in the room. */
  function receive(d, from, m) {
    if (!d || !d.net || !m) return;
    const fromHost = from === d.net.room.hostId;
    if (m.t === 'vs' && d.versus) d.rival = { score: Math.max(0, num(m.score)), served: Math.max(0, num(m.served)), combo: num(m.combo) };
    else if (m.t === 'chef' && isGuest(d) && fromHost && m.who !== d.net.me) WR.Stage.chefGo(String(m.k), String(m.r || ''), String(m.e || '').slice(0, 8), String(m.who));
    else if (m.t === 'act' && isHost(d)) remoteAct(d, from, m);
    else if (m.t === 's' && isGuest(d) && fromHost) apply(d, m);
  }

  /** Host: the final numbers, for everyone. */
  function finish(d, result) {
    if (!isHost(d)) return;
    d.net.room.toAll(snapshot(d));
    const { served, coins, spent, combo, lost, place, racers, raceLine, stars, team, events } = result;
    d.net.room.toAll({ t: 'end', r: { served, coins, spent, combo, lost, place, racers, raceLine, stars, team, events } });
  }
  /** Guest: the host's final numbers as a result. */
  function guestResult(r) {
    const n = (k) => Math.max(0, num(r && r[k]));
    return {
      mode: 'coop', served: n('served'), coins: n('coins'), spent: n('spent'), combo: n('combo'), lost: n('lost'), place: n('place') || 1, racers: n('racers') || 1, stars: n('stars'),
      raceLine: Array.isArray(r && r.raceLine) ? r.raceLine.slice(0, 6) : [], team: (r && r.team) || {}, events: Array.isArray(r && r.events) ? r.events : [],
    };
  }

  WR.Netplay = { isGuest, isHost, share, snapshot, tick, apply, mirror, guestActions, receive, finish, guestResult };
})();
