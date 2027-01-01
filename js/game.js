// Runs a day: connects the simulation (engine.js) to the screen (stage.js), Mbok Darmi (lesson.js),
// the keyboard and, online, to your friends (netplay.js). Also the clean-up mode between days.
(function () {
  let D = null; // the day being played
  let hooks = {};
  let raf = 0;
  let last = 0;
  let acts = {}; // what taps do

  function loop(now) {
    if (!D) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (WR.Netplay.isGuest(D)) WR.Netplay.mirror(D, dt);
    else D.tick(dt);
    if (!D) return;
    if (D.phase === 'playing') WR.Netplay.tick(D, dt);
    WR.Lesson.tick(dt);
    WR.Stage.render();
    if (D && D.phase !== 'over') raf = requestAnimationFrame(loop);
  }
  function run() {
    cancelAnimationFrame(raf);
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }

  const own = (d) => ({
    cook: (st) => d.cook(st),
    serve: (st) => d.serve(st),
    // One tap on a merged dish does the sensible thing: serve it if someone wants it, else combine.
    merge: (m) => (d.demand(m) > 0 && (m.ready > 0 || d.canMerge(m)) ? d.serve(m) : d.merge(m, true)),
    order: (sh) => d.order(sh),
    customer: (c) => d.serveCustomer(c, true),
    clean: (x) => d.clean(x),
    urgent: () => d.serveUrgent(),
    closed: (v) => d.setClosed(v),
    deep: () => d.startDeepClean(),
  });

  function countdown(day) {
    const steps = ['3', '2', '1', 'BUKA!'];
    const next = (i) => {
      if (D !== day || day.phase !== 'countdown') return;
      WR.Stage.countdown(steps[i], i === 3 ? 'go' : '');
      WR.audio.sfx[i < 3 ? 'count' : 'go']();
      if (i < 3) { setTimeout(next, 650, i + 1); return; }
      day.phase = 'playing';
      WR.audio.startMusic();
      setTimeout(() => WR.Stage.hideCountdown(), 700);
      setTimeout(() => { if (D === day) WR.Lesson.dayStart(); }, 800);
    };
    next(0);
  }

  /** The day is over: customers leave, the shutters come down, then the results. */
  function closing(day, result) {
    WR.Lesson.leave();
    WR.Stage.render();
    WR.audio.stopMusic();
    WR.audio.setTempo(1);
    WR.audio.sfx.end();
    day.waiting().forEach((c) => WR.Stage.dropCustomer(c, 'bye'));
    WR.Stage.countdown('TUTUP!', 'closing');
    setTimeout(() => {
      if (D !== day) return;
      WR.Stage.hideCountdown();
      document.body.classList.remove('rush', 'fever', 'party', 'shop-closed', 'online');
      D = null;
      if (hooks.onEnd) hooks.onEnd(result);
    }, 1500);
  }

  WR.Game = {
    /**
     * Start a day. h: { onEnd(result), onStat(numbers), onTutorialDone() }. info: race opponents.
     * opts: { tutorial, net: { mode, host, room, me, players } }.
     */
    start(profile, h, info, opts = {}) {
      hooks = h || {};
      const day = new WR.Day(profile, info, { net: opts.net });
      D = day;
      acts = WR.Netplay.isGuest(day) ? WR.Netplay.guestActions(day) : own(day);
      WR.Stage.mount(day, acts);
      if (WR.Decor) WR.Decor.render(profile);
      document.body.classList.toggle('online', !!day.net);
      WR.Netplay.share(day);
      day.on('orderChanged', (c) => WR.Stage.drawOrder(c));
      day.on('stats', (s) => { if (hooks.onStat) hooks.onStat(s); });
      day.on('end', (r) => { WR.Netplay.finish(day, r); closing(day, r); });
      const teach = !!opts.tutorial && !day.net;
      if (teach) day.phase = 'playing';
      WR.Lesson.join(day, () => { if (hooks.onTutorialDone) hooks.onTutorialDone(); });
      run();
      if (teach) setTimeout(() => { if (D === day) WR.Lesson.teach(); }, 350);
      else countdown(day);
    },
    /** Draw the stall without starting a day (for arranging furniture). */
    preview(profile) {
      if (D) return;
      WR.Stage.mount(new WR.Day(profile, null), {}, true);
      if (WR.Decor) WR.Decor.render(profile);
    },
    /** Clean-up mode between days: tap trash, then finishClean() returns what's left. */
    clean(profile, h) {
      if (D) return;
      hooks = h || {};
      D = new WR.Day(profile, null);
      D.phase = 'clean';
      acts = own(D);
      WR.Stage.mount(D, acts);
      document.body.classList.add('cleaning');
      if (WR.Decor) WR.Decor.render(profile);
      const day = D;
      day.on('cleaned', () => { if (hooks.onClean) hooks.onClean(day.cleanliness); });
      run();
    },
    finishClean() {
      if (!D || D.phase !== 'clean') return null;
      const left = D.savedDirt();
      cancelAnimationFrame(raf);
      D = null;
      document.body.classList.remove('cleaning');
      return left;
    },
    get running() { return !!D && (D.phase === 'countdown' || D.phase === 'playing'); },
    get cleaning() { return !!D && D.phase === 'clean'; },
    get paused() { return !!D && D.paused; },
    get online() { return !!D && !!D.net; },
    get closed() { return !!D && D.closed; },
    setClosed(v) { if (D) acts.closed(v); },
    toggleClosed() { if (D) acts.closed(!D.closed); },
    deepClean() { if (D) acts.deep(); },
    pause() {
      if (!D || D.phase !== 'playing' || D.paused || D.net) return false; // friends can't be paused
      D.paused = true;
      WR.audio.stopMusic();
      return true;
    },
    resume() {
      if (!D || !D.paused) return;
      D.paused = false;
      last = performance.now();
      if (!D.tutorial) WR.audio.startMusic();
      if (D.rush) WR.audio.setTempo(1.35);
    },
    /** Close the warung early: the day ends now and counts. */
    closeEarly() { if (D && D.phase === 'playing') { D.paused = false; D.end(); } },
    /** Stop without results (the room is gone). */
    abort() {
      if (!D) return;
      cancelAnimationFrame(raf);
      WR.Lesson.leave();
      WR.audio.stopMusic();
      D = null;
      WR.Stage.clear();
      WR.Stage.hideCountdown();
    },
    /** A key was pressed during a day. Returns true if it did something. */
    key(k, shift) {
      if (!D || !D.playing) return false;
      const at = (keys, list) => { const i = keys.indexOf(k); return i >= 0 ? list[i] : null; };
      if (k === '<') k = ',';
      if (k === '>') k = '.';
      const sh = at(WR.SHELF_KEYS, D.shelf);
      if (sh) { if (shift) acts.order(sh); else acts.serve(sh); return true; }
      const ck = at(WR.COOK_KEYS, D.stations);
      if (ck) { acts.cook(ck); return true; }
      const sv = at(WR.SERVE_KEYS, D.stations);
      if (sv) { acts.serve(sv); return true; }
      const m = at(WR.MERGE_KEYS, D.merges);
      if (m) { acts.merge(m); return true; }
      if (k === ' ') { acts.urgent(); return true; }
      if (k === 'c') { acts.closed(!D.closed); return true; }
      return false;
    },

    // ---- online (see multi.js)
    onNet(from, m) { try { WR.Netplay.receive(D, from, m); } catch (e) { console.warn('net', e); } },
    /** Co-op guest: the host closed the warung. */
    endMirror(r) {
      if (!D || D.phase === 'over' || !WR.Netplay.isGuest(D)) return;
      D.phase = 'over';
      D.endEvent();
      closing(D, WR.Netplay.guestResult(r));
    },
    /** A friend left in the middle of the day. */
    netLeft(id) {
      if (!D || !D.net) return;
      WR.Stage.dropChef(id);
      if (D.versus && D.rival) D.rival.left = true;
      D.net.players = D.net.players.filter((p) => p.id !== id);
    },

    // For tests.
    _state: () => D,
    _spawn: (id) => !!D && !!D.spawn({ force: true, borong: id === 'borong', friend: id === 'friend', sp: WR.SPECIALS.find((x) => x.id === id) }),
  };
})();
