// Things to work toward: missions, the level road, trophies, the sticker album, level-ups, the lucky
// box and the daily gift.
(function () {
  const { $, $$, esc, toast, page, bar, show } = WR.UI;
  const me = () => WR.Save.p;
  const sfx = WR.audio.sfx;
  const fmtN = (n) => (n >= 1e6 ? n / 1e6 + 'M' : n >= 1e4 ? n / 1e3 + 'K' : String(n));

  // How to use each kind of unlock: [what to do, page to open].
  const HOW = {
    product: ['Buy it at the 🖥️ Computer', 'screen-shop'], shelf: ['Sign the supplier at the 🗄️ Shelf', 'screen-shelf'], upgrade: ['Buy it at the 🖥️ Computer', 'screen-shop'],
    event: ['Happens by itself during a day'], house: ['Move in at 🏠 House', 'screen-house'], factory: ['Open the 🏭 Factory', 'screen-factory'], hat: ['Wear it at 🧑‍🍳 Character', 'screen-character'],
    special: ['She visits by herself: stock up first!'], merge: ['Appears under the kitchen once you own both foods'], customer: ['Comes by itself; Mbok Darmi explains when they arrive'],
    furniture: ['Buy it at the 🛋️ Furniture store', 'screen-furniture'], rep: ['Automatic: every sale pays more'],
  };

  // ------------------------------------------------------------------ levels
  function xp() {
    const L = me().level;
    if (L >= WR.MAX_LEVEL) { const s = WR.Collect.starProgress(me().xp); return { frac: s.have / s.need, text: `🌟 ${s.stars} · ${s.have} / ${s.need} XP` }; }
    const a = WR.levelXp(L);
    const b = WR.levelXp(L + 1);
    return { frac: (me().xp - a) / (b - a), text: `${me().xp - a} / ${b - a} XP` };
  }
  function nextUnlock() {
    const L = me().level + 1;
    if (L > WR.MAX_LEVEL) return null;
    return { L, u: WR.LEVEL_UNLOCKS[L].find((x) => x.kind !== 'rep') || WR.LEVEL_UNLOCKS[L][0] };
  }
  page('screen-levels', () => {
    $('#levels-level').textContent = me().level;
    $('#levels-xp').textContent = me().xp;
    $('#levels-fill').style.transform = `scaleX(${xp().frac})`;
    $('#level-road').innerHTML = Array.from({ length: WR.MAX_LEVEL }, (_, i) => {
      const L = i + 1;
      const state = L < me().level ? 'done' : L === me().level ? 'current' : 'future';
      return `<li class="${state}"><span class="lr-num">${L}</span><span class="lr-items">${WR.LEVEL_UNLOCKS[L].map((u) => `<span title="${esc(HOW[u.kind][0])}">${u.icon} ${esc(u.text)}</span>`).join('')}</span><span class="lr-xp">${state === 'future' ? WR.levelXp(L) + ' XP' : '✔'}</span></li>`;
    }).join('');
    const cur = $('#level-road .current');
    if (cur) setTimeout(() => cur.scrollIntoView({ block: 'center' }), 30);
  });
  function levelUp(from, to) {
    const items = [];
    for (let L = from + 1; L <= to; L++) WR.LEVEL_UNLOCKS[L].forEach((u) => items.push({ L, ...u }));
    $('#lu-level').textContent = to;
    $('#lu-list').innerHTML = items.map((u) => `<li><span>${u.icon}</span><div class="lu-text">${esc(u.text)}<small class="lu-how">${HOW[u.kind][0]}</small></div>${HOW[u.kind][1] ? `<button class="lu-go" data-lu-go="${HOW[u.kind][1]}">Go</button>` : ''}</li>`).join('');
    sfx.record();
    WR.Sparks.confetti(110);
    show('screen-levelup');
  }
  /** Show the level-up window if you passed a level. */
  function maybeLevelUp(before, wait = 400) { if (me().level > before) setTimeout(() => { if (!WR.Game.running) levelUp(before, me().level); }, wait); }

  // ------------------------------------------------------------------ missions
  const missionRow = (d, right, frac, done) => `<div class="mission ${done ? 'done' : ''}"><span class="m-icon">${d.icon}</span><span class="m-body"><span class="m-text">${esc(d.text)}</span>${frac == null ? '' : bar(frac)}</span><span class="m-reward">${right}</span></div>`;
  const pays = (m) => `🪙${m.coins}<small>+${m.xp} XP</small>`;
  function missions(wrap) {
    WR.Meta.ensureMissions(me());
    wrap.innerHTML = me().missions.map((m) => {
      const d = WR.Meta.describe(m);
      const v = Math.min(m.goal, WR.Meta.valueOf(m, null));
      return missionRow(d, pays(m), d.type === 'sum' ? v / m.goal : null, v >= m.goal);
    }).join('');
  }
  let told = new Set();
  /** Live check during a day. */
  function liveMissions(numbers) {
    for (const m of WR.Meta.liveDone(me(), numbers)) {
      if (told.has(m.id)) continue;
      told.add(m.id);
      const d = WR.Meta.describe(m);
      $('#mission-pop').innerHTML = `<b>📋 Mission complete!</b><span>${d.icon} ${esc(d.text)}</span>`;
      WR.UI.replay($('#mission-pop'), 'show');
      sfx.record();
    }
  }

  // ------------------------------------------------------------------ trophies
  let popT = 0;
  page('screen-trophies', () => {
    const list = WR.Collect.trophies(me()).sort((a, b) => b.ready - a.ready || a.done - b.done);
    const got = WR.Collect.tiersClaimed(me());
    const all = WR.TROPHIES.length * 4;
    $('#trophy-summary').innerHTML = `<span>🏅 <b>${got}</b> / ${all} medals</span>${bar(got / all)}`;
    $('#trophy-list').innerHTML = list.map((t) => {
      const tier = WR.TROPHY_TIERS[t.tier];
      const medals = WR.TROPHY_TIERS.map((x, i) => `<span class="tm${i < t.claimed ? ' on' : ''}" title="${x.name}">${x.icon}</span>`).join('');
      const right = t.done ? '<span class="tr-done">✔</span>' : t.ready ? `<button class="btn btn-go tr-claim" data-claim="${t.id}">Claim!</button>` : `<span class="tr-reward">${tier.icon}<small>🪙${fmtN(tier.coins)}</small></span>`;
      return `<li class="trophy${t.ready ? ' ready' : ''}${t.done ? ' done' : ''}"><span class="tr-ico">${t.icon}</span><div class="tr-body"><b>${t.name}</b><span class="tr-goal">${t.done ? 'You got every medal!' : t.text(fmtN(t.goal))}</span>${t.done ? '' : `<span class="tr-line">${bar(t.val / t.goal)}<small class="tr-val">${fmtN(Math.min(t.val, t.goal))} / ${fmtN(t.goal)}</small></span>`}<span class="tr-medals">${medals}</span></div>${right}</li>`;
    }).join('');
  });
  function claimTrophy(id) {
    const before = me().level;
    const rw = WR.Collect.claim(me(), id);
    if (!rw) return;
    WR.Save.addXp(0);
    WR.Collect.payStars(me());
    WR.Save.save();
    WR.Save.sync();
    sfx.trophy();
    WR.Sparks.confetti(90);
    const pop = $('#claim-pop');
    pop.innerHTML = `<span class="cp-pic">${rw.icon}</span><b>${rw.trophy.name}</b><span>${rw.name}</span><span class="cp-rw">+${rw.coins} 🪙 · +${rw.xp} XP</span><small>Tap to close</small>`;
    WR.UI.replay(pop, 'show');
    clearTimeout(popT);
    popT = setTimeout(() => pop.classList.remove('show'), 2600);
    WR.UI.redraw();
    if (me().level > before) setTimeout(() => { pop.classList.remove('show'); levelUp(before, me().level); }, 1800);
  }

  // ------------------------------------------------------------------ album
  page('screen-album', () => {
    const n = WR.Collect.albumCount(me());
    const total = WR.Collect.total();
    const L = me().level;
    $('#album-summary').innerHTML = `<span>📖 <b>${n}</b> / ${total} stickers</span>${bar(n / total)}`;
    $('#album-pages').innerHTML = WR.Collect.pages(me()).map((pg) => `
      <section class="al-page${pg.done ? ' done' : ''}"><h3><span>${pg.icon} ${pg.name}</span><small>${pg.count} / ${pg.items.length}</small><span class="al-reward">${pg.done ? '✔ Complete!' : `Full page: 🪙${WR.Collect.pageCoins(L)}`}</span></h3>
        <div class="al-grid">${pg.items.map((it, i) => `<div class="stk${it.got ? ' got' : ''}" style="--r:${((i * 37) % 7) - 3}deg"><span class="stk-e${it.got ? '' : ' sil'}">${WR.stickerArt(it.key, it.icon)}</span><small>${it.got ? esc(it.name) : L < it.level ? `🔒 Lv ${it.level}` : pg.how}</small></div>`).join('')}</div></section>`).join('')
      + `<p class="al-foot">Every sticker: 🪙${WR.Collect.stickerCoins(L)} · All ${total}: 🪙${WR.Collect.ALBUM_DONE.coins} + ${WR.Collect.ALBUM_DONE.xp} XP</p>`;
  });

  // ------------------------------------------------------------------ daily gift
  let gift = null;
  function maybeDaily() {
    if (!me().tutorialDone || WR.Game.running) return false;
    gift = WR.Meta.dailyGift(me());
    if (!gift) return false;
    $('#daily-sub').textContent = gift.count > 1 ? `🔥 ${gift.count} days in a row! Come back tomorrow for an even bigger gift.` : 'Come back every day: the gift grows for 7 days!';
    $('#daily-row').innerHTML = WR.Meta.STREAK_MULT.map((_, i) => `<div class="dr ${i < gift.idx ? 'got' : i === gift.idx ? 'today' : ''}"><small>${i + 1}</small><span>${i < gift.idx ? '✔' : i === 6 ? '💰' : '🎁'}</span></div>`).join('');
    $('#daily-gift').innerHTML = `<span>🪙 ${gift.coins}</span>${gift.xp ? ` <span>⭐ ${gift.xp} XP</span>` : ''}`;
    show('screen-daily');
    return true;
  }
  function claimDaily() {
    if (!gift) return;
    const before = me().level;
    WR.Meta.claimGift(me(), gift);
    gift = null;
    WR.Save.addXp(0);
    WR.Save.save();
    sfx.pay();
    WR.Sparks.confetti(60);
    toast('Gift claimed! 🎁', 'good');
    show('screen-hub');
    WR.App.tourSoon(500);
    maybeLevelUp(before);
  }

  // ------------------------------------------------------------------ lucky box
  let boxes = null;
  function lucky(stars) {
    boxes = stars > 0 ? WR.Meta.rollBox(me(), stars) : null;
    $('#res-lucky').classList.toggle('hidden', !boxes);
    $('#res-lucky').classList.remove('opened');
    if (!boxes) return;
    $('.lucky-title').textContent = stars >= 3 ? 'Kotak Hoki: 3-star boxes have better prizes. Pick one!' : 'Kotak Hoki: pick a lucky box!';
    $('#lucky-boxes').innerHTML = boxes.map((_, i) => `<button class="lbox" data-box="${i}" aria-label="Lucky box"><span class="lb-front">🎁</span><span class="lb-back"></span></button>`).join('');
  }
  function openBox(i) {
    if (!boxes) return;
    const all = boxes;
    boxes = null;
    const before = me().level;
    WR.Meta.applyReward(me(), all[i], WR.Save.shelfCap());
    WR.Save.addXp(0);
    WR.Save.save();
    $('#res-lucky').classList.add('opened');
    $$('.lbox').forEach((b, j) => {
      b.querySelector('.lb-back').innerHTML = `<span>${all[j].icon}</span><small>${esc(all[j].label)}</small>`;
      b.classList.add(j === i ? 'picked' : 'missed', 'open');
      if (all[j].jackpot) b.classList.add('jackpot');
    });
    $('.lucky-title').textContent = all[i].jackpot ? '💎 JACKPOT!!' : `You got: ${all[i].label}!`;
    WR.Sparks.confetti(all[i].jackpot ? 160 : 35);
    sfx[all[i].jackpot ? 'record' : 'pay']();
    maybeLevelUp(before, 900);
  }

  function bind() {
    $('#trophy-list').addEventListener('click', (e) => { const b = e.target.closest('[data-claim]'); if (b) claimTrophy(b.dataset.claim); });
    $('#claim-pop').addEventListener('click', () => $('#claim-pop').classList.remove('show'));
    $('#btn-daily-claim').addEventListener('click', claimDaily);
    $('#lucky-boxes').addEventListener('click', (e) => { const b = e.target.closest('[data-box]'); if (b) openBox(Number(b.dataset.box)); });
    $('#lu-list').addEventListener('click', (e) => { const b = e.target.closest('[data-lu-go]'); if (b) { WR.UI.forget(); show('screen-hub', false); WR.UI.go(b.dataset.luGo); } });
  }

  WR.Goals = { bind, xp, nextUnlock, missions, missionRow, pays, liveMissions, newDay() { told = new Set(); }, levelUp, maybeLevelUp, maybeDaily, lucky };
})();
