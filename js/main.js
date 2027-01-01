// Ties it together: first visit, the home screen, starting and ending a day, results, your character,
// settings, and the keyboard.
(function () {
  const { $, $$, esc, toast, page, show } = WR.UI;
  const me = () => WR.Save.p;
  const sfx = WR.audio.sfx;

  // ------------------------------------------------------------------ home
  let sceneKey = '';
  page('screen-hub', () => {
    const p = me();
    WR.Save.checkMe(); // admin flag + gifts (at most every 30 s)
    const key = JSON.stringify([p.name, p.character, p.house]);
    if (key !== sceneKey) {
      sceneKey = key;
      $('#home-scene').innerHTML = WR.Scene.front({ name: p.name, chef: WR.Art.chef(p.character), house: WR.HOUSES[p.house].icon });
      $('#hub-avatar').innerHTML = WR.Art.person(p.character.face, { head: true, hat: p.character.hat });
    }
    $('#hub-name').textContent = p.name || 'New Juragan';
    $('#hub-level').textContent = p.level;
    const xp = WR.Goals.xp();
    $('#hub-xp-fill').style.transform = `scaleX(${xp.frac})`;
    $('#hub-xp-text').textContent = xp.text;
    $('#hub-day').textContent = p.day;
    $('#hub-streak').textContent = (p.streak && p.streak.count) || 0;
    $('#hub-stars').textContent = p.stats.stars || 0;
    $('#badge-clean').textContent = (p.dirt || []).length || '';
    $('#area-arrange').classList.toggle('hidden', !Object.keys(p.furniture || {}).length);
    $('#area-clean').classList.toggle('hidden', !p.stats.rounds);
    $('#btn-open').classList.remove('go');
    $('#btn-open').classList.toggle('hint', !p.tutorialDone);
    const t = tip();
    $('#tip-face').innerHTML = WR.Art.person('👵🏽', { look: 'mbok', head: true });
    $('#hub-tip').innerHTML = t.text;
    $('#tip-go').dataset.go = t.go || '';
    WR.Goals.missions($('#hub-missions'));
  });

  /** Mbok Darmi's one suggestion for what to do next. */
  function tip() {
    const p = me();
    if (!p.tutorialDone) return { text: 'Welcome! Open your warung and I\'ll show you how it works.' };
    if (!p.stats.rounds) return { text: 'Open your warung and serve as many customers as you can!' };
    const gone = WR.SHELF.find((it) => p.upgrades.owned[it.id] && !(p.shelf[it.id] > 0));
    if (gone) return { go: 'screen-shelf', text: `<b>${gone.name}</b> is sold out. Restock it at the <b>Shelf</b>!` };
    const buy = WR.PRODUCTS.find((x) => !p.upgrades.owned[x.id] && p.level >= x.level && p.coins >= x.cost);
    if (buy) return { go: 'screen-shop', text: `You can buy the <b>${buy.equip}</b> (${buy.emoji}) at the <b>Computer</b>!` };
    if ((p.dirt || []).length >= 3) return { text: 'Your warung is getting dirty. <b>Clean up</b> for happier customers!' };
    const nu = WR.Goals.nextUnlock();
    const left = nu ? WR.levelXp(nu.L) - p.xp : 0;
    if (nu && left <= 15) return { go: 'screen-levels', text: `Only <b>${left} XP</b> to level ${nu.L}: ${nu.u.icon} ${esc(nu.u.text)}` };
    return { text: `Today's goal: serve <b>${WR.starTargets(p.level)[2]}</b> customers for ⭐⭐⭐ and a better lucky box!` };
  }

  /** After the first day: a walk around the home screen. */
  function tour() {
    if (!me().tutorialDone || me().stats.rounds < 1 || WR.Coach.seen('hubtour') || WR.Coach.open || WR.UI.current() !== 'screen-hub') return;
    const nav = (id) => () => $(`#tabbar [data-nav="${id}"]`);
    WR.Coach.show('hubtour', [
      { text: 'Well done on your first day! 🎉 This is your warung while it\'s <b>closed</b>. Let me show you around.' },
      { target: () => $('#hub-missions'), text: '<b>Missions</b> are small goals. Finish them for coins and XP; new ones appear right away.' },
      { target: nav('screen-shop'), text: 'The <b>Shop</b>: buy equipment and upgrades, restock the shelf, get furniture, and later invent your own dishes!' },
      { target: nav('screen-trophies'), text: '<b>Goals</b>: trophies, your sticker album, and the level road that shows what you unlock next.' },
      { target: nav('screen-character'), text: 'Here you change your look, and make an <b>account</b> to join the ranking and keep your warung saved online.' },
      { target: () => $('#btn-open'), text: 'Ready? <b>Open your warung</b> for the next day!', next: "Let's go! 🚀" },
    ]);
  }
  const tourSoon = (ms) => setTimeout(tour, ms);

  // ------------------------------------------------------------------ first visit: language, age, character
  function firstVisit() {
    if (!WR.i18n.chosen) show('screen-lang', false);
    else if (!me().age) show('screen-age', false);
    else welcome();
  }
  function welcome() {
    document.body.classList.add('first-time');
    show('screen-character', false);
  }
  function characterDone() {
    sfx.click();
    document.body.classList.remove('first-time');
    me().welcomed = true;
    WR.Save.save();
    show('screen-hub', false);
  }
  page('screen-age', () => {
    $('#age-choices').innerHTML = WR.AGES.map((a) => `<button class="choice${me().age === a.id ? ' on' : ''}" data-age="${a.id}"><span>${a.icon}</span><span><b>${a.label}</b><small>${a.desc}</small></span></button>`).join('');
    $('#age-skip').classList.toggle('hidden', !!me().age);
  });
  function chooseAge(id) {
    sfx.click();
    const first = !me().age;
    const a = WR.ageInfo(id);
    me().age = a.id;
    WR.Save.save(true);
    if (!me().welcomed) { welcome(); return; }
    toast(`${a.icon} Game set for ${a.name}`, 'good');
    if (first) { show('screen-hub', false); greet(); } else WR.UI.back();
  }
  /** Coming back: an invite link, the daily gift, or the tour. */
  function greet() { if (!WR.Multi.fromUrl() && !WR.Goals.maybeDaily()) tourSoon(600); }

  // ------------------------------------------------------------------ your character
  page('screen-character', () => {
    const ch = me().character;
    const st = me().stats;
    if (document.activeElement !== $('#name-input')) $('#name-input').value = me().name;
    $('#char-preview').innerHTML = WR.Art.chef(ch);
    $('#pick-face').innerHTML = WR.CHAR_FACES.map((f) => `<button class="pick ${ch.face === f ? 'on' : ''}" data-face="${f}">${WR.Art.person(f, { head: true })}</button>`).join('');
    $('#pick-apron').innerHTML = WR.APRONS.map((c) => `<button class="pick ${ch.apron === c ? 'on' : ''}" data-apron="${c}" style="--c:${c}" aria-label="Apron color"></button>`).join('');
    $('#pick-hat').innerHTML = WR.HATS.map((h) => {
      const locked = me().level < h.level;
      return `<button class="pick ${ch.hat === h.icon ? 'on' : ''} ${locked ? 'locked' : ''}" data-hat="${h.icon}" data-level="${h.level}" title="${h.name}">${h.icon || '🚫'}${locked ? `<small>Lv ${h.level}</small>` : ''}</button>`;
    }).join('');
    $('#hub-stats').innerHTML = `<span><b>${st.bestServed}</b>Best day</span><span><b>${st.totalServed}</b>Total served</span><span><b>${st.wins || 0}</b>Races won</span><span><b>${st.bestCombo}</b>Best combo</span>`;
  });
  function pickLook(e) {
    const b = e.target.closest('.pick');
    if (!b) return;
    const ch = me().character;
    if (b.dataset.face) ch.face = b.dataset.face;
    else if (b.dataset.apron) ch.apron = b.dataset.apron;
    else if (me().level < Number(b.dataset.level)) { sfx.nope(); toast(`Unlocks at level ${b.dataset.level}`, 'bad'); return; } else ch.hat = b.dataset.hat;
    sfx.click();
    WR.Save.save();
    WR.UI.redraw();
  }

  // ------------------------------------------------------------------ settings
  function applySettings() {
    const s = me().settings;
    document.body.classList.toggle('calm', s.calm !== false);
    WR.audio.setEnabled(s.sound !== false);
    $('#mute-ico').textContent = s.sound !== false ? '🔊' : '🔇';
    $('#btn-pause-sound').textContent = s.sound !== false ? '🔊 Sound: on' : '🔇 Sound: off';
    $('#sw-sound').classList.toggle('on', s.sound !== false);
    $('#sw-calm').classList.toggle('on', s.calm !== false);
  }
  page('screen-settings', () => {
    applySettings();
    $('#age-now').textContent = WR.ageInfo(me().age).label;
    $$('.lang-btn').forEach((b) => b.classList.toggle('on', b.dataset.lang === WR.i18n.lang));
  });
  function toggle(key) {
    WR.audio.unlock();
    me().settings[key] = me().settings[key] === false;
    applySettings();
    sfx.click();
    WR.Save.save();
  }

  // ------------------------------------------------------------------ cleaning between days
  function startClean() {
    if (WR.Game.running) return;
    WR.audio.unlock();
    sfx.click();
    WR.UI.hide();
    signName();
    WR.Game.clean(me(), { onClean: (pct) => { if (pct >= 100) setTimeout(finishClean, 700); } });
    if (!(me().dirt || []).length) toast('Already sparkling clean ✨ Tap Done.', 'good');
  }
  function finishClean() {
    if (!WR.Game.cleaning) return;
    const before = (me().dirt || []).length;
    me().dirt = WR.Game.finishClean() || [];
    WR.Save.save();
    const left = me().dirt.length;
    if (before > left) toast(left ? `Cleaned ${before - left} 🧹` : 'Sparkling clean! Customers will be happier ✨', 'good');
    show('screen-hub');
  }

  // ------------------------------------------------------------------ a day
  let starting = false;
  let playStart = 0;
  let breaks = 0;
  /** After a while (20 minutes for the youngest chefs, up to 60 for adults): time for a little break? */
  function breakDue() {
    const ms = WR.ageInfo(me().age).breakMin * 60 * 1000;
    if (!playStart || Date.now() - playStart < ms * (breaks + 1)) return false;
    breaks = Math.floor((Date.now() - playStart) / ms);
    return true;
  }
  const signName = () => { $('#sign-name').textContent = (me().name || 'Rush').toUpperCase(); };
  function funName() {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    return `${pick(WR.FUN_NAMES)} ${pick(WR.FUN_SUFFIX)}`.slice(0, 13) + Math.floor(Math.random() * 90 + 10);
  }

  async function play() {
    if (starting || WR.Game.running) return;
    starting = true;
    if (WR.Multi.inRoom) WR.Multi.leave(); // just your own warung
    if (WR.Game.cleaning) finishClean();
    if (WR.Decor.arranging) WR.Decor.finish();
    if (!playStart) playStart = Date.now();
    WR.audio.unlock();
    sfx.buy();
    const p = me();
    if (!p.name) { p.name = funName(); WR.Save.save(); }
    if (WR.UI.current() === 'screen-hub') { $('#btn-open').classList.add('go'); await new Promise((r) => setTimeout(r, 180)); }
    let top = null;
    try { const c = await WR.db.get('cache', 'public'); top = c && c.value && c.value[0]; } catch (_) { /* no ranking yet */ }
    signName();
    WR.UI.hide();
    WR.Goals.newDay();
    starting = false;
    WR.Game.start(p, {
      onEnd: dayDone,
      onStat: WR.Goals.liveMissions,
      onTutorialDone() { p.tutorialDone = true; WR.Save.save(); },
    }, { best: p.stats.bestServed, top }, { tutorial: !p.tutorialDone });
  }

  /** The day is over: add everything up, save, and show the results. */
  function dayDone(r) {
    const p = me();
    const st = p.stats;
    const before = { level: p.level, best: st.bestServed, ready: WR.Collect.readyCount(p), day: p.day };
    const won = r.place === 1 && r.served > 0;
    const podium = Math.round(r.coins * (r.served > 0 ? [0.25, 0.15, 0.05][r.place - 1] || 0 : 0));
    const borongXp = r.borong.served * WR.BORONG.xp;
    const xp = r.served + (r.served > 0 ? [5, 3, 1][r.place - 1] || 0 : 0) + borongXp;
    p.coins = Math.max(0, p.coins + r.coins + podium - r.spent);
    p.day += 1;
    WR.Save.addXp(xp);
    Object.assign(p.shelf, r.shelf);
    p.dirt = r.dirt;

    // Factory lines work overnight.
    const made = [];
    for (const it of WR.SHELF) {
      const l = p.factory[it.id] || 0;
      if (!l || !p.upgrades.owned[it.id]) continue;
      const had = p.shelf[it.id] || 0;
      p.shelf[it.id] = Math.max(had, Math.min(WR.Save.shelfCap(), had + WR.factoryOutput(l)));
      if (p.shelf[it.id] > had) made.push(`${it.emoji}+${p.shelf[it.id] - had}`);
    }

    const done = WR.Meta.finishDay(p, { ...r.stats, win: won ? 1 : 0, flawless: r.served >= 10 && r.lost === 0 ? 1 : 0, stars3: r.stars === 3 ? 1 : 0 });
    st.stars = (st.stars || 0) + r.stars;
    st.rounds++;
    st.totalServed += r.served;
    st.totalCoins += r.coins;
    st.bestServed = Math.max(st.bestServed, r.served);
    st.bestCoins = Math.max(st.bestCoins, r.coins);
    st.bestCombo = Math.max(st.bestCombo, r.combo);
    if (won) st.wins = (st.wins || 0) + 1;
    WR.Collect.addLife(p, { ...r.stats, vip: r.vip || 0 });
    const stickers = WR.Collect.addStickers(p, r.stickers);
    WR.Save.addXp(0);
    const chests = WR.Collect.payStars(p);

    const pub = { served: r.served, coins: r.coins + podium, combo: r.combo, day: before.day, level: p.level, house: p.house, face: p.character.face };
    const bd = p.bestDay;
    if (r.served > 0 && !p.settings.testMode && (!bd || pub.served > bd.served || (pub.served === bd.served && pub.coins > bd.coins))) p.bestDay = pub;
    WR.Save.save();
    WR.Save.sync();
    results({ r, before, podium, borongXp, xp, done, stickers, chests, made });
    rank(r, pub, before.day);
  }

  let score = null; // for "Copy score"
  function results({ r, before, podium, borongXp, xp, done, stickers, chests, made }) {
    const p = me();
    const record = r.served > before.best && r.served > 0;
    score = { served: r.served, coins: r.coins + podium, day: before.day };
    $('#res-title').textContent = `Day ${before.day} done!`;
    $$('#res-stars i').forEach((el, i) => {
      el.classList.remove('on');
      if (i < r.stars) setTimeout(() => { el.classList.add('on'); sfx.ready(); const b = el.getBoundingClientRect(); if (b.width) WR.Sparks.stars({ x: b.left + b.width / 2, y: b.top + b.height / 2 }, 9); }, 450 + i * 380);
    });
    $('#res-record').classList.toggle('hidden', !record);
    countUp($('#res-served'), r.served);
    countUp($('#res-coins'), r.coins + podium);
    const next = WR.starTargets(before.level)[r.stars];
    const near = [];
    if (r.stars < 3) near.push(`Only <b>${next - r.served}</b> more customer${next - r.served > 1 ? 's' : ''} for ${'⭐'.repeat(r.stars + 1)}!`);
    if (!record && r.served < before.best && before.best - r.served <= 6) near.push(`So close! <b>${before.best - r.served}</b> short of your best (${before.best}).`);
    $('#res-near').innerHTML = near.join(' ');
    $('#res-level').textContent = p.level;
    $('#res-xp-fill').style.transform = `scaleX(${WR.Goals.xp().frac})`;
    $('#res-xp').textContent = `+${xp + done.reduce((s, m) => s + m.xp, 0)} XP`;
    WR.Goals.lucky(r.stars);
    $('#res-missions').innerHTML = done.map((m) => WR.Goals.missionRow(m, WR.Goals.pays(m), null, true)).join('');
    $('#res-podium').innerHTML = `<div class="podium-title">🏁 Race: <b>${ordinal(r.place)}</b> of ${r.racers}${podium ? ` · <b>+${podium} 🪙</b>` : ''}</div>` + r.raceLine.slice(0, 4).map((x, i) => `<div class="podium-row ${x.you ? 'you' : ''}"><span>${['🥇', '🥈', '🥉'][i] || i + 1}</span><span>${x.icon}</span><span class="pn">${esc(x.name)}</span><b>${x.count}</b></div>`).join('');
    $('#res-combo').textContent = r.combo;
    $('#res-lost').textContent = r.lost;
    $('#res-spent').textContent = r.spent;

    const notes = [];
    const s = (n) => (n > 1 ? 's' : '');
    if (breakDue()) notes.push('<b class="break-note">💧 You have played for a while. Time for a little break: stretch, drink some water and rest your eyes. Your warung will wait for you!</b>');
    if (stickers.stickers.length) notes.push(`📖 New sticker${s(stickers.stickers.length)}: ${stickers.stickers.map((x) => x.icon).join(' ')} <b>+${stickers.base}</b> coins`);
    stickers.pages.forEach((pg) => notes.push(`📖 Page complete: ${pg.icon} ${esc(pg.name)}! <b>+${WR.Collect.pageCoins(p.level)}</b> coins, +10 XP`));
    if (stickers.album) notes.push(`🎉 You collected <b>every sticker</b>! <b>+${WR.Collect.ALBUM_DONE.coins}</b> coins, +${WR.Collect.ALBUM_DONE.xp} XP`);
    chests.forEach((c) => notes.push(`🌟 Juragan star #${c.n}! Chest: <b>+${c.coins}</b> coins`));
    const ready = WR.Collect.readyCount(p);
    if (ready > before.ready) notes.push(`🏅 ${ready} trophy reward${s(ready)} ready! <button class="link-btn inline" data-go="screen-trophies">Claim them</button>`);
    if (r.borong.came) notes.push(r.borong.served ? `🛍️ Tante Borong bought it all: <b>+${r.borong.coins}</b> coins, +${borongXp} XP` : '🛍️ Tante Borong left without her shopping 💅');
    if (made.length) notes.push(`🏭 Made overnight: ${made.join(' ')}`);
    const nu = WR.Goals.nextUnlock();
    if (nu) notes.push(`⭐ <b>${Math.max(0, WR.levelXp(nu.L) - p.xp)} XP</b> to level ${nu.L}: ${nu.u.icon} ${esc(nu.u.text)}`);
    else { const sp = WR.Collect.starProgress(p.xp); notes.push(`🌟 <b>${sp.need - sp.have} XP</b> to the next Juragan star (a chest of coins)`); }
    const gone = WR.SHELF.filter((it) => p.upgrades.owned[it.id] && !(p.shelf[it.id] > 0));
    if (gone.length) notes.push(`🗄️ Sold out: ${gone.map((it) => it.emoji).join(' ')} — restock at the Shelf`);
    $('#res-notes').innerHTML = notes.map((n) => `<span>${n}</span>`).join('');

    WR.UI.forget();
    show('screen-results', false);
    $('.res-scroll').scrollTop = 0;
    if (record) setTimeout(() => { sfx.record(); WR.Sparks.confetti(120); }, 500);
    WR.Goals.maybeLevelUp(before.level, 1900);
  }

  /** Put the day on the leaderboards and say where it landed. */
  async function rank(r, pub, day) {
    const el = $('#res-rank');
    el.textContent = '';
    let local = null;
    try {
      local = await WR.leaderboard.addLocal({ ...pub, name: me().name, lost: r.lost, day, date: Date.now() });
      me().lastLocalId = local.id;
      WR.Save.save(true);
    } catch (e) { console.warn(e); }
    const here = local ? `📱 #${local.rank} of ${local.total} on this device` : '';
    const say = (t) => { el.innerHTML = `${here}<br>${t}`; };
    if (r.served === 0) { el.textContent = 'Serve at least one customer to get on the leaderboard.'; return; }
    if (me().settings.testMode) { say('🧪 Test mode: this day is not posted on the public leaderboard.'); return; }
    if (!WR.leaderboard.publicAvailable()) { say('Public leaderboard is offline here.'); return; }
    if (!WR.Save.loggedIn()) { say('<button class="link-btn inline" data-go="screen-account">Log in or create an account</button> to put your best day on the public leaderboard.'); return; }
    say('🌏 Submitting to the public leaderboard…');
    const res = await WR.leaderboard.submitPublic(pub, me().account.token);
    if (res.ok) {
      if (res.id != null) WR.onPublicIds([res.id]);
      const where = res.rank ? `🌏 <b>#${res.rank}</b> on the public leaderboard` : '🌏 Not in the public top yet — keep upgrading';
      say(res.best ? `${where}<br>New best day for ${esc(me().account.name)}` : `${where}<br>Your best day (${res.entry ? res.entry.served : '?'} served) stays on the board`);
    } else if (res.status === 401) { WR.Save.setAccount(null); say('Your login ran out. <button class="link-btn inline" data-go="screen-account">Log in again</button>'); }
    else if (res.queued) say("🌏 Couldn't reach the server — your score will upload next time.");
    else say(`🌏 Not submitted: ${esc(res.error)}`);
  }

  function ordinal(n) {
    if (WR.i18n.lang === 'id') return 'ke-' + n;
    return n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
  }
  function countUp(el, to) {
    const t0 = performance.now();
    const ms = Math.min(1200, 300 + to * 30);
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      el.textContent = Math.round(to * (1 - Math.pow(1 - t, 3)));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** Copy "I served X customers and earned Y coins" plus the game's link. */
  function copyScore() {
    if (!score) return;
    const text = `${WR.i18n.t(`I served ${score.served} customers and earned ${score.coins} coins on day ${score.day} of Warung Rush! 🍜`)} ${location.href}`;
    const ok = () => { sfx.click(); toast('Score copied! 📋', 'good'); };
    const old = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      let done = false;
      try { done = document.execCommand('copy'); } catch (e) { /* not allowed */ }
      ta.remove();
      if (done) ok(); else toast("Couldn't copy here — try a different browser", 'bad');
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, old);
    else old();
  }

  // ------------------------------------------------------------------ pause
  function pause() { if (WR.Game.pause()) show('screen-pause', false); }
  function resume() { WR.UI.hide(); WR.Game.resume(); }

  // ------------------------------------------------------------------ buttons and keys
  function bind() {
    const click = (id, fn) => $(id).addEventListener('click', fn);
    WR.UI.bind();
    WR.Shop.bind();
    WR.Goals.bind();
    WR.Account.bind();
    WR.Admin.bind();
    click('#btn-open', play);
    click('#btn-res-again', play);
    click('#btn-res-home', () => { sfx.click(); show('screen-hub'); greet(); });
    click('#btn-res-board', () => { sfx.click(); show('screen-board'); });
    click('#btn-res-copy', copyScore);
    click('#hub-me', () => WR.UI.go('screen-character'));
    click('#area-clean', startClean);
    click('#btn-clean-done', finishClean);
    click('#btn-decor-done', () => WR.Decor.finish());

    // First visit
    $$('[data-first-lang]').forEach((b) => b.addEventListener('click', () => { sfx.click(); if (!WR.i18n.choose(b.dataset.firstLang)) firstVisit(); })); // another language reloads the page first
    $('#age-choices').addEventListener('click', (e) => { const b = e.target.closest('[data-age]'); if (b) chooseAge(b.dataset.age); });
    click('#age-skip', () => chooseAge('14'));
    click('#btn-char-done', characterDone);

    // Character
    $('#name-input').addEventListener('input', (e) => { me().name = WR.UI.cleanName(e.target.value); WR.Save.save(); });
    $('#name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    $('#screen-character').addEventListener('click', pickLook);

    // Settings
    click('#btn-mute', () => toggle('sound'));
    click('#btn-pause-sound', () => toggle('sound'));
    click('#btn-calm', () => toggle('calm'));
    click('#btn-age', () => { sfx.click(); show('screen-age'); });
    $$('.lang-btn').forEach((b) => b.addEventListener('click', () => { if (b.dataset.lang !== WR.i18n.lang) { WR.Save.save(); WR.i18n.set(b.dataset.lang); } }));
    click('#btn-hub-tut', () => WR.UI.ask({
      title: 'Play the tutorial again?', text: 'Mbok Darmi shows you how to cook, serve and clean again, at the start of your next day.', yes: 'Start', no: 'Not now', calm: true,
      onYes() { me().tutorialDone = false; WR.Save.save(); play(); }, onNo() { WR.UI.back(); },
    }));
    click('#btn-replay-tips', () => { me().seenTips = {}; WR.Save.save(); toast('Mbok Darmi will explain everything again 👵🏽', 'good'); show('screen-hub'); tourSoon(300); });
    click('#btn-reset', () => WR.UI.ask({
      title: 'Reset everything?', yes: 'Reset', text: "Your coins, levels, house, upgrades and this device's scores will be deleted. You'll be logged out, and your online save stays: log in again to get it back.",
      onYes() {
        WR.UI.ask({
          title: 'Type RESET to confirm', yes: 'Delete my progress', typed: 'RESET', text: "This deletes this device's progress and can't be undone. Your online account and its save are not touched.",
          async onYes() { await WR.Save.reset(); toast('Fresh start! Selamat berjualan 🍜'); show('screen-hub'); },
        });
      },
    }));

    // During a day
    click('#btn-pause', () => (WR.Game.paused ? resume() : pause()));
    click('#btn-resume', resume);
    click('#btn-close-early', () => { WR.UI.hide(); WR.Game.closeEarly(); });
    click('#btn-toggle-shop', () => WR.Game.toggleClosed());
    click('#btn-reopen', () => WR.Game.setClosed(false));
    click('#btn-deep-clean', () => WR.Game.deepClean());

    document.addEventListener('keydown', (e) => {
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return; // typing a name or password
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'm') { toggle('sound'); return; }
      if (WR.Game.running) {
        if (k === 'escape' || k === 'p') { e.preventDefault(); if (WR.Game.paused) resume(); else pause(); return; }
        if (!e.repeat && WR.Game.key(k, e.shiftKey)) e.preventDefault();
        return;
      }
      const ok = k === 'escape' || k === 'enter';
      if (WR.Game.cleaning) { if (ok) finishClean(); return; }
      if (WR.Decor.arranging) { if (ok) WR.Decor.finish(); return; }
      if (k === 'escape' && WR.UI.canGoBack) WR.UI.back();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
    window.addEventListener('blur', pause);
  }

  WR.App = { signName, tourSoon, applySettings, play, finishClean };

  (async function init() {
    await WR.Save.load();
    applySettings();
    WR.Art.watch(); // from here on, every emoji on the page becomes a picture
    bind();
    WR.Multi.init({ profile: me, save() { WR.Save.save(); WR.Save.sync(); }, show, hideScreens: WR.UI.hide, toast, levelUp: WR.Goals.levelUp, play, finishClean });
    if (!(await WR.db.isPersistent())) toast("Storage is unavailable in this browser mode — progress won't be saved.", 'bad');
    WR.Game.preview(me()); // the stall behind windows
    if (!me().welcomed) firstVisit();
    else if (!me().age) show('screen-age', false); // players from before ages: asked once
    else { show('screen-hub', false); greet(); }
    if (WR.leaderboard.publicAvailable()) WR.leaderboard.flushPending().catch(() => {});
    if (WR.Save.loggedIn() && !me().account.syncedAt) WR.Save.syncSoon(3000);
  })();
})();
