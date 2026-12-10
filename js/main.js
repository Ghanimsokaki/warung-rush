// App shell: profile (IndexedDB), screens, shop, leaderboard, results, input.
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  let profile = null;
  const screenStack = [];
  let boardTab = 'public';

  // ---------------------------------------------------------------- profile
  function defaultProfile() {
    return {
      id: 'main',
      version: 1,
      name: '',
      coins: 0,
      day: 1,
      upgrades: { owned: { esteh: true, gorengan: true }, speed: {}, price: {}, g: {} },
      stats: { rounds: 0, totalServed: 0, totalCoins: 0, bestServed: 0, bestCoins: 0, bestCombo: 0 },
      settings: { sound: true },
      publicIds: [],
      lastLocalId: null,
    };
  }

  function merge(base, saved) {
    if (!saved || typeof saved !== 'object') return base;
    for (const k of Object.keys(base)) {
      if (!(k in saved)) continue;
      const b = base[k];
      const v = saved[k];
      if (b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object') base[k] = merge(b, v);
      else base[k] = v;
    }
    // keep keys that only exist in saved nested maps (e.g. upgrade levels)
    for (const k of Object.keys(saved)) if (!(k in base)) base[k] = saved[k];
    return base;
  }

  async function loadProfile() {
    let saved = null;
    try { saved = await WR.db.get('profile', 'main'); } catch (e) { console.warn(e); }
    profile = merge(defaultProfile(), saved);
  }

  function saveProfile() {
    return WR.db.put('profile', profile).catch((e) => console.warn('save failed', e));
  }

  WR.onPublicIds = (ids) => {
    profile.publicIds = [...new Set([...(profile.publicIds || []), ...ids])].slice(-200);
    saveProfile();
  };

  // ---------------------------------------------------------------- helpers
  function cleanName(s) {
    return String(s || '')
      .replace(/[\u0000-\u001f\u007f<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 16);
  }

  function funName() {
    const p = WR.FUN_NAMES[Math.floor(Math.random() * WR.FUN_NAMES.length)];
    const s = WR.FUN_SUFFIX[Math.floor(Math.random() * WR.FUN_SUFFIX.length)];
    return `${p} ${s}`.slice(0, 13) + Math.floor(Math.random() * 90 + 10);
  }

  let toastTimer = 0;
  function toast(msg, kind) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show ' + (kind || '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function timeAgo(ts) {
    const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.round(h / 24);
    return d < 30 ? `${d}d ago` : new Date(ts).toLocaleDateString();
  }

  // ---------------------------------------------------------------- screens
  function show(id, push = true) {
    const current = $$('.screen').find((s) => !s.classList.contains('hidden'));
    if (push && current && current.id !== id) screenStack.push(current.id);
    $$('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== id));
    document.body.classList.toggle('menu-open', !!id);
    if (id === 'screen-title') { screenStack.length = 0; refreshTitle(); }
    if (id === 'screen-shop') renderShop();
    if (id === 'screen-board') renderBoard();
  }

  function hideScreens() {
    $$('.screen').forEach((s) => s.classList.add('hidden'));
    document.body.classList.remove('menu-open');
  }

  function back() {
    WR.audio.sfx.click();
    show(screenStack.pop() || 'screen-title', false);
  }

  function refreshTitle() {
    $('#name-input').value = profile.name;
    $('#title-coins').textContent = profile.coins;
    $('#title-best').textContent = profile.stats.bestServed;
    $('#title-day').textContent = profile.day;
    $('#hud-day').textContent = profile.day;
    $('#sign-name').textContent = (profile.name || 'Rush').toUpperCase();
    if (!WR.Game.running) WR.Game.preview(profile);
  }

  let confirmCb = null;
  function confirmBox(title, text, yesLabel, cb) {
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    $('#btn-confirm-yes').textContent = yesLabel;
    confirmCb = cb;
    show('screen-confirm');
  }

  // ---------------------------------------------------------------- play
  function play() {
    WR.audio.unlock();
    let name = cleanName($('#name-input').value || profile.name);
    if (!name) {
      name = funName();
      toast(`No name? You're "${name}" for now — change it on the title screen.`);
    }
    profile.name = name;
    saveProfile();
    $('#sign-name').textContent = name.toUpperCase();
    $('#hud-day').textContent = profile.day;
    hideScreens();
    WR.Game.start(profile, { onEnd: onRoundEnd });
  }

  async function onRoundEnd(r) {
    const dayPlayed = profile.day;
    const prevBest = profile.stats.bestServed;
    profile.coins += r.coins;
    profile.day += 1;
    const st = profile.stats;
    st.rounds++;
    st.totalServed += r.served;
    st.totalCoins += r.coins;
    st.bestServed = Math.max(st.bestServed, r.served);
    st.bestCoins = Math.max(st.bestCoins, r.coins);
    st.bestCombo = Math.max(st.bestCombo, r.combo);

    const entry = {
      name: profile.name,
      served: r.served,
      coins: r.coins,
      combo: r.combo,
      lost: r.lost,
      day: dayPlayed,
      date: Date.now(),
    };
    let local = null;
    try {
      local = await WR.leaderboard.addLocal(entry);
      profile.lastLocalId = local.id;
    } catch (e) { console.warn(e); }
    await saveProfile();

    // Results screen
    const record = r.served > prevBest && r.served > 0;
    $('#res-title').textContent = `Day ${dayPlayed} done!`;
    $('#res-record').classList.toggle('hidden', !record);
    $('#res-coins').textContent = r.coins;
    $('#res-combo').textContent = r.combo;
    $('#res-lost').textContent = r.lost;
    $('#res-vip').textContent = r.vip;
    $('#hud-day').textContent = profile.day;
    countUp($('#res-served'), r.served);
    show('screen-results', false);
    screenStack.length = 0;
    if (record) setTimeout(() => WR.audio.sfx.record(), 500);

    const rankEl = $('#res-rank');
    const localTxt = local ? `📱 #${local.rank} of ${local.total} on this device` : '';
    if (r.served === 0) {
      rankEl.innerHTML = `Serve at least one customer to get on the leaderboard.`;
      return;
    }
    if (!WR.leaderboard.publicAvailable()) {
      rankEl.innerHTML = `${localTxt}<br><small>Public leaderboard is offline (run <code>npm start</code> to host it).</small>`;
      return;
    }
    rankEl.innerHTML = `${localTxt}<br><small>🌏 Submitting to the public leaderboard…</small>`;
    const res = await WR.leaderboard.submitPublic({
      name: entry.name, served: entry.served, coins: entry.coins, combo: entry.combo, day: entry.day,
    });
    if (res.ok) {
      if (res.id != null) WR.onPublicIds([res.id]);
      rankEl.innerHTML = res.rank
        ? `🌏 <b>#${res.rank}</b> on the public leaderboard!<br><small>${localTxt}</small>`
        : `🌏 Submitted! Not in the public top yet — keep upgrading.<br><small>${localTxt}</small>`;
    } else if (res.queued) {
      rankEl.innerHTML = `${localTxt}<br><small>🌏 Couldn't reach the server — your score will upload next time.</small>`;
    } else {
      rankEl.innerHTML = `${localTxt}<br><small>🌏 Not submitted: ${esc(res.error)}</small>`;
    }
  }

  function countUp(el, to) {
    const start = performance.now();
    const dur = Math.min(1200, 300 + to * 30);
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - t, 3)));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- shop
  function pips(lvl, max) {
    return `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>`;
  }

  function buyBtn(key, cost, label) {
    const can = profile.coins >= cost;
    return `<button class="buy ${can ? '' : 'cant'}" data-buy="${key}" data-cost="${cost}">${label ? `<span>${label}</span>` : ''}<b>🪙 ${cost}</b></button>`;
  }

  function renderShop() {
    $('#shop-coins').textContent = profile.coins;
    const up = profile.upgrades;
    const P = WR.PRODUCT_UPGRADES;

    $('#shop-products').innerHTML = WR.PRODUCTS.map((p) => {
      const owned = !!up.owned[p.id];
      if (!owned) {
        return `<div class="shop-item locked">
          <div class="si-emoji">${p.emoji}<span class="lock">🔒</span></div>
          <div class="si-body">
            <div class="si-title">${p.name} <small>sells for 🪙${p.price}${p.batch > 1 ? ` · makes ${p.batch}` : ''}</small></div>
            <div class="si-desc">Buy a <b>${p.equip}</b> to make and sell ${p.name}.</div>
            ${buyBtn('own:' + p.id, p.cost, 'Buy ' + p.equip)}
          </div></div>`;
      }
      const sl = up.speed[p.id] || 0;
      const pl = up.price[p.id] || 0;
      const t = (l) => (p.time * Math.pow(P.speed.factor, l)).toFixed(1);
      const pr = (l) => Math.round(p.price * (1 + P.price.bonus * l) * 10) / 10;
      return `<div class="shop-item">
        <div class="si-emoji">${p.emoji}</div>
        <div class="si-body">
          <div class="si-title">${p.name} <small>${p.equip}${p.batch > 1 ? ` · makes ${p.batch}` : ''}</small></div>
          <div class="up-row">
            <div class="up-info"><span class="up-label">${P.speed.icon} Speed ${t(sl)}s${sl < P.speed.max ? ` → ${t(sl + 1)}s` : ''}</span>${pips(sl, P.speed.max)}</div>
            ${sl < P.speed.max ? buyBtn('speed:' + p.id, WR.productUpgradeCost(p, 'speed', sl)) : '<span class="maxed">MAX</span>'}
          </div>
          <div class="up-row">
            <div class="up-info"><span class="up-label">${P.price.icon} Recipe 🪙${pr(pl)}${pl < P.price.max ? ` → ${pr(pl + 1)}` : ''}</span>${pips(pl, P.price.max)}</div>
            ${pl < P.price.max ? buyBtn('price:' + p.id, WR.productUpgradeCost(p, 'price', pl)) : '<span class="maxed">MAX</span>'}
          </div>
        </div></div>`;
    }).join('');

    $('#shop-global').innerHTML = WR.GLOBAL_UPGRADES.map((u) => {
      const lvl = up.g[u.id] || 0;
      const max = u.costs.length;
      return `<div class="shop-item">
        <div class="si-emoji">${u.icon}</div>
        <div class="si-body">
          <div class="si-title">${u.name} ${pips(lvl, max)}</div>
          <div class="si-desc">${u.desc(lvl)}${lvl < max ? `<br><span class="next">Next: ${u.desc(lvl + 1)}</span>` : ''}</div>
          ${lvl < max ? buyBtn('g:' + u.id, u.costs[lvl], lvl ? 'Upgrade' : 'Buy') : '<span class="maxed">MAX LEVEL</span>'}
        </div></div>`;
    }).join('');
  }

  function buy(key) {
    const [kind, id] = key.split(':');
    const up = profile.upgrades;
    let cost;
    let label;
    if (kind === 'own') {
      const p = WR.PRODUCTS.find((x) => x.id === id);
      if (up.owned[id]) return;
      cost = p.cost;
      label = `${p.equip}! You can now make ${p.emoji} ${p.name}`;
    } else if (kind === 'speed' || kind === 'price') {
      const p = WR.PRODUCTS.find((x) => x.id === id);
      const lvl = up[kind][id] || 0;
      if (lvl >= WR.PRODUCT_UPGRADES[kind].max) return;
      cost = WR.productUpgradeCost(p, kind, lvl);
      label = `${p.name}: ${WR.PRODUCT_UPGRADES[kind].label} Lv ${lvl + 1}`;
    } else if (kind === 'g') {
      const u = WR.GLOBAL_UPGRADES.find((x) => x.id === id);
      const lvl = up.g[id] || 0;
      if (lvl >= u.costs.length) return;
      cost = u.costs[lvl];
      label = `${u.name} Lv ${lvl + 1}`;
    }
    if (profile.coins < cost) {
      WR.audio.sfx.nope();
      toast(`Need 🪙${cost - profile.coins} more coins`, 'bad');
      return;
    }
    profile.coins -= cost;
    if (kind === 'own') up.owned[id] = true;
    else if (kind === 'g') up.g[id] = (up.g[id] || 0) + 1;
    else up[kind][id] = (up[kind][id] || 0) + 1;
    saveProfile();
    WR.audio.sfx.buy();
    toast('Bought ' + label, 'good');
    renderShop();
    WR.Game.preview(profile);
  }

  // ---------------------------------------------------------------- leaderboard
  async function renderBoard() {
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === boardTab));
    const list = $('#board-list');
    const status = $('#board-status');
    list.innerHTML = '<li class="board-empty">Loading…</li>';
    let rows = [];
    let mine = () => false;

    if (boardTab === 'local') {
      rows = await WR.leaderboard.local(50);
      status.textContent = 'Every round you play on this device, saved in your browser (IndexedDB).';
      mine = (r) => r.id === profile.lastLocalId;
    } else {
      status.textContent = 'Connecting to the public leaderboard…';
      const res = await WR.leaderboard.fetchPublic();
      if (boardTab !== 'public') return; // user switched tabs meanwhile
      rows = res.scores;
      const ids = new Set(profile.publicIds || []);
      mine = (r) => ids.has(r.id);
      if (res.live) status.innerHTML = '<span class="dot live"></span> Live — top players from everyone running this server.';
      else if (res.error === 'unavailable') status.innerHTML = '<span class="dot off"></span> Public leaderboard is off here. Host the game with <code>npm start</code> to share scores.';
      else status.innerHTML = `<span class="dot off"></span> Offline — ${res.at ? `showing the copy from ${timeAgo(res.at)}` : 'no saved copy yet'}.`;
    }

    if (!rows.length) {
      list.innerHTML = `<li class="board-empty">No scores yet. Be the first! 🍜</li>`;
      return;
    }
    const medal = ['🥇', '🥈', '🥉'];
    list.innerHTML = rows
      .map((r, i) => `<li class="${mine(r) ? 'me' : ''} ${i < 3 ? 'top' : ''}">
        <span class="rank">${medal[i] || i + 1}</span>
        <span class="who">${esc(r.name)}<small>${timeAgo(r.date)}${r.combo ? ` · 🔥${r.combo}` : ''}</small></span>
        <span class="served">${r.served}</span>
        <span class="coins">${r.coins}</span>
        <span class="day">${r.day || '-'}</span>
      </li>`)
      .join('');
    const me = list.querySelector('.me');
    if (me) me.scrollIntoView({ block: 'nearest' });
  }

  // ---------------------------------------------------------------- misc ui
  function buildLights() {
    const wrap = $('#string-lights');
    const colors = ['#ffd36e', '#ff8fa3', '#7ee8fa', '#b8f28b', '#ffb36b', '#d7a6ff'];
    const n = 26;
    for (let i = 0; i < n; i++) {
      const b = document.createElement('i');
      const x = (i + 0.5) / n;
      const sag = Math.sin(x * Math.PI * 3) * 10 + 14;
      b.style.left = x * 100 + '%';
      b.style.top = sag + 'px';
      b.style.setProperty('--c', colors[i % colors.length]);
      b.style.animationDelay = (Math.random() * 2).toFixed(2) + 's';
      wrap.appendChild(b);
    }
  }

  function setSound(on) {
    profile.settings.sound = on;
    WR.audio.setEnabled(on);
    $('#btn-mute').textContent = on ? '🔊' : '🔇';
    saveProfile();
  }

  function pauseGame() {
    if (WR.Game.pause()) show('screen-pause', false);
  }

  function resumeGame() {
    hideScreens();
    WR.Game.resume();
  }

  function bind() {
    $('#btn-play').addEventListener('click', play);
    $('#btn-shop-play').addEventListener('click', play);
    $('#btn-board-play').addEventListener('click', play);
    $('#btn-res-again').addEventListener('click', play);
    $('#btn-shop').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-shop'); });
    $('#btn-res-shop').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-shop'); });
    $('#btn-board').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-board'); });
    $('#btn-res-board').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-board'); });
    $('#btn-help').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-help'); });
    $('#btn-res-home').addEventListener('click', () => show('screen-title'));
    $$('[data-back]').forEach((b) => b.addEventListener('click', back));

    $('#name-input').addEventListener('input', (e) => {
      const n = cleanName(e.target.value);
      profile.name = n;
      $('#sign-name').textContent = (n || 'Rush').toUpperCase();
      saveProfile();
    });
    $('#name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); });

    $('#shop-products').addEventListener('click', onShopClick);
    $('#shop-global').addEventListener('click', onShopClick);
    function onShopClick(e) {
      const b = e.target.closest('[data-buy]');
      if (b) buy(b.dataset.buy);
    }

    $$('.tab').forEach((t) => t.addEventListener('click', () => { boardTab = t.dataset.tab; WR.audio.sfx.click(); renderBoard(); }));

    $('#btn-mute').addEventListener('click', () => { WR.audio.unlock(); setSound(!profile.settings.sound); });
    $('#btn-pause').addEventListener('click', () => { if (WR.Game.paused) resumeGame(); else pauseGame(); });
    $('#btn-resume').addEventListener('click', resumeGame);
    $('#btn-quit').addEventListener('click', () => {
      WR.Game.abort();
      toast('Round abandoned — no coins, no score.');
      show('screen-title');
    });

    $('#btn-reset').addEventListener('click', () =>
      confirmBox('Reset everything?', 'Your coins, upgrades and this device\'s scores will be deleted. Public scores stay.', 'Reset', async () => {
        await WR.db.clear('profile');
        await WR.db.clear('scores');
        const keepName = profile.name;
        profile = defaultProfile();
        profile.name = keepName;
        await saveProfile();
        toast('Fresh start! Selamat berjualan 🍜');
        show('screen-title');
      })
    );
    $('#btn-confirm-no').addEventListener('click', back);
    $('#btn-confirm-yes').addEventListener('click', () => { const cb = confirmCb; confirmCb = null; if (cb) cb(); });

    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 'm') { setSound(!profile.settings.sound); return; }
      if (WR.Game.running) {
        if (k === 'escape' || k === 'p') {
          e.preventDefault();
          if (WR.Game.paused) resumeGame(); else pauseGame();
          return;
        }
        if (!e.repeat && WR.Game.key(k === ' ' ? ' ' : k)) e.preventDefault();
        return;
      }
      if (k === 'escape' && screenStack.length) back();
    });

    document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
    window.addEventListener('blur', pauseGame);
  }

  async function init() {
    buildLights();
    await loadProfile();
    const persistent = await WR.db.isPersistent();
    if (!persistent) toast('Storage is unavailable in this browser mode — progress won\'t be saved.', 'bad');
    WR.audio.setEnabled(profile.settings.sound);
    $('#btn-mute').textContent = profile.settings.sound ? '🔊' : '🔇';
    bind();
    show('screen-title', false);
    // Try to upload any rounds that were queued while offline.
    if (WR.leaderboard.publicAvailable()) WR.leaderboard.flushPending().catch(() => {});
  }

  init();
})();
