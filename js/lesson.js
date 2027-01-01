// Mbok Darmi during a day: the first-day lesson, and a short explanation the first time something new
// happens. While she talks, the clock stands still.
(function () {
  const $ = (s) => document.querySelector(s);
  let D = null;
  let onDone = null;
  let wait = 0;
  let lastTip = -99;
  let stuckT = 0;
  let stuckEl = null;
  let servedBase = 0;

  // ------------------------------------------------------------------ the first-day lesson
  const first = () => D.stations[0];
  const part = (k) => { const p = WR.Stage.parts(first().p.id); return p && p[k]; };
  const STEPS = [
    { enter() { D.spawn({ force: true, order: [{ pid: first().p.id, qty: 1, got: 0 }] }); }, target: () => part('cook'), text: () => `A customer wants <b>${first().p.emoji} ${first().p.name}</b>: tap the <b>stove</b>!`, done: 'cook' },
    { target: () => part('cook'), text: 'Cooking! Tap the stove <b>again</b> to stir it faster.', done: 'ready' },
    { target: () => part('serve'), text: 'Ready! Tap the <b>tray</b> (or the customer) to serve.', done: 'paid' },
    { enter() { D.addDirt('lesson', 22); }, target: () => WR.Stage.find('d:' + (D.dirt[D.dirt.length - 1] || {}).id), text: 'Trash makes customers grumpy: <b>tap it</b> to clean!', done: 'cleaned' },
    { target: () => $('#timer'), text: 'That\'s it! Serve as many customers as you can in <b>90 seconds</b>.', next: "Let's go! 🚀" },
  ];

  function go(i) {
    if (i >= STEPS.length) { finish(); return; }
    D.tutorial = { i };
    wait = 0;
    const step = STEPS[i];
    if (step.enter) step.enter();
    $('#coach').hidden = false;
    $('#coach-text').innerHTML = typeof step.text === 'function' ? step.text() : step.text;
    $('#coach-next').hidden = !step.next;
    $('#coach-next').textContent = step.next || '';
    $('#coach-skip').hidden = !!step.next;
    $('#coach-steps').innerHTML = STEPS.map((_, j) => `<i class="${j < i ? 'done' : j === i ? 'on' : ''}"></i>`).join('');
    $('#coach').classList.remove('pop');
    void $('#coach').offsetWidth;
    $('#coach').classList.add('pop');
    WR.audio.sfx.click();
    point();
  }
  function heard(name) {
    if (!D || !D.tutorial || wait) return;
    if (STEPS[D.tutorial.i].done === name) wait = 0.55; // a beat to enjoy the result
  }
  function point() {
    const step = D && D.tutorial && STEPS[D.tutorial.i];
    WR.Coach.point($('#spot'), $('#coach'), step && step.target && step.target());
  }
  function hide() {
    $('#coach').hidden = true;
    $('#spot').hidden = true;
  }
  /** The lesson is over: the real day starts now, with a fresh clock. */
  function finish() {
    if (!D || !D.tutorial) return;
    hide();
    servedBase = D.served;
    D.endTutorial();
    if (onDone) onDone();
    WR.Stage.countdown('BUKA!', 'go');
    WR.audio.sfx.go();
    WR.audio.startMusic();
    setTimeout(() => WR.Stage.hideCountdown(), 700);
  }

  // ------------------------------------------------------------------ first-time tips
  const SPECIAL = {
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

  /** Explain something once. Returns false if it was already explained (or she just spoke: later, then). */
  function tip(id, text, target) {
    if (!D || D.net || D.tutorial || D.phase !== 'playing' || D.held || WR.Coach.seen(id)) return false;
    if (D.elapsed - lastTip < 7) return false;
    const day = D;
    if (!WR.Coach.show(id, [{ text, target }], () => { day.held = false; })) return false;
    D.held = true;
    lastTip = D.elapsed;
    return true;
  }
  const soon = (ms, id, text, target, still) => setTimeout(() => { if (!still || still()) tip(id, text, target); }, ms);

  function listen() {
    ['cook', 'ready', 'paid', 'cleaned'].forEach((n) => D.on(n, () => heard(n)));
    D.on('spawn', (c) => {
      if (D.tutorial) return;
      const here = () => !c.done;
      const el = () => WR.Stage.find('c:' + c.id);
      if (c.vip) soon(300, 'vip', 'A <b>VIP 👑</b>! VIPs pay <b>x2.5</b>, but they are a bit less patient. Serve them first!', el, here);
      else if (c.sp) soon(400, 'sp:' + c.sp.id, SPECIAL[c.sp.id], el, here);
      else if (c.borong) soon(600, 'borong', `<b>Tante Borong</b> 🛍️ wants ${c.items} things! The number under her shows how many are left. Give her everything and she pays <b>x4</b>. Tip: serve her bit by bit while you serve others.`, el, here);
      else soon(1500, 'patience', 'See the <b>bar</b> above each customer? It shows how long they will wait, in <b>seconds</b>. It goes <b>green → yellow → red</b>: serve them before it runs out!', el, here);
    });
    D.on('soldout', (sh) => soon(400, 'soldout', `${sh.p.emoji} <b>${sh.p.name}</b> is sold out! Tap <b>📦</b> under it to order a crate. The truck 🚚 brings it in a few seconds. (Closing with 🪧 makes it arrive instantly.)`, () => { const p = WR.Stage.parts(sh.p.id); return p && p.cargo; }));
    D.on('angry', () => soon(700, 'angry', 'Oh! A customer <b>walked out</b> 😤. Serve before the bar runs out, or your combo starts again from 0. Cooking ahead helps!', () => $('#seats')));
    D.on('paid', () => { if (D.combo === 5) soon(600, 'combo', '<b>Combo x5!</b> 🔥 Every customer in a row pays a bit more (up to +100%). If someone walks out, the combo goes back to 0.', () => $('#hud-combo')); });
    D.on('event', (def) => soon(900, 'ev:' + def.id, `An <b>event</b>: ${def.icon} <b>${def.name.replace('!', '')}</b>. ${def.desc}. Events happen by themselves and last a few seconds; the chip at the top shows how long.`, () => $('#event-chip')));
    D.on('rush', () => soon(1200, 'rush', `<b>RUSH HOUR!</b> 🔥 The last ${WR.CONFIG.rushSeconds} seconds: more customers come and everyone pays <b>x1.5</b>. Go go go!`, () => $('#timer')));
    D.on('sticker', () => soon(900, 'sticker', 'You found a <b>new sticker</b> 📖! Every new food, customer and event gives you one, and <b>coins</b> after the day. Collect them all in the <b>📖 Album</b>, at your warung.', () => $('.sticker-pop')));
  }

  /** New things in your warung, explained when the day starts. */
  function dayStart() {
    if (!D || D.tutorial) return;
    const m = D.merges[0];
    if (m && tip('merge', `New: the <b>Meja Racik</b> 🍽️! Some customers want a <b>merged dish</b>, like ${m.a.p.emoji}+${m.b.p.emoji} → ${m.p.emoji} ${m.p.name}. Make both foods, then <b>tap the dish</b> to combine and serve it. Merged dishes pay a lot more!`, () => $('#merges'))) return;
    if (D.helperLvl && tip('helper', 'Your <b>Little Helper 🧒</b> is here! Every few seconds they cook the food customers are waiting for. You can still cook too.', () => part('cook'))) return;
    const tools = WR.FURNITURE.filter((f) => f.kind === 'tool' && D.decorIds.includes(f.id));
    if (tools.length) tip('tools', `Your tools are working: ${tools.map((f) => `${f.emoji} ${f.desc.toLowerCase()}`).join(', ')}. Tools only work while they're placed in your warung.`, () => $('#decor'));
  }

  // ------------------------------------------------------------------ stuck?
  // Food is ready and wanted, but nobody was served yet: after 5 seconds, point at it.
  function helpStuck(dt) {
    const ready = D.served <= servedBase && [...D.stations, ...D.shelf].find((s) => s.ready > 0 && D.demand(s) > 0);
    stuckT = ready ? stuckT + dt : 0;
    if (!ready || stuckT < 5) { if (stuckEl) { stuckEl.remove(); stuckEl = null; } return; }
    if (!stuckEl) {
      stuckEl = document.createElement('div');
      stuckEl.className = 'stuck-hint';
      stuckEl.innerHTML = '<span></span><i>👇</i>';
      $('#fx').appendChild(stuckEl);
      stuckEl.firstChild.textContent = ready.shelf ? 'Tap the glowing shelf item to serve!' : "Food's ready! Tap the glowing tray or the customer.";
    }
    const r = WR.Stage.parts(ready.p.id).serve.getBoundingClientRect();
    stuckEl.style.left = Math.max(110, Math.min(innerWidth - 110, r.left + r.width / 2)) + 'px';
    stuckEl.style.top = r.top + 'px';
  }

  $('#coach-next').addEventListener('click', () => { if (D && D.tutorial) go(D.tutorial.i + 1); });
  $('#coach-skip').addEventListener('click', finish);

  WR.Lesson = {
    /** Mbok Darmi joins a day. done: called when the first-day lesson ends. */
    join(day, done) {
      D = day;
      onDone = done || null;
      lastTip = -99;
      stuckT = 0;
      servedBase = 0;
      if (!day.net) listen();
    },
    /** Start the first-day lesson. */
    teach() { if (D) go(0); },
    dayStart,
    tick(dt) {
      if (!D) return;
      if (D.tutorial) {
        point();
        if (wait) { wait -= dt; if (wait <= 0) go(D.tutorial.i + 1); }
      } else if (D.playing && !D.held && !D.net) helpStuck(dt);
    },
    leave() {
      if (D && D.held) WR.Coach.clear();
      D = null;
      hide();
      if (stuckEl) { stuckEl.remove(); stuckEl = null; }
    },
  };
})();
