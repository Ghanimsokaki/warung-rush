// Draws one day: builds the stall, keeps it in step with the simulation (js/engine.js), and turns
// what happens into pictures, words and sound. It never decides anything: taps go back to js/game.js.
(function () {
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const Art = WR.Art;
  const esc = Art.esc;
  const sfx = new Proxy({}, { get: (_, k) => () => { const f = WR.audio.sfx[k]; if (f) f(); } });

  let D = null; // the day on screen
  let on = {}; // what to do with taps: cook, serve, merge, order, customer, clean
  let cache = {}; // last drawn values, so the page is only touched when something changed
  let things = new Map(); // product id -> its parts
  let people = new Map(); // customer id -> their parts
  let messes = new Map(); // dirt id -> element
  let stickerQ = [];

  const again = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
  const mid = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const moodOf = (f) => (f > 0.6 ? 'ok' : f > 0.3 ? 'meh' : 'bad');
  const tap = (el, fn) => el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });

  // ------------------------------------------------------------------ building the stall
  function buildStations() {
    const wrap = $('#stations');
    const n = D.stations.length;
    wrap.innerHTML = '';
    wrap.dataset.n = n;
    wrap.style.setProperty('--n', n);
    wrap.style.setProperty('--cols', n <= 4 ? n : Math.ceil(n / 2));
    D.stations.forEach((st, i) => {
      const el = document.createElement('div');
      el.className = 'station';
      el.dataset.pid = st.p.id;
      el.innerHTML = `
        <button class="cook-btn" aria-label="Cook ${esc(st.p.name)}"><span class="st-name">${esc(st.p.name)}</span><span class="st-art">${Art.cooker(st.p)}<span class="steam"><i></i><i></i><i></i></span></span><span class="st-pop">${Art.icon(st.p.emoji)}</span><span class="st-bar"><i></i></span><kbd>${WR.COOK_KEYS[i]}</kbd></button>
        <button class="serve-btn" aria-label="Serve ${esc(st.p.name)}"><span class="tray"></span><span class="want"></span><kbd>${WR.SERVE_KEYS[i].toUpperCase()}</kbd></button>`;
      tap(el.querySelector('.cook-btn'), () => on.cook(st));
      tap(el.querySelector('.serve-btn'), () => on.serve(st));
      wrap.appendChild(el);
      things.set(st.p.id, { el, bar: el.querySelector('.st-bar i'), tray: el.querySelector('.tray'), want: el.querySelector('.want'), serve: el.querySelector('.serve-btn'), cook: el.querySelector('.cook-btn'), from: el.querySelector('.tray') });
    });
  }

  function buildShelf() {
    const wrap = $('#shelf');
    wrap.innerHTML = '';
    wrap.classList.toggle('hidden', !D.shelf.length);
    wrap.style.setProperty('--n', D.shelf.length);
    D.shelf.forEach((sh, i) => {
      const el = document.createElement('div');
      el.className = 'good';
      el.dataset.pid = sh.p.id;
      el.innerHTML = `
        <button class="good-serve" aria-label="Serve ${esc(sh.p.name)}"><span class="good-art">${Art.icon(sh.p.emoji)}</span><b class="stock"></b><span class="want"></span><span class="good-name">${esc(sh.p.name)}</span><kbd>${WR.SHELF_KEYS[i].toUpperCase()}</kbd></button>
        <button class="cargo-btn" aria-label="Order a crate of ${esc(sh.p.name)}" title="Order a crate (Shift+${WR.SHELF_KEYS[i].toUpperCase()})"><i class="truck-bar"></i><span class="cargo-ico">📦</span><b>${sh.crate}</b></button>`;
      tap(el.querySelector('.good-serve'), () => on.serve(sh));
      tap(el.querySelector('.cargo-btn'), () => on.order(sh));
      wrap.appendChild(el);
      things.set(sh.p.id, { el, stock: el.querySelector('.stock'), want: el.querySelector('.want'), serve: el.querySelector('.good-serve'), cargo: el.querySelector('.cargo-btn'), ico: el.querySelector('.cargo-ico'), bar: el.querySelector('.truck-bar'), from: el.querySelector('.good-art') });
    });
  }

  function buildMerges() {
    const wrap = $('#merges');
    wrap.innerHTML = '';
    wrap.classList.toggle('hidden', !D.merges.length);
    wrap.style.setProperty('--n', D.merges.length);
    D.merges.forEach((m, i) => {
      const el = document.createElement('button');
      el.className = 'dish';
      el.dataset.pid = m.p.id;
      el.setAttribute('aria-label', `Make ${m.p.name}`);
      el.innerHTML = `<span class="recipe"><i data-in="a">${Art.icon(m.a.p.emoji)}</i><i data-in="b">${Art.icon(m.b.p.emoji)}</i></span><span class="dish-art">${Art.icon(m.p.emoji)}</span><span class="dish-name">${esc(m.p.name)}</span><b class="stock"></b><span class="want"></span><kbd>${WR.MERGE_KEYS[i].toUpperCase()}</kbd>`;
      tap(el, () => on.merge(m));
      wrap.appendChild(el);
      things.set(m.p.id, { el, stock: el.querySelector('.stock'), want: el.querySelector('.want'), serve: el, a: el.querySelector('[data-in="a"]'), b: el.querySelector('[data-in="b"]'), from: el.querySelector('.dish-art') });
    });
  }

  function buildSeats() {
    const wrap = $('#seats');
    const n = D.seats.length;
    const two = n > 6; // a big co-op warung has two rows
    wrap.innerHTML = D.seats.map((_, i) => `<div class="seat" data-seat="${i}"><div class="stool"></div></div>`).join('');
    wrap.classList.toggle('two-rows', two);
    wrap.style.setProperty('--seats', two ? Math.ceil(n / 2) : n);
    wrap.dataset.n = n;
    $('#stall').classList.toggle('big', two);
  }

  function buildRace() {
    $('#race-track').innerHTML = '';
    D.race.racers.forEach((r, i) => {
      const el = document.createElement('div');
      el.className = 'racer' + (r.you ? ' you' : '') + (r.ghost ? ' ghost' : '');
      el.title = r.name;
      el.dataset.i = i;
      el.innerHTML = `<span class="racer-icon">${Art.icon(r.icon)}</span>${r.you ? `<b>${D.net && D.net.mode === 'coop' ? 'TEAM' : 'YOU'}</b>` : ''}`;
      $('#race-track').appendChild(el);
    });
    $('#race-of').textContent = '/' + D.race.racers.length;
  }

  // ------------------------------------------------------------------ chefs
  const chefEl = (who) => (who ? document.querySelector(`.chef.remote[data-who="${CSS.escape(who)}"]`) : $('#chef'));
  function dressChef(el, ch, name) {
    el.querySelector('.chef-art').innerHTML = Art.chef(ch);
    el.querySelector('.chef-name').textContent = name || '';
    el.querySelector('.chef-hold').innerHTML = '';
    el.classList.remove('walk', 'hold', 'busy', 'sweep', 'left');
  }
  function buildChefs() {
    document.querySelectorAll('.chef.remote').forEach((x) => x.remove());
    const me = $('#chef');
    dressChef(me, D.character, '');
    me.dataset.home = 0.5;
    if (D.net && D.net.mode === 'coop') {
      // Everyone gets a chef behind the same counter, side by side.
      D.net.players.forEach((p, i) => {
        const home = (i + 1) / (D.net.players.length + 1);
        if (p.id === D.net.me) { me.dataset.home = home; me.querySelector('.chef-name').textContent = p.name; return; }
        const el = me.cloneNode(true);
        el.removeAttribute('id');
        el.classList.add('remote');
        el.dataset.who = p.id;
        el.dataset.home = home;
        dressChef(el, { face: String(p.face || '🧑🏽').slice(0, 12), hat: String(p.hat || '').slice(0, 8), apron: p.apron || '#2ec4b6' }, String(p.name || 'Teman').slice(0, 12));
        me.parentElement.appendChild(el);
        moveChef(el, home, true);
      });
    }
    moveChef(me, Number(me.dataset.home), true);
  }
  /** x: 0..1 along the counter. */
  function moveChef(el, x, now) {
    const from = Number(el.dataset.x);
    const far = isNaN(from) ? 0 : Math.abs(x - from);
    const secs = now ? 0 : clamp(0.1 + far * 0.45, 0.12, 0.42);
    el.style.transitionDuration = secs + 's';
    el.style.left = x * 100 + '%';
    el.dataset.x = x;
    if (now || far < 0.01) return;
    el.classList.toggle('left', x < from);
    el.classList.add('walk');
    clearTimeout(el._walk);
    el._walk = setTimeout(() => el.classList.remove('walk'), secs * 1000);
  }
  /** Walk a chef to something and do a little pose there. */
  function chefGo(kind, ref, emoji, who) {
    const el = chefEl(who);
    const target = find(ref);
    if (!el || !target) return;
    const c = $('#counter').getBoundingClientRect();
    moveChef(el, clamp((mid(target).x - c.left) / c.width, 0.05, 0.95));
    el.classList.remove('hold', 'busy', 'sweep');
    void el.offsetWidth;
    if (kind === 'cook') el.classList.add('busy');
    else {
      el.querySelector('.chef-hold').innerHTML = Art.icon(kind === 'sweep' ? '🧹' : emoji || '🍽️');
      el.classList.add(kind === 'sweep' ? 'sweep' : 'hold');
    }
    clearTimeout(el._pose);
    el._pose = setTimeout(() => el.classList.remove('hold', 'busy', 'sweep'), 650);
  }

  // ------------------------------------------------------------------ finding things by name
  function find(ref) {
    if (!ref || !D) return null;
    const v = ref.slice(2);
    switch (ref[0]) {
      case 'p': return things.has(v) ? things.get(v).el : null;
      case 'c': return people.has(Number(v)) ? people.get(Number(v)).el : null;
      case 'd': return messes.get(Number(v)) || null;
      case 's': return $(`.seat[data-seat="${Number(v)}"]`);
      case 'i': return /^[\w-]+$/.test(v) ? document.getElementById(v) : null;
      default: return null;
    }
  }

  // ------------------------------------------------------------------ words that float up
  function float(anchor, text, cls, sub) {
    if (!anchor) return;
    const p = mid(anchor);
    const el = document.createElement('div');
    el.className = 'float ' + (cls || '');
    el.innerHTML = '<b></b>' + (sub ? '<small></small>' : '');
    el.querySelector('b').textContent = text;
    if (sub) el.querySelector('small').textContent = sub;
    el.style.left = clamp(p.x, 70, innerWidth - 70) + 'px';
    el.style.top = Math.max(60, p.y - 30) + 'px';
    $('#fx').appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }
  function banner(title, sub) {
    const b = $('#event-banner');
    b.innerHTML = '<b></b><small></small>';
    b.querySelector('b').textContent = title;
    b.querySelector('small').textContent = sub || '';
    again(b, 'show');
  }
  function shout(html, cls, ms) {
    const el = document.createElement('div');
    el.className = 'shout ' + cls;
    el.innerHTML = html;
    $('#fx').appendChild(el);
    setTimeout(() => el.remove(), ms);
  }
  function countdown(text, cls) {
    const el = $('#countdown');
    el.className = 'countdown ' + (cls || '');
    el.textContent = text;
    again(el, 'show');
  }
  function fly(fromEl, toEl, emoji) {
    if (!fromEl || !toEl) return;
    const a = mid(fromEl);
    const b = mid(toEl);
    const el = document.createElement('div');
    el.className = 'fly';
    el.innerHTML = Art.icon(emoji);
    $('#fx').appendChild(el);
    el.animate([
      { transform: `translate(${a.x}px,${a.y}px) scale(.9)` },
      { transform: `translate(${(a.x + b.x) / 2}px,${Math.min(a.y, b.y) - 50}px) scale(1.35)`, offset: 0.55 },
      { transform: `translate(${b.x}px,${b.y}px) scale(.7)` },
    ], { duration: 320, easing: 'cubic-bezier(.3,.6,.5,1)' }).onfinish = () => el.remove();
  }

  // ------------------------------------------------------------------ customers and messes
  function addCustomer(c) {
    const el = document.createElement('div');
    el.className = 'customer' + (c.vip ? ' vip' : '') + (c.borong ? ' borong' : '') + (c.sp ? ' special' : '');
    el.dataset.cid = c.id;
    el.dataset.lines = c.order.length;
    const badge = c.vip ? '👑' : c.borong ? '🛍️' : c.sp ? c.sp.badge : c.friend ? '💬' : '';
    const tag = c.borong ? `<span>${esc(c.name)}</span> <b class="left"></b>` : c.sp ? `<span>${esc(c.sp.tag)}</span>` : c.vip ? 'VIP x2.5' : '';
    el.innerHTML = `
      <div class="bubble"><div class="order">${c.order.map((l) => `<span class="oi">${Art.icon(D.byId[l.pid].p.emoji)}<b></b></span>`).join('')}</div>
        <div class="patience${c.max >= 999 ? ' calm' : ''}" title="Patience: seconds this customer will wait"><i></i><b></b></div></div>
      <div class="who">${Art.person(c.face, { look: c.borong ? 'borong' : c.sp && c.sp.id, seed: c.id })}${badge ? `<span class="who-badge">${Art.icon(badge)}</span>` : ''}</div>
      ${tag ? `<div class="ctag">${tag}</div>` : ''}`;
    el.title = c.name;
    tap(el, () => on.customer(c));
    const seat = $(`.seat[data-seat="${c.seat.i}"]`);
    if (!seat) return;
    seat.appendChild(el);
    people.set(c.id, { el, c, bar: el.querySelector('.patience i'), secs: el.querySelector('.patience b'), face: el.querySelector('.person'), items: [...el.querySelectorAll('.oi')], left: el.querySelector('.left'), bubble: el.querySelector('.bubble'), v: {} });
    drawOrder(c);
  }
  function drawOrder(c) {
    const p = people.get(c.id);
    if (!p) return;
    let left = 0;
    c.order.forEach((l, i) => {
      const n = l.qty - l.got;
      left += n;
      p.items[i].querySelector('b').textContent = n > 1 ? n : '';
      p.items[i].classList.toggle('done', n === 0);
    });
    if (p.left) p.left.textContent = `${left} left`;
  }
  function dropCustomer(c, how) {
    const p = people.get(c.id);
    if (!p) return;
    people.delete(c.id);
    if (p.face) p.face.dataset.mood = how === 'happy' ? 'joy' : 'bad';
    p.el.classList.add('leave', how);
    setTimeout(() => p.el.remove(), 700);
  }

  function addMess(d, fresh) {
    const el = document.createElement('button');
    el.className = `dirt ${d.kind}${fresh ? ' fresh' : ''}${d.kind === 'puddle' && d.hp < 2 ? ' half' : ''}`;
    el.setAttribute('aria-label', 'Clean this');
    el.style.left = d.x + '%';
    el.style.top = 18 + (d.zone === 'street' ? (d.y - 60) * 1.3 : d.y * 0.7) + '%';
    el.style.setProperty('--r', d.r + 'deg');
    el.innerHTML = d.e ? Art.icon(d.e) : '<i></i>';
    tap(el, () => on.clean(d));
    $('#counter').appendChild(el);
    messes.set(d.id, el);
  }
  function dropMess(d) {
    const el = messes.get(d.id);
    if (!el) return;
    messes.delete(d.id);
    WR.Sparks.stars(mid(el), 5, '#fff3a8');
    el.classList.add('gone');
    setTimeout(() => el.remove(), 350);
  }

  // ------------------------------------------------------------------ what each happening looks like
  const PAID = (frac) => (frac > 0.6 ? 'Perfect!' : frac > 0.3 ? 'Nice!' : 'Phew!');
  const COMBO_WORDS = ['Mantap!', 'Hebat!', 'Luar Biasa!', 'Super!', 'LEGENDA!'];
  const HANDLERS = {
    spawn(c) {
      addCustomer(c);
      if (c.vip || c.borong) sfx.vip();
      if (c.sp) { sfx.special(); setTimeout(() => { if (!c.done) float(find('c:' + c.id), `${c.sp.badge} ${c.sp.tag}`, 'info'); }, 260); }
      if (c.borong) { banner('🛍️ Tante Borong datang!', `She wants ${c.items} items — finish her whole order for x${WR.BORONG.pay} coins!`); setTimeout(() => sfx.event(), 250); }
    },
    act(kind, ref, emoji, who) { chefGo(kind, ref, emoji, who); },
    cook(st) { sfx.cook(); sfx.sizzle(); again(things.get(st.p.id).el, 'tapped'); },
    stir(st) { sfx.stir(); const t = things.get(st.p.id); again(t.el, 'stir'); WR.Sparks.puff(mid(t.cook), 3); },
    ready(st) { sfx.ready(); const t = things.get(st.p.id); again(t.el, 'pop'); WR.Sparks.stars(mid(t.cook), 6); },
    helper(st) { again(things.get(st.p.id).el, 'helped'); },
    merge(m) { sfx.merge(); const t = things.get(m.p.id); again(t.el, 'pop'); fly(things.get(m.a.p.id).from, t.el, m.a.p.emoji); fly(things.get(m.b.p.id).from, t.el, m.b.p.emoji); },
    crate(sh) { sfx.truck(); float(things.get(sh.p.id).cargo, `-${sh.crate} 🪙`, 'spend'); },
    delivered(sh) { sfx.ready(); const t = things.get(sh.p.id); again(t.el, 'pop'); float(t.el, `+${WR.CRATE_SIZE} ${sh.p.emoji}`, 'info'); },
    give(c, st) { sfx.give(); drawOrder(c); const p = people.get(c.id); if (p) fly(things.get(st.p.id).from, p.bubble, st.p.emoji); },
    paid(c, total, frac) {
      const el = find('c:' + c.id);
      if (!el) return;
      sfx.pay();
      float(el, `+${total} 🪙`, 'coin', PAID(frac));
      WR.Sparks.coins(mid(el), mid($('#hud-coins-pill')), Math.min(9, 2 + Math.floor(total / 10)));
      setTimeout(() => again($('#hud-coins-pill'), 'pulse'), 700);
    },
    angry(c, before) {
      const el = find('c:' + c.id);
      sfx.angry();
      if (!el) return;
      float(el, '💢', 'bad', before >= 3 ? 'Combo lost!' : '');
      again($('#stall'), 'shake');
    },
    leave(c, how) { dropCustomer(c, how); },
    dirt(d) { addMess(d, true); },
    scrub(d) { sfx.sweep(); const el = messes.get(d.id); if (el) { el.classList.add('half'); float(el, 'Scrub!', 'info'); } },
    cleaned(d) { sfx.sweep(); dropMess(d); },
    sparkling() { sfx.ready(); float($('#counter'), '✨ Sparkling!', 'info'); },
    deepClean(left) { const b = $('#btn-deep-clean'); b.disabled = left > 0; b.textContent = left > 0 ? `🧹 Cleaning… ${left}s` : '🧹 Deep clean'; },
    closed(v) { document.body.classList.toggle('shop-closed', v); $('#sign-state').textContent = v ? 'TUTUP' : 'BUKA'; sfx[v ? 'close' : 'buy'](); WR.audio.setTempo(v ? 0.8 : D.rush ? 1.35 : 1); },
    event(def) {
      banner(`${def.icon} ${def.name}`, def.desc);
      $('#event-chip').innerHTML = `${Art.icon(def.icon)}<b></b>`;
      $('#event-chip').classList.add('on');
      document.body.dataset.event = def.id;
      if (def.id === 'rain') WR.Sparks.rain(true);
      if (def.id === 'festival' || def.id === 'happy') WR.Sparks.confetti(50);
      sfx.event();
    },
    eventEnd() { $('#event-chip').classList.remove('on'); delete document.body.dataset.event; WR.Sparks.rain(false); },
    party(v) { document.body.classList.toggle('party', v); if (v) WR.Sparks.confetti(70); },
    rush() { document.body.classList.add('rush'); again($('#rush-banner'), 'show'); sfx.rush(); WR.audio.setTempo(1.35); },
    second(s) { if (s <= 10 && s > 0) sfx.tick(); },
    combo(n, bonus) {
      const tier = Math.min(COMBO_WORDS.length - 1, Math.floor(n / 5) - 1);
      shout(`<em data-noi18n>${COMBO_WORDS[tier]}</em><b>${n} COMBO!</b><small>+${bonus} 🪙 bonus</small>`, 'combo t' + tier, 1300);
      WR.Sparks.stars({ x: innerWidth / 2, y: innerHeight * 0.4 }, 10 + tier * 5);
      sfx.record();
    },
    borongPaid(total) { shout(`<em data-noi18n>BORONG!</em><b>+${total} 🪙</b><small>Tante Borong bought it all</small>`, 'combo t4', 1700); WR.Sparks.confetti(60); sfx.record(); },
    announce(title, sub) { banner(title, sub); sfx.event(); },
    say(ref, text, cls, sub) { float(find(ref), text, cls, sub); },
    deny(ref, msg, sound) { const el = find(ref); if (el) { again(el, 'bump'); if (msg) float(el, msg, 'info'); } if (sound) sfx[sound](); },
    place(n, up, passed) { if (up) { sfx.overtake(); if (passed) float($('#race'), `Overtook ${passed}!`, 'race'); } else sfx.passed(); again($('#race-pos'), 'pop'); },
    star(n) { sfx.record(); again($('#hud-stars'), 'pulse'); const i = $('#hud-stars').querySelectorAll('.star-row i')[n - 1]; if (i) WR.Sparks.stars(mid(i), 9); },
    sticker(key) { stickerQ.push(key); if (stickerQ.length === 1) popSticker(); },
  };
  function popSticker() {
    const key = stickerQ[0];
    if (!key) return;
    const [pg, id] = key.split(':');
    const page = WR.ALBUM_PAGES.find((x) => x.id === pg);
    const it = page && page.items().find((x) => x.id === id);
    if (it) {
      const el = document.createElement('div');
      el.className = 'sticker-pop';
      el.innerHTML = `<span class="sp-e">${WR.stickerArt(key, it.icon)}</span><span><b>New sticker!</b><small>${esc(it.name)}</small></span>`;
      $('#fx').appendChild(el);
      sfx.sticker();
      setTimeout(() => el.remove(), 2300);
    }
    setTimeout(() => { stickerQ.shift(); popSticker(); }, 1500);
  }
  /** The picture on an album sticker. */
  WR.stickerArt = (key, emoji) => {
    const [pg, id] = key.split(':');
    return pg === 'cust' && id !== 'vip' ? Art.person(emoji, { look: id, mood: 'joy' }) : Art.icon(emoji);
  };

  // ------------------------------------------------------------------ every frame
  function put(key, val, fn) { if (cache[key] !== val) { cache[key] = val; fn(val); } }
  const text = (key, el, val) => put(key, val, (v) => (el.textContent = v));
  const flag = (key, el, cls, val) => put(key + cls, !!val, (v) => el.classList.toggle(cls, v));

  function pile(emoji, n) {
    const shown = Math.min(n, 4);
    return `<span class="pile" data-n="${shown}">${Art.icon(emoji).repeat(shown)}</span><b class="count">${n}</b>`;
  }

  function render() {
    if (!D) return;
    const t = Math.ceil(D.time);
    text('time', $('#hud-time'), `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    $('#timer-fill').style.transform = `scaleX(${D.time / WR.CONFIG.roundSeconds})`;
    flag('timer', $('#timer'), 'low', D.time <= 10);
    put('dusk', Math.round((1 - D.time / WR.CONFIG.roundSeconds) * 20), (v) => $('#street').style.setProperty('--dusk', v / 20));
    text('coins', $('#hud-coins'), D.wallet);
    text('served', $('#hud-served'), D.served);
    put('stars', `${D.stars}:${D.starT.find((x) => D.served < x) || 0}`, () => {
      document.querySelectorAll('#hud-stars .star-row i').forEach((el, i) => el.classList.toggle('on', i < D.starT.filter((x) => D.served >= x).length));
      const next = D.starT.find((x) => D.served < x);
      $('#hud-star-next').textContent = next ? '/' + next : '';
    });
    text('combo', $('#hud-combo-n'), 'x' + D.combo);
    flag('combo', $('#hud-combo'), 'on', D.combo >= 2);
    flag('combo', $('#hud-combo'), 'hot', D.combo >= 5);
    flag('body', document.body, 'fever', D.combo >= 10 && D.phase === 'playing');
    put('clean', Math.round(D.cleanliness), (v) => { $('#hud-clean-n').textContent = v + '%'; $('#clean-pct').textContent = `✨ ${v}%`; $('#hud-clean').dataset.level = v >= 100 ? 'full' : v >= 80 ? 'good' : v >= 50 ? 'meh' : 'bad'; });
    if (D.event) text('ev' + D.event.def.id, $('#event-chip b'), Math.ceil(D.event.left) + 's');

    for (const st of D.stations) {
      const u = things.get(st.p.id);
      const k = st.p.id;
      const want = D.demand(st);
      if (st.cooking || cache[k + 'prog']) { cache[k + 'prog'] = st.cooking; u.bar.style.transform = `scaleX(${st.cooking ? st.progress : 0})`; }
      flag(k, u.el, 'cooking', st.cooking);
      flag(k, u.el, 'full', !st.cooking && st.ready >= st.cap);
      flag(k, u.el, 'needed', want > st.ready && !st.cooking);
      put(k + 'tray', st.ready, (n) => { u.tray.innerHTML = n ? pile(st.p.emoji, n) : '<span class="empty-plate"></span>'; });
      text(k + 'want', u.want, want || '');
      flag(k, u.serve, 'glow', st.ready > 0 && want > 0);
    }
    for (const sh of D.shelf) {
      const u = things.get(sh.p.id);
      const k = sh.p.id;
      const want = D.demand(sh);
      const state = sh.truck > 0 ? 'truck' : sh.ready >= sh.cap ? 'full' : D.wallet < sh.crate ? 'poor' : 'ok';
      text(k + 'stock', u.stock, sh.ready);
      text(k + 'want', u.want, want || '');
      put(k + 'state', state, (s) => { u.el.dataset.cargo = s; u.ico.textContent = s === 'truck' ? '🚚' : '📦'; });
      if (sh.truck > 0 || cache[k + 'bar']) { cache[k + 'bar'] = sh.truck > 0; u.bar.style.transform = `scaleX(${sh.truck > 0 ? 1 - sh.truck / sh.truckDur : 0})`; }
      flag(k, u.el, 'empty', sh.ready === 0);
      flag(k, u.serve, 'glow', sh.ready > 0 && want > 0);
      flag(k, u.el, 'needed', want > sh.ready && state === 'ok');
    }
    for (const m of D.merges) {
      const u = things.get(m.p.id);
      const k = m.p.id;
      const want = D.demand(m);
      const can = D.canMerge(m);
      text(k + 'stock', u.stock, m.ready || '');
      text(k + 'want', u.want, want || '');
      flag(k + 'a', u.a, 'have', m.a.ready > 0);
      flag(k + 'b', u.b, 'have', m.b.ready > 0);
      flag(k, u.el, 'can', can);
      flag(k, u.el, 'glow', want > 0 && (m.ready > 0 || can));
    }
    for (const c of D.waiting()) {
      const p = people.get(c.id);
      if (!p) continue;
      const f = clamp(c.patience / c.max, 0, 1);
      p.bar.style.transform = `scaleX(${f})`;
      const secs = c.max >= 999 ? '' : Math.max(0, Math.ceil(c.patience)) + 's';
      if (p.v.secs !== secs) p.secs.textContent = p.v.secs = secs;
      const mood = moodOf(f);
      if (p.v.mood !== mood) { p.v.mood = mood; p.el.dataset.mood = mood; if (p.face) p.face.dataset.mood = mood; }
      c.order.forEach((l, i) => { const ok = D.canGive(l); if (p.v[i] !== ok) { p.v[i] = ok; p.items[i].classList.toggle('avail', ok); } });
      const all = c.order.some((l) => D.canGive(l));
      if (p.v.all !== all) { p.v.all = all; p.el.classList.toggle('can', all); }
    }
    for (const el of $('#race-track').children) { const r = D.race.racers[el.dataset.i]; el.style.left = clamp(r.count / D.race.len, 0, 1) * 100 + '%'; }
    text('place', $('#race-place'), 'P' + D.race.place);
    put('placeN', D.race.place, (v) => ($('#race-pos').dataset.place = v));
    if (D.net) renderNet();
  }

  // ------------------------------------------------------------------ online: the bar above the warung
  function buildNetBar() {
    const bar = $('#netbar');
    bar.hidden = !D.net;
    bar.className = 'netbar' + (D.net ? ' ' + D.net.mode : '');
    bar.innerHTML = '';
    if (!D.net) return;
    const face = (p) => Art.person(String(p.face || '🧑🏽').slice(0, 12), { head: true, hat: p.hat });
    if (D.net.mode === 'versus') {
      const me = D.net.players.find((p) => p.id === D.net.me) || {};
      const them = D.net.players.find((p) => p.id !== D.net.me) || {};
      const side = (p, cls) => `<div class="vs-side ${cls}"><span class="vs-face">${face(p)}</span><span class="vs-txt"><b data-noi18n>${esc(String(p.name || '').slice(0, 14))}</b><small></small></span><b class="vs-coins">🪙 <span>0</span></b></div>`;
      bar.innerHTML = `${side(me, 'me')}<div class="vs-mid"><b>VS</b><span class="vs-tug"><i></i></span></div>${side(them, 'them')}`;
    } else {
      bar.innerHTML = D.net.players.map((p) => `<span class="team-chip${p.id === D.net.me ? ' me' : ''}" data-who="${esc(p.id)}"><span class="tc-face">${face(p)}</span><b data-noi18n>${esc(String(p.name || '').slice(0, 10))}</b><i class="tc-n">0</i></span>`).join('');
    }
  }
  function renderNet() {
    const bar = $('#netbar');
    if (D.versus) {
      const me = D.score;
      const them = D.rival ? D.rival.score : 0;
      put('vs', `${me}|${them}|${D.served}|${D.rival ? D.rival.served : 0}`, () => {
        const [a, b] = bar.querySelectorAll('.vs-side');
        a.querySelector('.vs-coins span').textContent = me;
        b.querySelector('.vs-coins span').textContent = them;
        a.querySelector('small').textContent = `👥 ${D.served}`;
        b.querySelector('small').textContent = `👥 ${D.rival ? D.rival.served : 0}`;
        a.classList.toggle('lead', me > them);
        b.classList.toggle('lead', them > me);
        bar.querySelector('.vs-tug i').style.transform = `scaleX(${me + them > 0 ? me / (me + them) : 0.5})`;
      });
      return;
    }
    put('team', JSON.stringify(D.team), () => bar.querySelectorAll('.team-chip').forEach((el) => { const x = D.team[el.dataset.who]; el.querySelector('.tc-n').textContent = x ? x.served : 0; }));
  }

  // ------------------------------------------------------------------
  function reset() {
    D = null;
    cache = {};
    things = new Map();
    people = new Map();
    messes = new Map();
    stickerQ = [];
    document.querySelectorAll('.dirt').forEach((el) => el.remove());
    document.body.classList.remove('rush', 'shop-closed', 'fever', 'party', 'cleaning', 'online');
    delete document.body.dataset.event;
    $('#event-chip').classList.remove('on');
    $('#btn-deep-clean').disabled = false;
    $('#btn-deep-clean').textContent = '🧹 Deep clean';
    $('#sign-state').textContent = 'BUKA';
    WR.Sparks.rain(false);
  }

  WR.Stage = {
    /** Put a day on screen. handlers: what taps do. quiet: just a picture, nothing happens. */
    mount(day, handlers, quiet) {
      reset();
      D = day;
      const nothing = () => {};
      on = Object.assign({ cook: nothing, serve: nothing, merge: nothing, order: nothing, customer: nothing, clean: nothing }, handlers);
      if (!$('#street-art').firstChild) $('#street-art').innerHTML = WR.Scene.street();
      buildStations();
      buildShelf();
      buildMerges();
      buildSeats();
      buildRace();
      buildNetBar();
      buildChefs();
      day.dirt.forEach((d) => addMess(d, false));
      if (!quiet) for (const [type, fn] of Object.entries(HANDLERS)) day.on(type, (...a) => { if (D === day) fn(...a); });
      render();
    },
    render,
    find,
    parts: (id) => things.get(id),
    chefGo,
    float,
    banner,
    countdown,
    hideCountdown() { $('#countdown').className = 'countdown'; },
    addCustomer, drawOrder, addMess, dropMess, dropCustomer,
    messHalf(d, half) { const el = messes.get(d.id); if (el) el.classList.toggle('half', half); },
    dropChef(who) { const el = chefEl(who); if (el) el.remove(); },
    clear: reset,
  };
})();
