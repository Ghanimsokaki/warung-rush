// App shell: profile (IndexedDB), the hub and its areas, levels, results, input.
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
      version: 2,
      name: '',
      coins: 0,
      day: 1,
      xp: 0,
      level: 1,
      house: 0,
      character: { face: WR.CHAR_FACES[0], apron: WR.APRONS[0], hat: '' },
      customs: [], // your own dishes: { id, name, emoji, style }
      menuOff: {}, // products you took off today's menu
      furniture: {}, // furniture & tools owned: { id: count }
      decor: [], // placed in the warung: { uid, id, x, y }
      shelf: { kerupuk: 6, tehkotak: 6 },
      factory: {},
      dirt: [],
      upgrades: { owned: { esteh: true, gorengan: true, kerupuk: true, tehkotak: true }, speed: {}, price: {}, g: {} },
      stats: { rounds: 0, totalServed: 0, totalCoins: 0, bestServed: 0, bestCoins: 0, bestCombo: 0, wins: 0 },
      settings: { sound: true, calm: true },
      age: null, // age group id from WR.AGES: sets the difficulty. Never uploaded.
      missions: [],
      streak: {},
      tutorialDone: false,
      publicIds: [],
      lastLocalId: null,
      welcomed: false,
      account: null, // { name, token, uid, syncedAt } — never uploaded
      bestDay: null, // your best day, posted when you log in
      seenTips: {}, // Mbok Darmi's tips you've already seen
      album: [], // stickers collected: "page:id"
      trophies: {}, // trophy tiers claimed: { id: 0..4 }
      juragan: 0, // Juragan stars already paid out (after the last level)
    };
  }

  function merge(base, saved) {
    if (!saved || typeof saved !== 'object') return base;
    for (const k of Object.keys(base)) {
      if (!(k in saved)) continue;
      const b = base[k];
      const v = saved[k];
      if (b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v)) base[k] = merge(b, v);
      else base[k] = v;
    }
    for (const k of Object.keys(saved)) if (!(k in base)) base[k] = saved[k];
    return base;
  }

  async function loadProfile() {
    let saved = null;
    try { saved = await WR.db.get('profile', 'main'); } catch (e) { console.warn(e); }
    profile = normalizeProfile(saved);
  }

  function normalizeProfile(saved) {
    const profile = merge(defaultProfile(), saved);
    profile.id = 'main';
    // Players from version 1 get the starter shelf goods too.
    profile.upgrades.owned.kerupuk = true;
    profile.upgrades.owned.tehkotak = true;
    profile.level = WR.levelFromXp(profile.xp);
    // People who already played before the tutorial existed don't need it.
    if (saved && saved.tutorialDone === undefined && saved.stats && saved.stats.rounds > 0) profile.tutorialDone = true;
    // Older saves had one signature dish in `custom`.
    if (!Array.isArray(profile.customs) || (saved && !saved.customs)) profile.customs = WR.customList(saved || {}).map((c) => ({ id: c.id, name: c.name, emoji: c.emoji, style: c.style }));
    delete profile.custom;
    profile.customs = profile.customs.slice(0, WR.CUSTOM_MAX);
    profile.customs.forEach((c, i) => { c.id = WR.customId(i); profile.upgrades.owned[c.id] = true; });
    WR.Meta.ensureMissions(profile);
    return profile;
  }

  function setCalm(on) {
    profile.settings.calm = on;
    document.body.classList.toggle('calm', on);
    const b = $('#btn-calm');
    if (b) b.textContent = on ? '🌙 Calm effects: on' : '✨ Lively effects: on';
    saveProfile();
  }

  function saveProfile(noCloud) {
    if (!noCloud) scheduleCloud();
    return WR.db.put('profile', profile).catch((e) => console.warn('save failed', e));
  }

  // ---------------------------------------------------------------- account + cloud save
  let syncTimer = 0;
  const loggedIn = () => !!(profile.account && profile.account.token);
  function cloudProfile() {
    const p = JSON.parse(JSON.stringify(profile));
    delete p.account;
    delete p.age; // stays on this device
    return p;
  }
  function scheduleCloud(ms = 8000) {
    if (!loggedIn() || !WR.account.available()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(cloudSync, ms);
  }
  async function cloudSync() {
    clearTimeout(syncTimer);
    if (!loggedIn()) return false;
    if (WR.Game.running) { scheduleCloud(20000); return false; }
    try {
      const r = await WR.account.save(profile.account.token, cloudProfile());
      profile.account.syncedAt = r.at;
      saveProfile(true);
      if (!$('#screen-account').classList.contains('hidden')) renderAccount();
      return true;
    } catch (err) {
      if (err.status === 401) { setAccount(null); toast('Logged out — please log in again', 'bad'); }
      else if (err.status === 429) scheduleCloud(6000);
      else scheduleCloud(60000); // offline: try again later
      return false;
    }
  }
  function setAccount(acct) {
    profile.account = acct;
    meChecked = 0;
    saveProfile(true);
    renderAccountChip();
  }
  function renderAccountChip() {
    const b = $('#btn-account');
    if (b) b.textContent = loggedIn() ? `${isAdmin() ? '🛡️' : '👤'} ${profile.account.name}` : '🔐 Log in';
  }
  const isAdmin = () => !!(loggedIn() && profile.account.admin);
  /** Ask the server who we are, so the admin flag is current (also for older logins). */
  let meChecked = 0;
  async function refreshMe() {
    if (!loggedIn() || !WR.account.available() || Date.now() - meChecked < 30000) return;
    meChecked = Date.now();
    try {
      const token = profile.account.token;
      const r = await WR.account.me(token);
      if (r.gifts && r.gifts.length && !WR.Game.running && loggedIn() && profile.account.token === token) {
        applyGifts(r.gifts);
        WR.account.claimGifts(token, r.gifts.map((g) => g.id)).catch(() => {});
      }
      if (!loggedIn()) return;
      if (!!r.admin !== !!profile.account.admin) {
        profile.account.admin = !!r.admin;
        saveProfile(true);
        renderAccountChip();
        if (!$('#screen-account').classList.contains('hidden')) renderAccount();
      }
    } catch (_) { meChecked = 0; }
  }

  /** Put your best day on the public board (the server keeps the better one). */
  async function postBestDay() {
    if (!loggedIn() || profile.settings.testMode || !profile.bestDay || !(profile.bestDay.served > 0)) return null;
    const res = await WR.leaderboard.submitPublic(profile.bestDay, profile.account.token);
    if (res.ok && res.id) WR.onPublicIds([res.id]);
    return res;
  }

  let acctMode = 'login';
  function renderAccount() {
    const inside = loggedIn();
    $('#acct-out').hidden = inside;
    $('#acct-in').hidden = !inside;
    if (inside) {
      $('#acct-me-name').textContent = profile.account.name;
      $('#acct-me-face').textContent = profile.character.face;
      const at = profile.account.syncedAt;
      $('#acct-me-sync').textContent = at ? `☁️ Saved online ${timeAgo(at)}` : '☁️ Not saved online yet';
      $('#btn-admin').hidden = !isAdmin();
      refreshMe();
      return;
    }
    $$('.acct-tab').forEach((t) => t.classList.toggle('active', t.dataset.acct === acctMode));
    $('#acct-form').classList.toggle('signup', acctMode === 'signup');
    $('#acct-submit').textContent = acctMode === 'signup' ? '✨ Create account' : '🔓 Log in';
    $('#acct-pass').autocomplete = acctMode === 'signup' ? 'new-password' : 'current-password';
    if (acctMode === 'signup' && !$('#acct-name').value && profile.name) $('#acct-name').value = profile.name.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 16);
    $('#acct-error').textContent = WR.account.available() ? '' : 'Accounts need the game to be online (hosted with npm start or Vercel).';
  }

  let acctBusy = false;
  async function submitAccount(e) {
    e.preventDefault();
    if (acctBusy) return;
    const name = $('#acct-name').value.trim();
    const pw = $('#acct-pass').value;
    const err = (m) => { $('#acct-error').textContent = m; WR.audio.sfx.nope(); };
    if (name.length < 3) return err('Your name needs at least 3 characters.');
    if (pw.length < 6) return err('Your password needs at least 6 characters.');
    if (acctMode === 'signup' && pw !== $('#acct-pass2').value) return err('The two passwords are not the same.');
    acctBusy = true;
    $('#acct-submit').disabled = true;
    $('#acct-error').textContent = acctMode === 'signup' ? 'Creating your account…' : 'Logging in…';
    try {
      const r = acctMode === 'signup' ? await WR.account.signup(name, pw, cloudProfile()) : await WR.account.login(name, pw);
      const acct = { name: r.name, token: r.token, uid: r.uid, admin: !!r.admin, syncedAt: acctMode === 'signup' ? Date.now() : null };
      $('#acct-pass').value = '';
      $('#acct-pass2').value = '';
      const cloud = r.save && r.save.profile;
      if (acctMode === 'login' && cloud) {
        const fresh = !profile.stats.rounds;
        const useCloud = () => { applyCloud(cloud, { ...acct, syncedAt: r.save.at }); };
        if (fresh) useCloud();
        else {
          confirmBox(
            '☁️ Which warung do you want to keep?',
            `Online save: Level ${cloud.level || 1}, day ${cloud.day || 1}, 🪙${cloud.coins || 0}\nThis device: Level ${profile.level}, day ${profile.day}, 🪙${profile.coins}`,
            '☁️ Load online save',
            useCloud,
            '📱 Keep this device',
            () => { setAccount(acct); cloudSync(); toast(`Welcome back, ${acct.name}! This device's warung is saved online now.`, 'good'); show('screen-hub'); postBestDay(); }
          );
          return;
        }
      } else {
        setAccount(acct);
        if (acctMode === 'login') cloudSync();
        toast(acctMode === 'signup' ? `Account created! Welcome, ${acct.name} 🎉` : `Welcome back, ${acct.name}!`, 'good');
        show('screen-hub');
      }
      WR.audio.sfx.buy();
      postBestDay();
    } catch (ex) {
      err(ex.message === 'timeout' ? "Couldn't reach the server. Check your internet and try again." : ex.message);
    } finally {
      acctBusy = false;
      $('#acct-submit').disabled = false;
    }
  }

  function applyCloud(saved, acct) {
    const keepSettings = profile.settings;
    profile = normalizeProfile(saved);
    profile.settings = Object.assign({}, saved.settings || {}, { lang: keepSettings.lang || (saved.settings || {}).lang });
    profile.account = acct;
    meChecked = 0;
    profile.welcomed = true;
    WR.Coach.use(profile, () => saveProfile());
    saveProfile(true);
    setCalm(profile.settings.calm !== false);
    WR.audio.setEnabled(profile.settings.sound !== false);
    renderAccountChip();
    toast(`Online save loaded: Level ${profile.level}, day ${profile.day} ☁️`, 'good');
    show('screen-hub');
    postBestDay();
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
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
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

  const lvl = () => profile.level;
  const lockTag = (L) => `<span class="lock-tag">🔒 Level ${L}</span>`;
  const shelfCap = () => WR.SHELF_BASE_CAP + 4 * (profile.upgrades.g.shelf || 0);

  function xpProgress() {
    const L = profile.level;
    if (L >= WR.MAX_LEVEL) {
      const sp = WR.Collect.starProgress(profile.xp);
      return { frac: sp.have / sp.need, text: `🌟 ${sp.stars} · ${sp.have} / ${sp.need} XP` };
    }
    const a = WR.levelXp(L);
    const b = WR.levelXp(L + 1);
    return { frac: (profile.xp - a) / (b - a), text: `${profile.xp - a} / ${b - a} XP` };
  }

  function nextUnlock() {
    const L = profile.level + 1;
    if (L > WR.MAX_LEVEL) return null;
    const u = WR.LEVEL_UNLOCKS[L].find((x) => x.kind !== 'rep') || WR.LEVEL_UNLOCKS[L][0];
    return { L, u };
  }

  function paintChef(el, ch) {
    el.querySelector('.chef-face').textContent = ch.face;
    el.querySelector('.chef-hat').textContent = ch.hat || '';
    el.style.setProperty('--apron', ch.apron);
  }

  // ---------------------------------------------------------------- screens
  const renderers = {
    'screen-hub': renderHub,
    'screen-shop': renderShop,
    'screen-shelf': renderShelf,
    'screen-factory': renderFactory,
    'screen-furniture': renderFurniture,
    'screen-house': renderHouse,
    'screen-levels': renderLevels,
    'screen-character': renderCharacter,
    'screen-board': renderBoard,
    'screen-account': renderAccount,
    'screen-admin': renderAdmin,
    'screen-trophies': renderTrophies,
    'screen-album': renderAlbum,
    'screen-lobby': () => WR.Multi.renderLobby(),
    'screen-age': renderAge,
  };

  // ---------------------------------------------------------------- admin panel
  let adminData = null;
  let adminStats = null;
  let adminBusy = false;
  let adminTab = 'stats';
  let adminMsgTimer = 0;
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const short = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : fmt(n));
  function adminMsg(m, kind) {
    const el = $('#admin-msg');
    clearTimeout(adminMsgTimer);
    el.textContent = m || '';
    el.className = 'ad-msg' + (m ? ' show' : '') + (kind === true || kind === 'bad' ? ' bad' : kind === 'good' ? ' good' : '');
    if (m && kind === 'good') adminMsgTimer = setTimeout(() => el.classList.remove('show'), 4000);
  }
  async function adminCall(action, data) {
    if (adminBusy) return null;
    adminBusy = true;
    $('#screen-admin').classList.add('busy');
    try {
      const r = await WR.account.admin(profile.account.token, action, data);
      if (r.scores) { adminData = r; drawAdmin(); }
      if (r.stats) { adminStats = r.stats; drawStats(r.stats); }
      drawAdminHead();
      return r;
    } catch (err) {
      if (err.status === 403) { profile.account.admin = false; saveProfile(true); renderAccountChip(); }
      adminMsg(err.message === 'timeout' ? "Couldn't reach the server." : err.message, 'bad');
      WR.audio.sfx.nope();
      return null;
    } finally {
      adminBusy = false;
      $('#screen-admin').classList.remove('busy');
    }
  }
  /** Back from the confirm box to the panel without reloading it. */
  function backToAdmin() {
    if (screenStack[screenStack.length - 1] === 'screen-admin') screenStack.pop();
    $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== 'screen-admin'));
  }
  function setAdminTab(tab) {
    adminTab = tab;
    $$('[data-atab]').forEach((t) => { t.classList.toggle('active', t.dataset.atab === tab); t.setAttribute('aria-selected', t.dataset.atab === tab); });
    $$('[data-apane]').forEach((p) => p.classList.toggle('hidden', p.dataset.apane !== tab));
    $('.admin-scroll').scrollTop = 0;
    if (tab === 'me') drawSelf();
    if (tab === 'give') drawGive();
  }
  async function renderAdmin() {
    if (!isAdmin()) { show('screen-hub'); return; }
    drawAdminHead();
    setAdminTab(adminTab);
    if (!adminStats) $('#admin-stats').innerHTML = skeleton();
    adminMsg('');
    await adminCall('board');
    await adminCall('stats');
  }
  const skeleton = () => `<div class="as-hero">${'<div class="as-big sk"></div>'.repeat(3)}</div><div class="as-grid">${'<div class="as-card sk"></div>'.repeat(6)}</div>`;

  function drawAdminHead() {
    $('#ad-avatar').textContent = profile.character.face;
    $('#ad-me').textContent = profile.account ? profile.account.name : 'Admin';
    const st = adminStats;
    const d = adminData;
    const chip = (icon, n, label) => `<span class="ad-chip"><i>${icon}</i><b>${short(n)}</b><small>${label}</small></span>`;
    $('#ad-chips').innerHTML = st || d
      ? [st ? chip('👤', st.players, 'players') : '', st ? chip('🟢', st.active1, 'today') : '', d ? chip('🏆', d.scores.length, 'on board') : '', d && d.bans.length ? chip('🚫', d.bans.length, 'banned') : ''].join('')
      : '<span class="ad-chip sk"></span><span class="ad-chip sk"></span>';
    const names = new Set([...(d ? d.scores.map((s) => s.name) : []), ...(st ? (st.recent || []).map((p) => p.name) : [])]);
    $('#ad-names').innerHTML = [...names].map((n) => `<option value="${esc(n)}"></option>`).join('');
  }

  const MEDALS = ['🥇', '🥈', '🥉'];
  function drawAdmin() {
    const d = adminData || { scores: [], bans: [] };
    const q = ($('#admin-search').value || '').trim().toLowerCase();
    const rows = d.scores.map((s, i) => ({ s, i })).filter(({ s }) => !q || s.name.toLowerCase().includes(q));
    $('#admin-count').textContent = q ? `${rows.length} / ${d.scores.length}` : `${d.scores.length}`;
    const myUid = profile.account && profile.account.uid;
    const act = (kind, icon, label, s, cls) => `<button class="ad-act ${cls || ''}" data-admin="${kind}" data-uid="${esc(s.uid || '')}" data-name="${esc(s.name)}" title="${label}" aria-label="${label}"><span>${icon}</span><small>${label}</small></button>`;
    $('#admin-list').innerHTML = rows.length
      ? rows.map(({ s, i }) => `<li class="ad-row ${i < 3 ? 'top' + (i + 1) : ''} ${s.uid === myUid ? 'me' : ''}">`
        + `<span class="ad-place">${MEDALS[i] || '#' + (i + 1)}</span>`
        + `<span class="ad-face">${esc(s.face || '🧑🏽')}</span>`
        + `<span class="ad-who"><b data-noi18n>${esc(s.name)}</b><span class="ad-tags"><i>👥 ${fmt(s.served)}</i><i>🪙 ${short(s.coins)}</i><i>Lv ${s.level || 1}</i><i>📅 ${s.day || 1}</i></span></span>`
        + `<span class="ad-acts">${i ? act('top', '👑', '#1', s, 'gold') : ''}${act('gift', '🎁', 'Gift', s, 'teal')}${act('remove', '🗑️', 'Remove', s)}${s.uid === myUid ? '' : act('ban', '🚫', 'Ban', s, 'red')}</span></li>`).join('')
      : `<li class="ad-empty"><span>🏆</span>${q ? 'No player matches.' : 'The leaderboard is empty.'}</li>`;
    $('#ad-ban-count').textContent = d.bans.length ? `(${d.bans.length})` : '';
    $('#admin-bans').innerHTML = d.bans.length
      ? d.bans.slice().reverse().map((b) => `<li class="ad-row banned"><span class="ad-place">🚫</span><span class="ad-who"><b data-noi18n>${esc(b.name)}</b><span class="ad-tags"><i>${new Date(b.at).toLocaleDateString()}</i></span></span>`
        + `<span class="ad-acts">${act('unban', '✅', 'Unban', b, 'teal')}</span></li>`).join('')
      : '<li class="ad-empty small">Nobody is banned.</li>';
    if (adminTab === 'give') drawGive();
  }

  function drawStats(st) {
    const big = (cls, icon, n, label, sub) => `<div class="as-big ${cls}"><span>${icon}</span><b>${short(n)}</b><small>${label}</small>${sub ? `<em>${sub}</em>` : ''}</div>`;
    const card = (icon, n, label, cls) => `<div class="as-card ${cls || ''}"><span>${icon}</span><span><b>${typeof n === 'number' ? short(n) : n}</b><small>${label}</small></span></div>`;
    const maxLv = Math.max(1, ...st.levels);
    const maxSu = Math.max(1, ...st.signups);
    const total14 = st.signups.reduce((a, b) => a + b, 0);
    const today = new Date();
    const dayLabel = (i) => new Date(today.getTime() - (13 - i) * 864e5).getDate();
    const langs = Object.entries(st.langs || {}).map(([k, v]) => `${k === 'id' ? '🇮🇩' : '🇬🇧'} ${v}`).join('  ') || '-';
    $('#admin-stats').innerHTML = `
      <div class="as-hero">
        ${big('purple', '👤', st.players, 'Players', `+${fmt(st.new7)} this week`)}
        ${big('teal', '🟢', st.active1, 'Played today', `${fmt(st.active7)} this week`)}
        ${big('yellow', '🍜', st.days, 'Days played', `${short(st.served)} customers`)}
      </div>
      <div class="as-grid">
        ${card('👥', st.served, 'Customers served', 'c1')}
        ${card('🪙', st.coins, 'Coins earned', 'c2')}
        ${card('⭐', st.avgLevel, 'Average level', 'c3')}
        ${card('🏅', st.best, 'Best day (customers)', 'c4')}
        ${card('🏆', st.onBoard, 'On the leaderboard', 'c5')}
        ${card('🌐', langs, 'Language', 'c6')}
      </div>
      <div class="ad-box">
        <div class="as-title"><b>📈 New players, last 14 days</b><small>+${fmt(total14)}</small></div>
        <div class="as-bars">${st.signups.map((v, i) => `<div class="as-bar ${i === 13 ? 'today' : ''}"><em>${v || ''}</em><i style="height:${Math.max(4, Math.round((v / maxSu) * 100))}%"></i><small>${dayLabel(i)}</small></div>`).join('')}</div>
      </div>
      <div class="ad-box">
        <div class="as-title"><b>⭐ Players by level</b></div>
        <div class="as-levels">${st.levels.map((v, i) => `<div><span>Lv ${i * 5 + 1}–${i * 5 + 5}</span><i><b class="l${i}" style="width:${v ? Math.max(4, Math.round((v / maxLv) * 100)) : 0}%"></b></i><em>${v}</em></div>`).join('')}</div>
      </div>
      <div class="ad-box">
        <div class="as-title"><b>🕒 Recently played</b></div>
        <ol class="ad-rows">${(st.recent || []).map((p) => `<li class="ad-row"><span class="ad-face">${esc(p.face || '🧑🏽')}</span><span class="ad-who"><b data-noi18n>${esc(p.name)}</b><span class="ad-tags"><i>Lv ${p.level}</i><i>📅 ${fmt(p.days)}</i><i>🪙 ${short(p.coins)}</i><i class="${Date.now() - p.last < 3600e3 ? 'live' : ''}">${timeAgo(p.last)}</i></span></span><span class="ad-acts"><button class="ad-act teal" data-admin="gift" data-name="${esc(p.name)}" title="Gift" aria-label="Gift"><span>🎁</span><small>Gift</small></button></span></li>`).join('') || '<li class="ad-empty small">No players yet.</li>'}</ol>
      </div>
      <p class="ad-help center">Counts players who made an account. Guests who never log in are not counted.</p>`;
  }

  function drawGive() {
    const name = $('#gift-name').value.trim();
    const coins = Math.floor(Number($('#gift-coins').value) || 0);
    const xp = Math.floor(Number($('#gift-xp').value) || 0);
    const what = [coins > 0 ? `🪙 ${fmt(coins)}` : '', xp > 0 ? `⭐ ${fmt(xp)} XP` : ''].filter(Boolean).join(' + ');
    const pv = $('#gift-preview');
    pv.classList.toggle('ready', !!(name.length >= 3 && what));
    pv.innerHTML = name.length >= 3 && what ? `🎁 <b data-noi18n>${esc(name)}</b> → <b>${what}</b>` : 'Pick a player and an amount.';
    const top = adminData && adminData.scores[0];
    $('#score-top').innerHTML = top ? `Current #1: <b data-noi18n>${esc(top.face || '')} ${esc(top.name)}</b> · 👥 ${fmt(top.served)}` : 'The leaderboard is empty.';
  }

  function drawSelf() {
    const lvEl = $('#self-level');
    if (document.activeElement !== lvEl) lvEl.value = profile.level;
    $('#self-level-num').textContent = lvEl.value;
    $('#self-test').checked = !!profile.settings.testMode;
    $('#self-now').innerHTML = `<span class="ad-face">${esc(profile.character.face)}</span><span><b>Lv ${profile.level}</b><small>Level</small></span><span><b>🪙 ${fmt(profile.coins)}</b><small>Coins</small></span>${profile.settings.testMode ? '<span class="ad-test-on">🧪 Test mode</span>' : ''}`;
  }
  function selfAction(kind, n) {
    const before = profile.level;
    if (kind === 'coins') { profile.coins += n; adminMsg(`+${fmt(n)} 🪙`, 'good'); }
    if (kind === 'level') {
      const lv = Math.max(1, Math.min(30, Math.floor(Number($('#self-level').value) || 1)));
      profile.xp = WR.levelXp(lv);
      profile.level = WR.levelFromXp(profile.xp);
      adminMsg(`Level ${profile.level} ⭐`, 'good');
    }
    if (kind === 'unlock') {
      let c = 0;
      for (const it of [...WR.PRODUCTS, ...WR.SHELF]) if (it.level <= profile.level && !profile.upgrades.owned[it.id]) { profile.upgrades.owned[it.id] = true; c++; }
      adminMsg(c ? `Unlocked ${c} things for free 🔓` : 'Everything for your level is already unlocked', 'good');
    }
    if (kind === 'upgrades') {
      for (const u of WR.GLOBAL_UPGRADES) if (u.level <= profile.level) profile.upgrades.g[u.id] = u.costs.length;
      adminMsg('Shop upgrades maxed for your level ⬆️', 'good');
    }
    if (kind === 'shelf') {
      for (const it of WR.SHELF) if (profile.upgrades.owned[it.id]) profile.shelf[it.id] = shelfCap();
      adminMsg('Shelf filled 📦', 'good');
    }
    if (kind === 'clean') { profile.dirt = []; adminMsg('Sparkling clean ✨', 'good'); }
    if (kind === 'test') {
      profile.settings.testMode = $('#self-test').checked;
      adminMsg(profile.settings.testMode ? "🧪 Test mode on: your days won't go on the public leaderboard" : 'Test mode off', 'good');
    }
    WR.audio.sfx.buy();
    saveProfile();
    refreshCoins();
    drawSelf();
    if (profile.level > before) setTimeout(() => showLevelUp(before, profile.level), 300);
  }
  function adminClick(e) {
    const tab = e.target.closest('[data-atab]');
    if (tab) { WR.audio.sfx.click(); setAdminTab(tab.dataset.atab); return; }
    const self = e.target.closest('[data-self]');
    if (self) { selfAction(self.dataset.self, Number(self.dataset.n) || 0); return; }
    const quick = e.target.closest('[data-q]');
    if (quick) {
      WR.audio.sfx.click();
      const input = $('#' + quick.parentNode.dataset.quick);
      const add = Number(quick.dataset.q);
      input.value = add ? (Math.floor(Number(input.value) || 0) + add) : '';
      drawGive();
      return;
    }
    const b = e.target.closest('[data-admin]');
    if (!b) return;
    WR.audio.sfx.click();
    const { admin: act, uid, name } = b.dataset;
    const run = (action, data, m) => () => { backToAdmin(); adminMsg('Working…'); adminCall(action, data).then((r) => { if (r) { adminMsg(m, 'good'); WR.audio.sfx.buy(); } }); };
    if (act === 'remove') {
      confirmBox(`Remove ${name}?`, "Their best day comes off the public leaderboard. They can post a new day later.", 'Remove', run('remove', { uid }, `Removed ${name} from the leaderboard.`));
    } else if (act === 'ban') {
      confirmBox(`Ban ${name}?`, "Their day comes off the public leaderboard and they can't post again until you unban them. Their save is not touched.", '🚫 Ban', run('ban', { uid }, `${name} is banned.`));
    } else if (act === 'unban') {
      adminCall('unban', { uid }).then((r) => { if (r) { adminMsg(`${name} can post again.`, 'good'); WR.audio.sfx.buy(); } });
    } else if (act === 'top') {
      const top = (adminData && adminData.scores[0]) || { served: 0, coins: 0 };
      const entry = adminData && adminData.scores.find((s) => s.name === name);
      const served = Math.min(999, top.served + 1);
      confirmBox(`Put ${name} at #1?`, `Their day becomes ${served} customers, one more than #1.`, '👑 Make #1', run('setscore', { name, served, coins: Math.max(entry ? entry.coins : 0, top.coins) }, `${name} is now #1 👑`));
    } else if (act === 'gift') {
      setAdminTab('give');
      $('#gift-name').value = name;
      $('#score-name').value = name;
      drawGive();
      $('#gift-coins').focus();
    }
  }
  function adminBanByName(e) {
    e.preventDefault();
    const name = $('#admin-ban-name').value.trim();
    if (name.length < 3) { adminMsg('Type a player name.', 'bad'); WR.audio.sfx.nope(); return; }
    confirmBox(`Ban ${name}?`, "Their day comes off the public leaderboard and they can't post again until you unban them. Their save is not touched.", '🚫 Ban', () => {
      backToAdmin();
      adminMsg('Working…');
      adminCall('ban', { name }).then((r) => { if (r) { $('#admin-ban-name').value = ''; adminMsg(`${name} is banned.`, 'good'); WR.audio.sfx.buy(); } });
    });
  }
  async function adminGift(e) {
    e.preventDefault();
    const name = $('#gift-name').value.trim();
    const coins = Math.floor(Number($('#gift-coins').value) || 0);
    const xp = Math.floor(Number($('#gift-xp').value) || 0);
    if (name.length < 3) { adminMsg('Type a player name.', 'bad'); WR.audio.sfx.nope(); return; }
    if (coins <= 0 && xp <= 0) { adminMsg('Add some coins or XP.', 'bad'); WR.audio.sfx.nope(); return; }
    adminMsg('Working…');
    const r = await adminCall('gift', { name, coins, xp, note: $('#gift-note').value.trim() });
    if (!r) return;
    adminMsg(`Gift sent to ${r.to}! They get it next time they play. 🎁`, 'good');
    WR.audio.sfx.buy();
    $('#gift-coins').value = ''; $('#gift-xp').value = ''; $('#gift-note').value = '';
    drawGive();
    if (r.to.toLowerCase() === profile.account.name.toLowerCase()) { meChecked = 0; refreshMe(); }
  }
  async function adminScore(e, makeTop) {
    if (e) e.preventDefault();
    const name = $('#score-name').value.trim();
    if (name.length < 3) { adminMsg('Type a player name.', 'bad'); WR.audio.sfx.nope(); return; }
    let served = Math.floor(Number($('#score-served').value) || 0);
    const coins = Math.floor(Number($('#score-coins').value) || 0);
    if (makeTop) {
      const top = (adminData && adminData.scores.find((s) => s.name.toLowerCase() !== name.toLowerCase())) || { served: 0 };
      served = Math.min(999, Math.max(served, top.served + 1));
      $('#score-served').value = served;
    }
    if (served < 1) { adminMsg('Customers must be at least 1', 'bad'); WR.audio.sfx.nope(); return; }
    adminMsg('Working…');
    const r = await adminCall('setscore', { name, served, coins });
    if (!r) return;
    const i = r.scores.findIndex((s) => s.name.toLowerCase() === name.toLowerCase());
    adminMsg(i >= 0 ? `${r.scores[i].name} is now #${i + 1} on the leaderboard.` : 'Score saved.', 'good');
    WR.audio.sfx.buy();
  }

  // Gifts from an admin arrive with the account check (see refreshMe).
  function applyGifts(gifts) {
    const claimed = profile.giftsClaimed || [];
    const fresh = gifts.filter((g) => !claimed.includes(g.id));
    if (!fresh.length) return;
    const before = profile.level;
    let coins = 0, xp = 0;
    for (const g of fresh) { coins += g.coins || 0; xp += g.xp || 0; }
    profile.coins += coins;
    profile.xp += xp;
    profile.level = WR.levelFromXp(profile.xp);
    profile.giftsClaimed = [...claimed, ...fresh.map((g) => g.id)].slice(-60);
    saveProfile();
    refreshCoins();
    const note = fresh.map((g) => g.note).filter(Boolean)[0];
    const from = fresh[0].from || 'Admin';
    WR.audio.sfx.record();
    toast(`🎁 Gift from ${from}: ${[coins ? `+${fmt(coins)} 🪙` : '', xp ? `+${fmt(xp)} XP` : ''].filter(Boolean).join(' ')}${note ? ` · "${note}"` : ''}`, 'good');
    if (!$('#screen-hub').classList.contains('hidden')) renderHub();
    if (profile.level > before) setTimeout(() => showLevelUp(before, profile.level), 1200);
  }

  function show(id, push = true) {
    const current = $$('.screen').find((s) => !s.classList.contains('hidden'));
    if (push && current && current.id !== id) screenStack.push(current.id);
    $$('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== id));
    document.body.classList.add('menu-open');
    if (id === 'screen-hub') screenStack.length = 0;
    refreshCoins();
    if (renderers[id]) renderers[id]();
    if (SCREEN_TIPS[id]) setTimeout(() => screenTip(id), 260);
  }

  // ---------------------------------------------------------------- tips & tours
  const SCREEN_TIPS = {
    'screen-shop': { text: 'This is the <b>Computer</b> 🖥️. Buy <b>kitchen equipment</b> to cook new food, and upgrade food to cook it faster ⚡ or sell it for more ⭐. Your kitchen fits 8 stoves: switch food ✅ on or ⬜ off the menu here.' },
    'screen-shelf': { text: 'The <b>Shelf</b> 🗄️ holds ready-made goods: you buy them cheap and sell them for more, no cooking needed. Sign a supplier to sell something new, and buy 📦 crates when stock runs low. Leftovers stay for tomorrow.' },
    'screen-factory': { text: 'In the <b>Factory</b> 🏭 you invent <b>your own dishes</b>, up to 6! Give each one a name, a look and a style: quick snack, hearty meal or party batch. From level 13 you can also build lines that make shelf goods for free every night.' },
    'screen-furniture': { text: 'Welcome to the <b>Toko Perabot</b> 🛋️! <b>Decor</b> makes your warung cozy, so customers wait longer. <b>Tools</b> help in the kitchen. Things you buy appear in your warung right away; tap <b>🛠️ Arrange</b> to move them wherever you like.', target: () => $('#btn-arrange') },
    'screen-house': { text: 'Your <b>house</b> 🏠. Every bigger house gives you a bonus on <b>every sale</b>. Save up and move in!' },
    'screen-levels': { text: 'The <b>level road</b> ⭐ shows what every level unlocks. You earn 1 XP for each customer you serve, plus bonuses for the race podium and missions.' },
    'screen-board': { text: 'The <b>leaderboard</b> 🏆 shows each player\'s <b>best day</b>: the most customers served in one day. Log in or create an account to get your own spot. "This device" lists every day you played here.' },
    'screen-trophies': { text: '<b>Trophies</b> 🏅 are big goals. Each one has 4 medals: 🥉 🥈 🥇 💎. When you reach one, tap <b>Claim!</b> for coins and XP.' },
    'screen-album': { text: 'Your <b>sticker album</b> 📖! You get a sticker the first time you cook a food, sell a good, make a merged dish, serve a special customer or see an event. Every sticker gives coins, and a <b>full page</b> gives a big bonus.' },
    'screen-character': { text: 'Make your character! Pick a face, an apron colour and a hat (more hats unlock as you level up). Your <b>warung name</b> goes on your sign.' },
  };

  function screenTip(id) {
    if (!profile.tutorialDone || WR.Coach.open || $('#' + id).classList.contains('hidden')) return;
    WR.Coach.show('scr:' + id, [{ top: true, ...SCREEN_TIPS[id] }]);
  }

  /** After the first day: a walk around the hub. */
  function maybeHubTour() {
    if (!profile.tutorialDone || profile.stats.rounds < 1 || WR.Coach.seen('hubtour') || WR.Coach.open) return;
    if ($('#screen-hub').classList.contains('hidden')) return;
    const area = (go) => () => $(`.area[data-go="${go}"]`);
    WR.Coach.show('hubtour', [
      { text: 'Well done on your first day! 🎉 This is your warung while it\'s <b>closed</b>. Here you get ready for the next day. Let me show you around.' },
      { target: () => $('#hub-missions'), text: '📋 <b>Missions</b>: small goals. Finish them for coins and XP; new ones appear right away.' },
      { target: area('screen-shop'), text: '🖥️ The <b>Computer</b>: buy new kitchen equipment and upgrades. New food = more customers to serve!' },
      { target: area('screen-shelf'), text: '🗄️ The <b>Shelf</b>: ready-made goods to resell. Restock here when something is sold out.' },
      { target: area('screen-furniture'), text: '🛋️ <b>Furniture</b>: buy decor and kitchen tools, then place them anywhere in your warung.' },
      { target: area('screen-factory'), text: () => `🏭 The <b>Factory</b>: invent your own dishes${lvl() < WR.CUSTOM_LEVEL ? ` (opens at level ${WR.CUSTOM_LEVEL})` : ''}.` },
      { target: () => $('#area-clean'), text: '🧹 <b>Clean up</b>: sweep away trash from yesterday. A clean warung gets bigger tips.' },
      { target: area('screen-levels'), text: '⭐ <b>Levels</b>: see what you unlock next. Something new comes almost every level!' },
      { target: () => $('#btn-account'), text: '🔐 Make an <b>account</b> to get on the public leaderboard and keep your warung saved online.' },
      { target: () => $('#btn-open'), text: 'Ready? <b>Flip the sign</b> to open for the next day! If you forget something, tap ❓ <b>How to play</b>.', next: "Let's go! 🚀" },
    ]);
  }

  // How to use each kind of unlock (level-up screen and level road).
  const UNLOCK_HOW = {
    product: ['Buy it at the 🖥️ Computer', 'screen-shop'],
    shelf: ['Sign the supplier at the 🗄️ Shelf', 'screen-shelf'],
    upgrade: ['Buy it at the 🖥️ Computer', 'screen-shop'],
    event: ['Happens by itself during a day'],
    house: ['Move in at 🏠 House', 'screen-house'],
    factory: ['Open the 🏭 Factory', 'screen-factory'],
    hat: ['Wear it at 🧑‍🍳 Character', 'screen-character'],
    special: ['She visits by herself: stock up first!'],
    merge: ['Appears under the kitchen once you own both foods'],
    customer: ['Comes by itself; Mbok Darmi explains when they arrive'],
    furniture: ['Buy it at the 🛋️ Furniture store', 'screen-furniture'],
    rep: ['Automatic: every sale pays more'],
  };

  function hideScreens() {
    $$('.screen').forEach((s) => s.classList.add('hidden'));
    document.body.classList.remove('menu-open');
  }

  function back() {
    WR.audio.sfx.click();
    show(screenStack.pop() || 'screen-hub', false);
  }

  function refreshCoins() {
    $$('.coins-now').forEach((el) => (el.textContent = profile.coins));
    $('#hub-coins').textContent = profile.coins;
  }

  // ---------------------------------------------------------------- hub
  function renderHub() {
    refreshMe(); // admin flag + gifts (at most every 30 s)
    const ch = profile.character;
    $('#hub-avatar .av-face').textContent = ch.face;
    $('#hub-avatar .av-hat').textContent = ch.hat || '';
    $('#hub-avatar').style.setProperty('--apron', ch.apron);
    $('#hub-name').textContent = profile.name || 'New Juragan';
    $('#hub-level').textContent = profile.level;
    const xp = xpProgress();
    $('#hub-xp-fill').style.transform = `scaleX(${xp.frac})`;
    $('#hub-xp-text').textContent = xp.text;
    $('#hub-day').textContent = profile.day;
    $('#hud-day').textContent = profile.day;
    $('#sign-name').textContent = (profile.name || 'Rush').toUpperCase();
    $('#btn-open').classList.remove('flipped');

    const soldOut = WR.SHELF.filter((it) => profile.upgrades.owned[it.id] && !(profile.shelf[it.id] > 0)).length;
    $('#badge-shelf').textContent = soldOut ? `${soldOut} sold out` : '';
    const affordable = countAffordable();
    $('#badge-shop').textContent = affordable ? `${affordable} to buy` : '';
    $('#area-house').textContent = WR.HOUSES[profile.house].icon;
    $('#house-sub').textContent = WR.HOUSES[profile.house].name;
    const nextHouse = WR.HOUSES[profile.house + 1];
    $('#badge-house').textContent = nextHouse && lvl() >= nextHouse.level && profile.coins >= nextHouse.cost ? 'upgrade!' : '';
    const fac = lvl() >= WR.CUSTOM_LEVEL;
    const mine = profile.customs;
    const nextSlot = WR.CUSTOM_SLOTS[mine.length];
    $('#factory-sub').textContent = fac ? (mine.length ? `${mine.map((c) => c.emoji).join('')} ${mine.length}/${WR.CUSTOM_MAX} dishes` : 'Make your own dish') : `🔒 Level ${WR.CUSTOM_LEVEL}`;
    $('#badge-factory').textContent = fac && nextSlot && lvl() >= nextSlot.level && profile.coins >= nextSlot.cost ? 'new!' : '';
    const fb = WR.decorBonus(profile);
    $('#furniture-sub').textContent = (profile.decor || []).length ? `✨ Cozy ${fb.cozy} · ${(profile.decor || []).length} placed` : 'Decorate & tools';
    const cheap = WR.FURNITURE.some((f) => lvl() >= f.level && profile.coins >= f.cost && ((profile.furniture || {})[f.id] || 0) < f.max);
    $('#badge-furniture').textContent = !(profile.decor || []).length && cheap ? 'new!' : '';
    const nu = nextUnlock();
    const mess = (profile.dirt || []).length;
    const cleanPct = Math.max(0, 100 - 7 * mess);
    $('#clean-sub').textContent = mess ? `✨ ${cleanPct}% · ${mess} mess${mess > 1 ? 'es' : ''}` : 'Sparkling clean ✨';
    $('#badge-clean').textContent = cleanPct < 80 ? 'dirty!' : '';
    const ready = WR.Collect.readyCount(profile);
    $('#trophy-sub').textContent = `🏅 ${WR.Collect.tiersClaimed(profile)} / ${WR.TROPHIES.length * 4}`;
    $('#badge-trophy').textContent = ready ? `${ready} to claim!` : '';
    $('#album-sub').textContent = `${WR.Collect.albumCount(profile)} / ${WR.Collect.total()} stickers`;
    $('#levels-sub').textContent = nu ? `Lv ${nu.L}: ${nu.u.icon} ${nu.u.text.replace(/^[^:]+: /, '')}` : 'All unlocked!';
    $('#hub-streak').textContent = (profile.streak && profile.streak.count) || 0;
    $('#hub-stars').textContent = profile.stats.stars || 0;
    // Day 1: only cooking and serving. The shops open once the first day is done.
    const day1 = !profile.stats.rounds && (profile.xp || 0) < WR.levelXp(2);
    DAY1_LOCKED.forEach((go) => {
      const a = $(`.area[data-go="${go}"]`);
      a.classList.toggle('day1-lock', day1);
      if (day1) {
        a.querySelector('small').textContent = '🔒 After day 1';
        const badge = a.querySelector('.area-badge');
        if (badge) badge.textContent = '';
      } else if (go === 'screen-shop') a.querySelector('small').textContent = 'Equipment & upgrades';
    });
    $('#hub-tip').innerHTML = hubTip();
    $('#btn-open').classList.toggle('hint', !profile.tutorialDone);
    renderMissions($('#hub-missions'), null);
    const st = profile.stats;
    $('#hub-stats').innerHTML = `
      <span>🏆 Best day <b>${st.bestServed}</b></span>
      <span>👥 Total served <b>${st.totalServed}</b></span>
      <span>🥇 Races won <b>${st.wins || 0}</b></span>
      <span>🔥 Best combo <b>${st.bestCombo}</b></span>`;
    if (!WR.Game.running && !WR.Game.cleaning) WR.Game.preview(profile);
  }

  /** One suggestion for what to do next. */
  const DAY1_LOCKED = ['screen-shop', 'screen-factory', 'screen-furniture', 'screen-house', 'screen-trophies', 'screen-album'];

  function hubTip() {
    if (!profile.tutorialDone) return '👆 Flip the sign to start your first day. <b>Mbok Darmi</b> will show you around!';
    if (!profile.stats.rounds) return '👆 Flip the sign and serve as many customers as you can!';
    const soldOut = WR.SHELF.find((it) => profile.upgrades.owned[it.id] && !(profile.shelf[it.id] > 0));
    if (soldOut) return `🗄️ <b>${soldOut.name}</b> is sold out. Restock it at the <b>Shelf</b>!`;
    const canBuy = WR.PRODUCTS.find((p) => !profile.upgrades.owned[p.id] && lvl() >= p.level && profile.coins >= p.cost);
    if (canBuy) return `🖥️ You can buy the <b>${canBuy.equip}</b> (${canBuy.emoji}) at the <b>Computer</b>!`;
    if ((profile.dirt || []).length >= 3) return '🧹 Your warung is getting dirty. <b>Clean up</b> for happier customers!';
    const nu = nextUnlock();
    const xpLeft = nu ? WR.levelXp(nu.L) - profile.xp : 0;
    if (nu && xpLeft <= 15) return `⭐ Only <b>${xpLeft} XP</b> to level ${nu.L}: ${nu.u.icon} ${esc(nu.u.text)}`;
    const t = WR.starTargets(lvl());
    return `⭐ Today's goal: serve <b>${t[2]}</b> customers for ⭐⭐⭐ and a better lucky box!`;
  }

  function renderMissions(wrap, live) {
    WR.Meta.ensureMissions(profile);
    wrap.innerHTML = '<div class="missions-title">📋 Missions</div>' + profile.missions.map((m) => {
      const d = WR.Meta.describe(m);
      const v = Math.min(m.goal, WR.Meta.valueOf(m, live));
      return `<div class="mission ${v >= m.goal ? 'done' : ''}">
        <span class="m-icon">${d.icon}</span>
        <span class="m-body"><span class="m-text">${esc(d.text)}</span>
          <span class="m-bar"><i style="transform:scaleX(${m.goal ? v / m.goal : 0})"></i></span></span>
        <span class="m-prog">${d.type === 'sum' ? `${v}/${m.goal}` : d.type === 'day' && m.goal > 1 ? 'in 1 day' : ''}</span>
        <span class="m-reward">🪙${m.coins}<small>+${m.xp} XP</small></span>
      </div>`;
    }).join('');
  }

  // Live mission checks during a day.
  let liveDoneIds = new Set();
  function onLiveStats(live) {
    for (const m of WR.Meta.liveDone(profile, live)) {
      if (liveDoneIds.has(m.id)) continue;
      liveDoneIds.add(m.id);
      const d = WR.Meta.describe(m);
      const el = $('#mission-pop');
      el.innerHTML = `<b>📋 Mission complete!</b><span>${d.icon} ${esc(d.text)}</span><small>🪙${m.coins} · +${m.xp} XP after the day</small>`;
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
      WR.audio.sfx.record();
    }
  }

  // ---------------------------------------------------------------- daily gift
  let pendingGift = null;
  function maybeDailyGift() {
    if (!profile.tutorialDone || WR.Game.running) return false;
    pendingGift = WR.Meta.dailyGift(profile);
    if (!pendingGift) return false;
    const g = pendingGift;
    $('#daily-sub').textContent = g.count > 1 ? `🔥 ${g.count} days in a row! Come back tomorrow for an even bigger gift.` : 'Come back every day: the gift grows for 7 days!';
    $('#daily-row').innerHTML = WR.Meta.STREAK_MULT.map((_, i) => `<div class="dr ${i < g.idx ? 'got' : i === g.idx ? 'today' : ''}"><small>Day ${i + 1}</small><span>${i === 6 ? '🧰' : i < g.idx ? '✔' : '🎁'}</span></div>`).join('');
    $('#daily-gift').innerHTML = `<span>🪙</span><b>${g.coins}</b>${g.xp ? `<span>⭐</span><b>${g.xp} XP</b>` : ''}`;
    show('screen-daily');
    return true;
  }

  function claimDaily() {
    if (!pendingGift) return;
    const before = profile.level;
    WR.Meta.claimGift(profile, pendingGift);
    profile.level = WR.levelFromXp(profile.xp);
    pendingGift = null;
    saveProfile();
    WR.audio.sfx.pay();
    toast('Gift claimed! 🎁', 'good');
    show('screen-hub');
    setTimeout(maybeHubTour, 500);
    if (profile.level > before) setTimeout(() => showLevelUp(before, profile.level), 400);
  }

  // ---------------------------------------------------------------- lucky box
  let luckyBoxes = null;
  function renderLucky(stars) {
    const wrap = $('#res-lucky');
    luckyBoxes = stars > 0 ? WR.Meta.rollBox(profile, stars) : null;
    wrap.classList.toggle('hidden', !luckyBoxes);
    wrap.classList.remove('opened');
    if (!luckyBoxes) return;
    $('.lucky-title').textContent = stars >= 3 ? '🎁 Kotak Hoki: ⭐⭐⭐ boxes have better prizes. Pick one!' : '🎁 Kotak Hoki: pick a lucky box!';
    $('#lucky-boxes').innerHTML = luckyBoxes.map((_, i) => `<button class="lbox" data-box="${i}"><span class="lb-front">🎁</span><span class="lb-back"></span></button>`).join('');
  }

  function openBox(i) {
    if (!luckyBoxes) return;
    const boxes = luckyBoxes;
    luckyBoxes = null;
    const before = profile.level;
    WR.Meta.applyReward(profile, boxes[i], shelfCap());
    profile.level = WR.levelFromXp(profile.xp);
    saveProfile();
    $('#res-lucky').classList.add('opened');
    $$('.lbox').forEach((b, j) => {
      const rw = boxes[j];
      b.querySelector('.lb-back').innerHTML = `<span>${rw.icon}</span><small>${esc(rw.label)}</small>`;
      b.classList.add(j === i ? 'picked' : 'missed', 'open');
      if (rw.jackpot) b.classList.add('jackpot');
    });
    $('.lucky-title').textContent = boxes[i].jackpot ? '💎 JACKPOT!!' : `You got: ${boxes[i].label}!`;
    WR.audio.sfx[boxes[i].jackpot ? 'record' : 'pay']();
    refreshCoins();
    if (profile.level > before) setTimeout(() => showLevelUp(before, profile.level), 900);
  }

  // ---------------------------------------------------------------- clean-up mode
  function startClean() {
    if (WR.Game.running) return;
    WR.audio.unlock();
    WR.audio.sfx.click();
    hideScreens();
    WR.Game.clean(profile, {
      onClean: (pct) => { if (pct >= 100) setTimeout(finishClean, 700); },
    });
    if (!(profile.dirt || []).length) toast('Already sparkling clean ✨ Tap Done.', 'good');
  }

  function finishClean() {
    if (!WR.Game.cleaning) return;
    const left = WR.Game.finishClean();
    const before = (profile.dirt || []).length;
    profile.dirt = left || [];
    saveProfile();
    if (before > profile.dirt.length) toast(profile.dirt.length ? `Cleaned ${before - profile.dirt.length} 🧹` : 'Sparkling clean! Customers will be happier ✨', 'good');
    show('screen-hub');
  }

  function countAffordable() {
    let n = 0;
    const up = profile.upgrades;
    for (const p of WR.PRODUCTS) if (!up.owned[p.id] && lvl() >= p.level && profile.coins >= p.cost) n++;
    for (const u of WR.GLOBAL_UPGRADES) {
      const l = up.g[u.id] || 0;
      if (l < u.costs.length && lvl() >= u.level && profile.coins >= u.costs[l]) n++;
    }
    return n;
  }

  // ---------------------------------------------------------------- confirm
  let confirmCb = null;
  let confirmNo = null;
  function confirmBox(title, text, yesLabel, cb, noLabel, noCb, typed) {
    // typed: a word the player must type before "yes" works (e.g. RESET).
    const input = $('#confirm-input');
    input.hidden = !typed;
    input.value = '';
    input.placeholder = typed ? `Type ${typed}` : '';
    confirmTyped = typed || null;
    $('#btn-confirm-yes').disabled = !!typed;
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    $('#btn-confirm-yes').textContent = yesLabel;
    $('#btn-confirm-no').textContent = noLabel || 'Cancel';
    $('#btn-confirm-yes').classList.toggle('btn-red', !noCb);
    $('#btn-confirm-yes').classList.toggle('btn-primary', !!noCb);
    confirmCb = cb;
    confirmNo = noCb || null;
    if ($('#screen-confirm').classList.contains('hidden')) show('screen-confirm');
    if (typed) setTimeout(() => input.focus(), 50);
  }
  let confirmTyped = null;

  // ---------------------------------------------------------------- trophies & album
  const fmtN = (n) => (n >= 1e6 ? n / 1e6 + 'M' : n >= 1e4 ? n / 1e3 + 'K' : String(n));

  function renderTrophies() {
    const list = WR.Collect.trophies(profile);
    list.sort((a, b) => (b.ready - a.ready) || (a.done - b.done));
    const got = WR.Collect.tiersClaimed(profile);
    const all = WR.TROPHIES.length * 4;
    $('#trophy-summary').innerHTML = `<span>🏅 <b>${got}</b> / ${all} medals</span><span class="xpbar"><i style="transform:scaleX(${got / all})"></i></span>`;
    $('#trophy-list').innerHTML = list.map((t) => {
      const tier = WR.TROPHY_TIERS[t.tier];
      const frac = t.done ? 1 : Math.min(1, t.val / t.goal);
      const medals = WR.TROPHY_TIERS.map((x, i) => `<span class="tm${i < t.claimed ? ' on' : i < t.reached ? ' ready' : ''}" title="${x.name}">${x.icon}</span>`).join('');
      const right = t.done
        ? '<span class="tr-done">✔ All medals!</span>'
        : t.ready
          ? `<button class="btn btn-primary tr-claim" data-claim="${t.id}">${tier.icon} Claim!</button>`
          : `<span class="tr-reward">${tier.icon}<small>🪙${fmtN(tier.coins)}</small></span>`;
      return `<li class="trophy${t.ready ? ' ready' : ''}${t.done ? ' done' : ''}">
        <span class="tr-ico">${t.icon}</span>
        <div class="tr-body">
          <div class="tr-top"><b class="tr-name">${t.name}</b><span class="tr-medals">${medals}</span></div>
          <span class="tr-goal">${t.done ? 'You got every medal!' : t.text(fmtN(t.goal))}</span>
          <span class="tr-line"><span class="xpbar tr-bar"><i style="transform:scaleX(${frac})"></i></span><small class="tr-val">${fmtN(Math.min(t.val, t.goal))} / ${fmtN(t.goal)}</small></span>
        </div>
        ${right}
      </li>`;
    }).join('');
  }

  function claimTrophy(id) {
    const prevLevel = profile.level;
    const rw = WR.Collect.claim(profile, id);
    if (!rw) return;
    profile.level = WR.levelFromXp(profile.xp);
    WR.Collect.payStars(profile);
    saveProfile();
    cloudSync();
    WR.audio.sfx.trophy();
    const pop = $('#claim-pop');
    pop.innerHTML = `<div class="cp-medal">${rw.icon}</div><div class="cp-ico">${rw.trophy.icon}</div><b>${rw.trophy.name}</b><span class="cp-tier">${rw.name}</span><span class="cp-rw">+${rw.coins} 🪙 · +${rw.xp} XP</span><small>Tap to close</small>`;
    pop.classList.remove('show');
    void pop.offsetWidth;
    pop.classList.add('show');
    clearTimeout(claimTimer);
    claimTimer = setTimeout(() => pop.classList.remove('show'), 2600);
    refreshCoins();
    renderTrophies();
    if (profile.level > prevLevel) setTimeout(() => { pop.classList.remove('show'); showLevelUp(prevLevel, profile.level); }, 1800);
  }
  let claimTimer = null;

  function renderAlbum() {
    const pages = WR.Collect.pages(profile);
    const n = WR.Collect.albumCount(profile);
    const tot = WR.Collect.total();
    const L = lvl();
    $('#album-summary').innerHTML = `<span>📖 <b>${n}</b> / ${tot} stickers</span><span class="xpbar"><i style="transform:scaleX(${n / tot})"></i></span>`;
    $('#album-pages').innerHTML = pages.map((pg) => `
      <section class="al-page${pg.done ? ' done' : ''}">
        <h3><span>${pg.icon} ${pg.name}</span><small>${pg.count} / ${pg.items.length}</small><span class="al-reward">${pg.done ? '✔ Complete!' : `Full page: 🪙${WR.Collect.pageCoins(L)}`}</span></h3>
        <div class="al-grid">${pg.items.map((it, i) => it.got
          ? `<div class="stk got" style="--r:${((i * 37) % 9) - 4}deg"><span class="stk-e">${it.icon}</span><small>${esc(it.name)}</small></div>`
          : `<div class="stk"><span class="stk-e sil">${it.icon}</span><small>${L < it.level ? `🔒 Lv ${it.level}` : pg.how}</small></div>`).join('')}</div>
      </section>`).join('') + `<p class="al-foot">Every sticker: 🪙${WR.Collect.stickerCoins(L)} · All ${tot}: 🪙${WR.Collect.ALBUM_DONE.coins} + ${WR.Collect.ALBUM_DONE.xp} XP</p>`;
  }

  // ---------------------------------------------------------------- healthy play
  // After a while (20 minutes for the youngest chefs, up to 60 for adults), the results
  // screen suggests a short break, and again every time that much more has passed.
  let playStart = 0;
  let breaksShown = 0;
  function breakDue() {
    const ms = WR.ageInfo(profile.age).breakMin * 60 * 1000;
    if (!playStart || Date.now() - playStart < ms * (breaksShown + 1)) return false;
    breaksShown = Math.floor((Date.now() - playStart) / ms);
    return true;
  }

  // ---------------------------------------------------------------- age
  // Asked once, after the language. Younger chefs get more patient customers,
  // fewer of them at a time and smaller orders. Change it any time from the hub.
  function renderAge() {
    const box = $('#age-choices');
    if (!box) return;
    box.innerHTML = WR.AGES.map((a) => `
      <button class="age-choice${profile.age === a.id ? ' on' : ''}" data-age="${a.id}">
        <span class="age-i">${a.icon}</span>
        <span class="age-t"><b>${a.label}</b><small>${a.name}</small></span>
        <span class="age-d">${a.desc}</span>
      </button>`).join('');
    $('#age-skip').classList.toggle('hidden', !!profile.age);
  }
  function renderAgeChip() {
    const b = $('#btn-age');
    if (!b) return;
    const a = WR.ageInfo(profile.age);
    b.textContent = `${a.icon} Age: ${a.label}`;
  }
  function chooseAge(id) {
    WR.audio.sfx.click();
    const first = !profile.age;
    profile.age = WR.ageInfo(id).id;
    saveProfile(true);
    renderAgeChip();
    const a = WR.ageInfo(profile.age);
    if (!profile.welcomed) { welcome(); return; }
    show('screen-hub');
    toast(first ? `${a.icon} ${a.name}! Mbok Darmi set the game for you.` : `${a.icon} Game set for ${a.name}`);
    if (first && !WR.Multi.fromUrl() && !maybeDailyGift()) setTimeout(maybeHubTour, 600);
  }

  // ---------------------------------------------------------------- play
  let starting = false;
  async function play() {
    if (starting || WR.Game.running) return;
    if (WR.Multi.inRoom) WR.Multi.leave(); // Normal mode: just your own warung
    if (!playStart) playStart = Date.now();
    if (WR.Game.cleaning) finishClean();
    if (WR.Decor.arranging) WR.Decor.finish();
    starting = true;
    WR.audio.unlock();
    if (!profile.name) {
      profile.name = funName();
      toast(`You're "${profile.name}" for now — rename yourself in Character.`);
    }
    saveProfile();
    if (!$('#screen-hub').classList.contains('hidden')) {
      $('#btn-open').classList.add('flipped');
      WR.audio.sfx.buy();
      await new Promise((r) => setTimeout(r, 650));
    }
    let top = null;
    try {
      const cached = await WR.db.get('cache', 'public');
      top = cached && cached.value && cached.value[0];
    } catch (_) {}
    $('#sign-name').textContent = profile.name.toUpperCase();
    $('#hud-day').textContent = profile.day;
    hideScreens();
    starting = false;
    liveDoneIds = new Set();
    WR.Game.start(profile, {
      onEnd: onRoundEnd,
      onStat: onLiveStats,
      onTutorialDone: () => { profile.tutorialDone = true; saveProfile(); },
    }, { best: profile.stats.bestServed, top }, { tutorial: !profile.tutorialDone });
  }

  async function onRoundEnd(r) {
    const readyBefore = WR.Collect.readyCount(profile);
    const dayPlayed = profile.day;
    const prevBest = profile.stats.bestServed;
    const prevLevel = profile.level;

    const podiumPct = r.served > 0 ? [0.25, 0.15, 0.05][r.place - 1] || 0 : 0;
    const raceBonus = Math.round(r.coins * podiumPct);
    const borongXp = r.borong ? r.borong.served * WR.BORONG.xp : 0;
    const xpGain = r.served + (r.served > 0 ? [5, 3, 1][r.place - 1] || 0 : 0) + borongXp;

    profile.coins = Math.max(0, profile.coins + r.coins + raceBonus - r.spent);
    profile.day += 1;
    profile.xp += xpGain;
    profile.level = WR.levelFromXp(profile.xp);
    Object.assign(profile.shelf, r.shelf);
    profile.dirt = r.dirt || [];

    // Factory lines produce overnight.
    const made = [];
    for (const it of WR.SHELF) {
      const l = profile.factory[it.id] || 0;
      if (!l || !profile.upgrades.owned[it.id]) continue;
      const before = profile.shelf[it.id] || 0;
      profile.shelf[it.id] = Math.min(shelfCap(), before + WR.factoryOutput(l));
      if (profile.shelf[it.id] > before) made.push(`${it.emoji}+${profile.shelf[it.id] - before}`);
    }

    // Stars, missions
    const stars = r.stars || 0;
    const dayStats = { ...(r.stats || {}), win: r.place === 1 && r.served > 0 ? 1 : 0, flawless: r.served >= 10 && r.lost === 0 ? 1 : 0, stars3: stars === 3 ? 1 : 0 };
    const doneMissions = WR.Meta.finishDay(profile, dayStats);
    profile.level = WR.levelFromXp(profile.xp);

    const st = profile.stats;
    st.stars = (st.stars || 0) + stars;
    st.rounds++;
    st.totalServed += r.served;
    st.totalCoins += r.coins;
    st.bestServed = Math.max(st.bestServed, r.served);
    st.bestCoins = Math.max(st.bestCoins, r.coins);
    st.bestCombo = Math.max(st.bestCombo, r.combo);
    if (r.place === 1 && r.served > 0) st.wins = (st.wins || 0) + 1;
    WR.Collect.addLife(profile, { ...(r.stats || {}), vip: r.vip || 0 });
    const stk = WR.Collect.addStickers(profile, r.stickers);
    profile.level = WR.levelFromXp(profile.xp);
    const chests = WR.Collect.payStars(profile);
    const readyNow = WR.Collect.readyCount(profile);

    const entry = {
      name: profile.name,
      served: r.served,
      coins: r.coins + raceBonus,
      combo: r.combo,
      lost: r.lost,
      day: dayPlayed,
      level: profile.level,
      house: profile.house,
      face: profile.character.face,
      date: Date.now(),
    };
    const pub = { served: entry.served, coins: entry.coins, combo: entry.combo, day: entry.day, level: entry.level, house: entry.house, face: entry.face };
    const bd = profile.bestDay;
    if (r.served > 0 && !profile.settings.testMode && (!bd || pub.served > bd.served || (pub.served === bd.served && pub.coins > bd.coins))) profile.bestDay = pub;
    let local = null;
    try {
      local = await WR.leaderboard.addLocal(entry);
      profile.lastLocalId = local.id;
    } catch (e) { console.warn(e); }
    await saveProfile();
    cloudSync();

    // ---- results screen
    const record = r.served > prevBest && r.served > 0;
    $('#res-title').textContent = `Day ${dayPlayed} done!`;
    lastScore = { served: r.served, coins: r.coins + raceBonus, day: dayPlayed };
    $$('#res-stars i').forEach((el, i) => {
      el.classList.remove('on');
      if (i < stars) setTimeout(() => { el.classList.add('on'); WR.audio.sfx.ready(); }, 450 + i * 380);
    });
    const tg = WR.starTargets(prevLevel);
    const near = [];
    if (stars < 3) near.push(`Only <b>${tg[stars] - r.served}</b> more customer${tg[stars] - r.served > 1 ? 's' : ''} for ${'⭐'.repeat(stars + 1)}!`);
    if (r.served < prevBest && prevBest - r.served <= 6) near.push(`So close! <b>${prevBest - r.served}</b> short of your best (${prevBest}).`);
    $('#res-near').innerHTML = near.join(' ');
    $('#res-missions').innerHTML = doneMissions.map((m) => `<div class="mission done"><span class="m-icon">${m.icon}</span><span class="m-body"><span class="m-text">✔ ${esc(m.text)}</span></span><span class="m-reward">🪙${m.coins}<small>+${m.xp} XP</small></span></div>`).join('');
    renderLucky(stars);
    $('#res-record').classList.toggle('hidden', !record);
    $('#res-coins').textContent = r.coins + raceBonus;
    $('#res-spent').textContent = r.spent;
    $('#res-combo').textContent = r.combo;
    $('#res-lost').textContent = r.lost;
    $('#hud-day').textContent = profile.day;
    countUp($('#res-served'), r.served);

    const medals = ['🥇', '🥈', '🥉'];
    $('#res-podium').innerHTML =
      `<div class="podium-title">🏁 Race: <b>${ordinal(r.place)}</b> of ${r.racers}</div>` +
      r.raceLine.slice(0, 4).map((x, i) => `<div class="podium-row ${x.you ? 'you' : ''}"><span>${medals[i] || i + 1}</span><span>${x.icon}</span><span class="pn">${esc(x.name)}</span><b>${x.count}</b></div>`).join('');

    $('#res-level').textContent = profile.level;
    const xp = xpProgress();
    $('#res-xp-fill').style.transform = `scaleX(${xp.frac})`;
    const mXp = doneMissions.reduce((s, m) => s + m.xp, 0);
    $('#res-xp').textContent = `+${xpGain + mXp} XP`;

    const notes = [];
    if (breakDue()) notes.push(`<b class="break-note">💧 You have played for a while. Time for a little break: stretch, drink some water and rest your eyes. Your warung will wait for you!</b>`);
    if (stk.stickers.length) notes.push(`📖 New sticker${stk.stickers.length > 1 ? 's' : ''}: ${stk.stickers.map((x) => x.icon).join(' ')} <b>+${stk.base}</b> coins`);
    stk.pages.forEach((pg) => notes.push(`📖 Page complete: ${pg.icon} ${esc(pg.name)}! <b>+${WR.Collect.pageCoins(profile.level)}</b> coins, +10 XP`));
    if (stk.album) notes.push(`🎉 You collected <b>every sticker</b>! <b>+${WR.Collect.ALBUM_DONE.coins}</b> coins, +${WR.Collect.ALBUM_DONE.xp} XP`);
    chests.forEach((c) => notes.push(`🌟 Juragan star #${c.n}! Chest: <b>+${c.coins}</b> coins`));
    if (readyNow > readyBefore) notes.push(`🏅 ${readyNow} trophy reward${readyNow > 1 ? 's' : ''} ready! <button class="link-btn inline" data-go-trophies>Claim them</button>`);
    const nu = nextUnlock();
    if (nu) notes.push(`⭐ <b>${Math.max(0, WR.levelXp(nu.L) - profile.xp)} XP</b> to level ${nu.L}: ${nu.u.icon} ${esc(nu.u.text)}`);
    else if (profile.level >= WR.MAX_LEVEL) {
      const sp = WR.Collect.starProgress(profile.xp);
      notes.push(`🌟 <b>${sp.need - sp.have} XP</b> to the next Juragan star (a chest of coins)`);
    }
    if (raceBonus) notes.push(`🏆 Podium bonus <b>+${raceBonus}</b> coins`);
    if (r.events && r.events.length) notes.push(`🎲 Events: ${r.events.map((id) => WR.EVENTS.find((e) => e.id === id).icon).join(' ')}`);
    if (r.borong && r.borong.came) {
      notes.push(r.borong.served
        ? `🛍️ Tante Borong bought it all: <b>+${r.borong.coins}</b> coins, +${borongXp} XP`
        : `🛍️ Tante Borong left without her shopping 💅`);
    }
    if (made.length) notes.push(`🏭 Made overnight: ${made.join(' ')}`);
    const rs = r.stats || {};
    if (rs.special) notes.push(`🎭 <b>${rs.special}</b> special customer${rs.special > 1 ? 's' : ''} served`);
    if (rs.merged) notes.push(`🍽️ <b>${rs.merged}</b> merged dish${rs.merged > 1 ? 'es' : ''} made`);
    if (r.clean < 100) notes.push(`🧹 Your warung is ${r.clean}% clean — tidy up in <b>Clean up</b> or close for a deep clean`);
    const soldOut = WR.SHELF.filter((it) => profile.upgrades.owned[it.id] && !(profile.shelf[it.id] > 0));
    if (soldOut.length) notes.push(`🗄️ Sold out: ${soldOut.map((it) => it.emoji).join(' ')} — restock at the Shelf`);
    $('#res-notes').innerHTML = notes.map((n) => `<span>${n}</span>`).join('');

    show('screen-results', false);
    screenStack.length = 0;
    if (record) setTimeout(() => WR.audio.sfx.record(), 500);
    if (profile.level > prevLevel) setTimeout(() => showLevelUp(prevLevel, profile.level), 900);

    // ---- leaderboards
    const rankEl = $('#res-rank');
    const localTxt = local ? `📱 #${local.rank} of ${local.total} on this device` : '';
    if (r.served === 0) {
      rankEl.innerHTML = `Serve at least one customer to get on the leaderboard.`;
      return;
    }
    if (profile.settings.testMode) {
      rankEl.innerHTML = `${localTxt}<br><small>🧪 Test mode: this day is not posted on the public leaderboard.</small>`;
      return;
    }
    if (!WR.leaderboard.publicAvailable()) {
      rankEl.innerHTML = `${localTxt}<br><small>Public leaderboard is offline here.</small>`;
      return;
    }
    if (!loggedIn()) {
      rankEl.innerHTML = `${localTxt}<br><small>🌏 <button class="link-btn inline" data-go-account>Log in or create an account</button> to put your best day on the public leaderboard.</small>`;
      return;
    }
    rankEl.innerHTML = `${localTxt}<br><small>🌏 Submitting to the public leaderboard…</small>`;
    const res = await WR.leaderboard.submitPublic(pub, profile.account.token);
    if (res.ok) {
      if (res.id != null) WR.onPublicIds([res.id]);
      const where = res.rank ? `🌏 <b>#${res.rank}</b> on the public leaderboard` : '🌏 Not in the public top yet — keep upgrading';
      rankEl.innerHTML = res.best
        ? `${where}${res.rank ? '!' : ''}<br><small>New best day for ${esc(profile.account.name)} · ${localTxt}</small>`
        : `${where}<br><small>Your best day (${res.entry ? res.entry.served : '?'} served) stays on the board · ${localTxt}</small>`;
    } else if (res.status === 401) {
      setAccount(null);
      rankEl.innerHTML = `${localTxt}<br><small>🌏 Your login ran out. <button class="link-btn inline" data-go-account>Log in again</button></small>`;
    } else if (res.queued) {
      rankEl.innerHTML = `${localTxt}<br><small>🌏 Couldn't reach the server — your score will upload next time.</small>`;
    } else {
      rankEl.innerHTML = `${localTxt}<br><small>🌏 Not submitted: ${esc(res.error)}</small>`;
    }
  }

  function ordinal(n) {
    if (WR.i18n && WR.i18n.lang === 'id') return 'ke-' + n;
    return n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
  }

  let lastScore = null;

  /** Copy "I served X customers and earned Y coins" plus the game's link. */
  function copyScore() {
    if (!lastScore) return;
    const line = WR.i18n ? WR.i18n.t(`I served ${lastScore.served} customers and earned ${lastScore.coins} coins on day ${lastScore.day} of Warung Rush! 🍜`)
      : `I served ${lastScore.served} customers and earned ${lastScore.coins} coins on day ${lastScore.day} of Warung Rush! 🍜`;
    const text = `${line} ${window.location.href}`;
    const done = () => { WR.audio.sfx.click(); toast('Score copied! 📋', 'good'); };
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) done(); else toast("Couldn't copy here — try a different browser", 'bad');
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  function showLevelUp(from, to) {
    const items = [];
    for (let L = from + 1; L <= to; L++) WR.LEVEL_UNLOCKS[L].forEach((u) => items.push({ L, ...u }));
    $('#lu-level').textContent = to;
    $('#lu-list').innerHTML = items.map((u) => {
      const [how, go] = UNLOCK_HOW[u.kind] || [''];
      return `<li><span>${u.icon}</span><div class="lu-text">${esc(u.text)}${how ? `<small class="lu-how">${how}</small>` : ''}</div>${go ? `<button class="lu-go" data-lu-go="${go}">Go ➜</button>` : `<small>Lv ${u.L}</small>`}</li>`;
    }).join('');
    WR.audio.sfx.record();
    show('screen-levelup');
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

  // ---------------------------------------------------------------- computer (shop)
  function pips(l, max) {
    return `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < l ? 'on' : ''}"></i>`).join('')}</span>`;
  }

  function buyBtn(key, cost, label, needLevel) {
    if (needLevel && lvl() < needLevel) return lockTag(needLevel);
    const can = profile.coins >= cost;
    return `<button class="buy ${can ? '' : 'cant'}" data-buy="${key}">${label ? `<span>${label}</span>` : ''}<b>🪙 ${cost}</b></button>`;
  }

  function productCard(p) {
    const up = profile.upgrades;
    const P = WR.PRODUCT_UPGRADES;
    const sl = up.speed[p.id] || 0;
    const pl = up.price[p.id] || 0;
    const t = (l) => (p.time * Math.pow(P.speed.factor, l)).toFixed(1);
    const pr = (l) => Math.round(p.price * (1 + P.price.bonus * l) * 10) / 10;
    const off = (profile.menuOff || {})[p.id];
    return `<div class="shop-item ${p.custom ? 'custom' : ''} ${off ? 'off-menu' : ''}">
      <div class="si-emoji">${p.emoji}</div>
      <div class="si-body">
        <div class="si-title">${esc(p.name)} <small>${p.custom ? '✨ your dish' : p.equip}${p.batch > 1 ? ` · makes ${p.batch}` : ''}</small></div>
        <button class="menu-toggle ${off ? '' : 'on'}" data-menu="${p.id}" title="Choose what you cook today (${WR.MAX_STATIONS} stoves)">${off ? '⬜ Not on the menu' : '✅ On the menu'}</button>
        <div class="up-row">
          <div class="up-info"><span class="up-label">${P.speed.icon} Speed ${t(sl)}s${sl < P.speed.max ? ` → ${t(sl + 1)}s` : ''}</span>${pips(sl, P.speed.max)}</div>
          ${sl < P.speed.max ? buyBtn('speed:' + p.id, WR.productUpgradeCost(p, 'speed', sl)) : '<span class="maxed">MAX</span>'}
        </div>
        <div class="up-row">
          <div class="up-info"><span class="up-label">${P.price.icon} Recipe 🪙${pr(pl)}${pl < P.price.max ? ` → ${pr(pl + 1)}` : ''}</span>${pips(pl, P.price.max)}</div>
          ${pl < P.price.max ? buyBtn('price:' + p.id, WR.productUpgradeCost(p, 'price', pl)) : '<span class="maxed">MAX</span>'}
        </div>
      </div></div>`;
  }

  function renderShop() {
    const up = profile.upgrades;
    const onMenu = WR.allProducts(profile).filter((p) => up.owned[p.id] && !(profile.menuOff || {})[p.id]).length;
    $('#shop-menu-count').textContent = `🍳 ${onMenu}/${WR.MAX_STATIONS} stoves on the menu`;
    $('#shop-products').innerHTML = WR.allProducts(profile).map((p) => {
      if (up.owned[p.id]) return productCard(p);
      const locked = lvl() < p.level;
      return `<div class="shop-item locked">
        <div class="si-emoji">${p.emoji}<span class="lock">${locked ? '🔒' : '🛒'}</span></div>
        <div class="si-body">
          <div class="si-title">${p.name} <small>sells for 🪙${p.price}${p.batch > 1 ? ` · makes ${p.batch}` : ''}</small></div>
          <div class="si-desc">Buy a <b>${p.equip}</b> to cook and sell ${p.name}.</div>
          ${buyBtn('own:' + p.id, p.cost, 'Buy ' + p.equip, p.level)}
        </div></div>`;
    }).join('');

    $('#shop-global').innerHTML = WR.GLOBAL_UPGRADES.map((u) => {
      const l = up.g[u.id] || 0;
      const max = u.costs.length;
      const locked = lvl() < u.level;
      return `<div class="shop-item ${locked ? 'locked' : ''}">
        <div class="si-emoji">${u.icon}</div>
        <div class="si-body">
          <div class="si-title">${u.name} ${pips(l, max)}</div>
          <div class="si-desc">${u.desc(l)}${l < max ? `<br><span class="next">Next: ${u.desc(l + 1)}</span>` : ''}</div>
          ${l < max ? buyBtn('g:' + u.id, u.costs[l], l ? 'Upgrade' : 'Buy', u.level) : '<span class="maxed">MAX LEVEL</span>'}
        </div></div>`;
    }).join('');
  }

  // ---------------------------------------------------------------- shelf
  function renderShelf() {
    const cap = shelfCap();
    $('#shelf-list').innerHTML = WR.SHELF.map((it) => {
      if (!profile.upgrades.owned[it.id]) {
        const locked = lvl() < it.level;
        return `<div class="shop-item locked">
          <div class="si-emoji">${it.emoji}<span class="lock">${locked ? '🔒' : '🤝'}</span></div>
          <div class="si-body">
            <div class="si-title">${it.name} <small>buy 🪙${it.wholesale} · sell 🪙${it.price}</small></div>
            <div class="si-desc">Sign a deal with a supplier to sell ${it.name}. The first crate is free.</div>
            ${buyBtn('sup:' + it.id, it.cost, 'Sign supplier', it.level)}
          </div></div>`;
      }
      const stock = profile.shelf[it.id] || 0;
      const room = cap - stock;
      return `<div class="shop-item ${stock ? '' : 'soldout'}">
        <div class="si-emoji">${it.emoji}</div>
        <div class="si-body">
          <div class="si-title">${it.name} <small>buy 🪙${it.wholesale} · sell 🪙${it.price}</small></div>
          <div class="stockbar"><i style="transform:scaleX(${stock / cap})"></i><span>${stock ? `${stock} / ${cap} in stock` : 'SOLD OUT'}</span></div>
          ${room <= 0 ? '<span class="maxed">SHELF FULL</span>' : buyBtn('crate:' + it.id, WR.crateCost(it), `📦 Crate +${Math.min(WR.CRATE_SIZE, room)}`)}
        </div></div>`;
    }).join('');
  }

  // ---------------------------------------------------------------- factory
  let editing = 0; // which of your dishes the designer shows
  function renderFactory() {
    const box = $('#factory-custom');
    const mine = profile.customs;
    if (lvl() < WR.CUSTOM_LEVEL) {
      box.innerHTML = `<div class="shop-item locked wide"><div class="si-emoji">🏭<span class="lock">🔒</span></div><div class="si-body"><div class="si-title">Signature Kitchen</div><div class="si-desc">Reach level ${WR.CUSTOM_LEVEL} to design your own dish.</div>${lockTag(WR.CUSTOM_LEVEL)}</div></div>`;
    } else {
      editing = Math.min(editing, Math.max(0, mine.length - 1));
      const slots = WR.CUSTOM_SLOTS.map((sl, i) => {
        const c = mine[i];
        if (c) return `<button class="dish-slot ${i === editing ? 'on' : ''}" data-edit="${i}"><span class="ds-e">${c.emoji}</span><b>${esc(c.name || 'Signature Dish')}</b><small>${WR.CUSTOM_STYLES[c.style].label}</small></button>`;
        if (i === mine.length) {
          return lvl() >= sl.level
            ? `<div class="dish-slot new"><span class="ds-e">➕</span><b>Dish #${i + 1}</b>${buyBtn('custom:' + i, sl.cost, 'Build kitchen')}</div>`
            : `<div class="dish-slot locked"><span class="ds-e">🔒</span><b>Dish #${i + 1}</b>${lockTag(sl.level)}</div>`;
        }
        return `<div class="dish-slot locked"><span class="ds-e">🔒</span><b>Dish #${i + 1}</b><small>Level ${sl.level}</small></div>`;
      }).join('');
      let designer = '';
      const c = mine[editing];
      if (c) {
        const styles = Object.entries(WR.CUSTOM_STYLES)
          .map(([k, v]) => `<button class="style-btn ${c.style === k ? 'on' : ''}" data-style="${k}"><b>${v.label}</b><small>${v.desc}<br>${v.time}s · 🪙${v.price}${v.batch > 1 ? ` · x${v.batch}` : ''}</small></button>`)
          .join('');
        const used = new Set(mine.filter((x) => x !== c).map((x) => x.emoji));
        designer = `<div class="designer">
          <div class="designer-preview"><span class="dp-emoji">${c.emoji}</span><b>${esc(c.name || 'Signature Dish')}</b><small>dish #${editing + 1} · ${(profile.menuOff || {})[c.id] ? 'not on the menu' : 'on the menu'}</small></div>
          <div class="designer-form">
            <label class="name-field"><span>Dish name</span><input id="custom-name" maxlength="16" value="${esc(c.name)}" placeholder="e.g. Es Doger Budi" /></label>
            <div class="pick-label">Look</div>
            <div class="pick-grid small">${WR.CUSTOM_EMOJIS.map((e) => `<button class="pick ${c.emoji === e ? 'on' : ''} ${used.has(e) ? 'used' : ''}" data-cemoji="${e}">${e}</button>`).join('')}</div>
            <div class="pick-label">Style</div>
            <div class="styles">${styles}</div>
          </div></div>`;
      }
      box.innerHTML = `<p class="card-note">Invent up to <b>${WR.CUSTOM_MAX} dishes</b> only your warung sells. Each one gets its own stove. Pick a name, a look and a style, and upgrade it at the 🖥️ Computer like any other food. Your kitchen fits ${WR.MAX_STATIONS} stoves: choose what's on the menu at the Computer.</p>
        <div class="dish-slots">${slots}</div>${designer}`;
    }

    const lines = $('#factory-lines');
    if (lvl() < WR.FACTORY_LEVEL) {
      lines.innerHTML = `<div class="shop-item locked wide"><div class="si-emoji">⚙️<span class="lock">🔒</span></div><div class="si-body"><div class="si-title">Production lines</div><div class="si-desc">Reach level ${WR.FACTORY_LEVEL} to build lines that make shelf goods for free every night.</div>${lockTag(WR.FACTORY_LEVEL)}</div></div>`;
      return;
    }
    lines.innerHTML = WR.SHELF.filter((it) => profile.upgrades.owned[it.id]).map((it) => {
      const l = profile.factory[it.id] || 0;
      return `<div class="shop-item">
        <div class="si-emoji">${it.emoji}</div>
        <div class="si-body">
          <div class="si-title">${it.name} line ${pips(l, WR.FACTORY_MAX)}</div>
          <div class="si-desc">${l ? `Makes <b>${WR.factoryOutput(l)}</b> every night` : 'Not built yet'}${l < WR.FACTORY_MAX ? ` <span class="next">→ ${WR.factoryOutput(l + 1)}</span>` : ''}</div>
          ${l < WR.FACTORY_MAX ? buyBtn('line:' + it.id, WR.factoryCost(it, l), l ? 'Upgrade' : 'Build line') : '<span class="maxed">MAX</span>'}
        </div></div>`;
    }).join('');
  }

  // ---------------------------------------------------------------- furniture store
  function renderFurniture() {
    const b = WR.decorBonus(profile);
    const tools = WR.FURNITURE.filter((f) => f.kind === 'tool' && (profile.decor || []).some((d) => d.id === f.id));
    $('#furn-summary').innerHTML = `<span>✨ Cozy <b>${b.cozy}</b>: customers wait <b>${Math.round(b.patience * 100)}%</b> longer</span><span>🧰 Working tools: ${tools.length ? tools.map((f) => f.emoji).join(' ') : 'none yet'}</span>`;
    const card = (f) => {
      const owned = (profile.furniture || {})[f.id] || 0;
      const store = WR.Decor.inStorage(profile, f.id);
      const what = f.kind === 'tool' ? f.desc : `✨ +${f.cozy} cozy`;
      const locked = lvl() < f.level;
      const right = owned >= f.max ? `<span class="maxed">${f.max > 1 ? `OWNED ${owned}/${f.max}` : 'OWNED'}</span>` : buyBtn('furn:' + f.id, f.cost, owned ? `Buy another (${owned}/${f.max})` : 'Buy', f.level);
      return `<div class="shop-item ${locked ? 'locked' : ''}">
        <div class="si-emoji">${f.emoji}${locked ? '<span class="lock">🔒</span>' : ''}</div>
        <div class="si-body">
          <div class="si-title">${f.name}${owned ? ` <small>${store > 0 ? `📦 ${store} not placed` : '✔ placed'}</small>` : ''}</div>
          <div class="si-desc">${what}</div>
          ${right}
        </div></div>`;
    };
    $('#furn-tools').innerHTML = WR.FURNITURE.filter((f) => f.kind === 'tool').map(card).join('');
    $('#furn-decor').innerHTML = WR.FURNITURE.filter((f) => f.kind === 'decor').map(card).join('');
  }

  function startArrange() {
    if (WR.Game.running || WR.Game.cleaning) return;
    WR.audio.unlock();
    WR.audio.sfx.click();
    hideScreens();
    WR.Game.preview(profile);
    WR.Decor.arrange(profile, {
      onChange: () => saveProfile(),
      onDone: () => { saveProfile(); show('screen-furniture'); WR.Game.preview(profile); },
    });
  }

  // ---------------------------------------------------------------- house
  function renderHouse() {
    const h = WR.HOUSES[profile.house];
    $('#house-big').textContent = h.icon;
    $('#house-name').textContent = h.name;
    $('#house-bonus').textContent = profile.house ? `+${Math.round(profile.house * WR.HOUSE_BONUS * 100)}% coins from every sale` : 'Upgrade your house for a bonus on every sale';
    $('#house-list').innerHTML = WR.HOUSES.map((x, i) => {
      let right;
      if (i <= profile.house) right = i === profile.house ? '<span class="maxed">YOU LIVE HERE</span>' : '<span class="owned">✔ lived here</span>';
      else if (i > profile.house + 1) right = lvl() < x.level ? lockTag(x.level) : `<span class="lock-tag">after ${WR.HOUSES[i - 1].icon}</span>`;
      else right = buyBtn('house:' + i, x.cost, 'Move in', x.level);
      return `<div class="house-row ${i === profile.house ? 'current' : ''} ${i > profile.house ? 'future' : ''}">
        <span class="hr-icon">${x.icon}</span>
        <span class="hr-text"><b>${x.name}</b><small>+${Math.round(i * WR.HOUSE_BONUS * 100)}% coins · Level ${x.level}</small></span>
        ${right}
      </div>`;
    }).join('');
  }

  // ---------------------------------------------------------------- levels
  function renderLevels() {
    $('#levels-level').textContent = profile.level;
    $('#levels-xp').textContent = profile.xp;
    const road = $('#level-road');
    road.innerHTML = Array.from({ length: WR.MAX_LEVEL }, (_, i) => {
      const L = i + 1;
      const state = L < profile.level ? 'done' : L === profile.level ? 'current' : 'future';
      return `<li class="${state}">
        <span class="lr-num">${L}</span>
        <span class="lr-items">${WR.LEVEL_UNLOCKS[L].map((u) => `<span class="lr-item" title="${esc((UNLOCK_HOW[u.kind] || [''])[0])}">${u.icon} ${esc(u.text)}</span>`).join('')}</span>
        <span class="lr-xp">${state === 'future' ? WR.levelXp(L) + ' XP' : '✔'}</span>
      </li>`;
    }).join('');
    const cur = road.querySelector('.current');
    if (cur) setTimeout(() => cur.scrollIntoView({ block: 'center' }), 30);
  }

  // ---------------------------------------------------------------- character
  function renderCharacter() {
    const ch = profile.character;
    const input = $('#name-input');
    if (document.activeElement !== input) input.value = profile.name;
    paintChef($('#char-preview'), ch);
    $('#pick-face').innerHTML = WR.CHAR_FACES.map((f) => `<button class="pick ${ch.face === f ? 'on' : ''}" data-face="${f}">${f}</button>`).join('');
    $('#pick-apron').innerHTML = WR.APRONS.map((c) => `<button class="pick swatch ${ch.apron === c ? 'on' : ''}" data-apron="${c}" style="--c:${c}" aria-label="Apron color"></button>`).join('');
    $('#pick-hat').innerHTML = WR.HATS.map((h) => {
      const locked = lvl() < h.level;
      return `<button class="pick ${ch.hat === h.icon ? 'on' : ''} ${locked ? 'locked' : ''}" data-hat="${h.icon}" data-level="${h.level}" title="${h.name}${locked ? ' (level ' + h.level + ')' : ''}">${h.icon || '🚫'}${locked ? `<small>Lv${h.level}</small>` : ''}</button>`;
    }).join('');
  }

  // ---------------------------------------------------------------- buying
  function buy(key) {
    const [kind, id] = key.split(':');
    const up = profile.upgrades;
    let cost = 0;
    let label = '';
    let apply = null;
    let needLevel = 1;

    if (kind === 'own') {
      const p = WR.PRODUCTS.find((x) => x.id === id);
      if (!p || up.owned[id]) return;
      cost = p.cost; needLevel = p.level;
      label = `${p.equip}! You can now cook ${p.emoji} ${p.name}`;
      apply = () => { up.owned[id] = true; menuRoom(id); };
    } else if (kind === 'speed' || kind === 'price') {
      const p = WR.allProducts(profile).find((x) => x.id === id);
      const l = up[kind][id] || 0;
      if (!p || l >= WR.PRODUCT_UPGRADES[kind].max) return;
      cost = WR.productUpgradeCost(p, kind, l);
      label = `${p.name}: ${WR.PRODUCT_UPGRADES[kind].label} Lv ${l + 1}`;
      apply = () => (up[kind][id] = l + 1);
    } else if (kind === 'g') {
      const u = WR.GLOBAL_UPGRADES.find((x) => x.id === id);
      const l = up.g[id] || 0;
      if (!u || l >= u.costs.length) return;
      cost = u.costs[l]; needLevel = u.level;
      label = `${u.name} Lv ${l + 1}`;
      apply = () => (up.g[id] = l + 1);
    } else if (kind === 'sup') {
      const it = WR.SHELF.find((x) => x.id === id);
      if (!it || up.owned[id]) return;
      cost = it.cost; needLevel = it.level;
      label = `Supplier deal: ${it.emoji} ${it.name} (+${WR.CRATE_SIZE} free)`;
      apply = () => { up.owned[id] = true; profile.shelf[id] = WR.CRATE_SIZE; };
    } else if (kind === 'crate') {
      const it = WR.SHELF.find((x) => x.id === id);
      const room = shelfCap() - (profile.shelf[id] || 0);
      if (!it || room <= 0) return;
      cost = WR.crateCost(it);
      label = `📦 ${Math.min(WR.CRATE_SIZE, room)} × ${it.emoji} ${it.name} on the shelf`;
      apply = () => (profile.shelf[id] = Math.min(shelfCap(), (profile.shelf[id] || 0) + WR.CRATE_SIZE));
    } else if (kind === 'line') {
      const it = WR.SHELF.find((x) => x.id === id);
      const l = profile.factory[id] || 0;
      if (!it || l >= WR.FACTORY_MAX) return;
      cost = WR.factoryCost(it, l); needLevel = WR.FACTORY_LEVEL;
      label = `${it.name} production line Lv ${l + 1}`;
      apply = () => (profile.factory[id] = l + 1);
    } else if (kind === 'custom') {
      const i = Number(id) || 0;
      const sl = WR.CUSTOM_SLOTS[i];
      if (!sl || i !== profile.customs.length) return;
      cost = sl.cost; needLevel = sl.level;
      label = `Kitchen #${i + 1} built! Now design your dish`;
      apply = () => {
        const first = (profile.name || 'Juragan').split(' ')[0];
        const names = ['Special', 'Spesial', 'Istimewa', 'Mantap', 'Juara', 'Sultan'];
        const unused = WR.CUSTOM_EMOJIS.find((e) => !profile.customs.some((c) => c.emoji === e));
        const c = { id: WR.customId(i), name: `${first} ${names[i]}`.slice(0, 16), emoji: unused, style: ['snack', 'meal', 'party'][i % 3] };
        profile.customs.push(c);
        up.owned[c.id] = true;
        editing = i;
        menuRoom(c.id);
      };
    } else if (kind === 'furn') {
      const f = WR.FURNITURE.find((x) => x.id === id);
      const owned = (profile.furniture || {})[id] || 0;
      if (!f || owned >= f.max) return;
      cost = f.cost; needLevel = f.level;
      label = `${f.emoji} ${f.name} is in your warung! Move it with 🛠️ Arrange`;
      apply = () => {
        profile.furniture = profile.furniture || {};
        profile.furniture[id] = owned + 1;
        WR.Decor.autoPlace(profile, id);
      };
    } else if (kind === 'house') {
      const i = Number(id);
      if (i !== profile.house + 1 || !WR.HOUSES[i]) return;
      cost = WR.HOUSES[i].cost; needLevel = WR.HOUSES[i].level;
      label = `Welcome home: ${WR.HOUSES[i].icon} ${WR.HOUSES[i].name}`;
      apply = () => (profile.house = i);
    } else return;

    if (lvl() < needLevel) { WR.audio.sfx.nope(); toast(`Reach level ${needLevel} first`, 'bad'); return; }
    if (profile.coins < cost) { WR.audio.sfx.nope(); toast(`Need 🪙${cost - profile.coins} more coins`, 'bad'); return; }
    profile.coins -= cost;
    apply();
    saveProfile();
    WR.audio.sfx.buy();
    toast('✔ ' + label, 'good');
    refreshCoins();
    const cur = $$('.screen').find((s) => !s.classList.contains('hidden'));
    if (cur && renderers[cur.id]) renderers[cur.id]();
    WR.Game.preview(profile);
  }

  /** A new product goes on the menu if a stove is free; otherwise it waits off the menu. */
  function menuRoom(id) {
    profile.menuOff = profile.menuOff || {};
    const on = WR.allProducts(profile).filter((p) => profile.upgrades.owned[p.id] && !profile.menuOff[p.id] && p.id !== id).length;
    if (on >= WR.MAX_STATIONS) {
      profile.menuOff[id] = true;
      setTimeout(() => toast(`Your kitchen is full (${WR.MAX_STATIONS} stoves). Swap it onto the menu at the 🖥️ Computer.`), 2700);
    } else delete profile.menuOff[id];
  }

  function toggleMenu(id) {
    profile.menuOff = profile.menuOff || {};
    const owned = WR.allProducts(profile).filter((p) => profile.upgrades.owned[p.id]);
    const on = owned.filter((p) => !profile.menuOff[p.id]);
    if (profile.menuOff[id]) {
      if (on.length >= WR.MAX_STATIONS) { WR.audio.sfx.nope(); toast(`Only ${WR.MAX_STATIONS} stoves fit. Take something else off the menu first.`, 'bad'); return; }
      delete profile.menuOff[id];
    } else {
      if (on.length <= 1) { WR.audio.sfx.nope(); toast('You need at least one food on the menu!', 'bad'); return; }
      profile.menuOff[id] = true;
    }
    WR.audio.sfx.click();
    saveProfile();
    renderShop();
    WR.Game.preview(profile);
  }

  // ---------------------------------------------------------------- leaderboard
  async function renderBoard() {
    $$('#screen-board .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === boardTab));
    const ba = $('#board-account');
    ba.classList.toggle('hidden', boardTab !== 'public' || !WR.leaderboard.publicAvailable());
    ba.innerHTML = loggedIn()
      ? `👤 You play as <b>${esc(profile.account.name)}</b>. Only your best day is shown.`
      : `🔐 <button class="link-btn inline" data-go-account>Log in or create an account</button> to get your own spot on the board.`;
    const list = $('#board-list');
    const status = $('#board-status');
    list.innerHTML = '<li class="board-empty">Loading…</li>';
    let rows = [];
    let mine = () => false;

    if (boardTab === 'local') {
      rows = await WR.leaderboard.local(50);
      status.textContent = 'Every day you played on this device, saved in your browser (IndexedDB).';
      mine = (r) => r.id === profile.lastLocalId;
    } else {
      status.textContent = 'Connecting to the public leaderboard…';
      const res = await WR.leaderboard.fetchPublic();
      if (boardTab !== 'public') return;
      rows = res.scores;
      const uid = loggedIn() && profile.account.uid;
      mine = (r) => !!uid && r.uid === uid;
      if (res.live) status.innerHTML = '<span class="dot live"></span> Live: each player\'s best single day.';
      else if (res.error === 'unavailable') status.innerHTML = '<span class="dot off"></span> The public leaderboard needs the game to be hosted (npm start or Vercel).';
      else status.innerHTML = `<span class="dot off"></span> Offline — ${res.at ? `showing the copy from ${timeAgo(res.at)}` : 'no saved copy yet'}.`;
    }

    if (!rows.length) {
      list.innerHTML = `<li class="board-empty">No scores yet. Be the first! 🍜</li>`;
      return;
    }
    const medal = ['🥇', '🥈', '🥉'];
    list.innerHTML = rows
      .map((r, i) => {
        const house = WR.HOUSES[r.house] && r.house ? ` <span title="${WR.HOUSES[r.house].name}">${WR.HOUSES[r.house].icon}</span>` : '';
        return `<li class="${mine(r) ? 'me' : ''} ${i < 3 ? 'top' : ''}">
        <span class="rank">${medal[i] || i + 1}</span>
        <span class="who"><span class="who-face">${esc(r.face || '🧑🏽')}</span><span class="who-text">${esc(r.name)}${house}<small>${timeAgo(r.date)}${r.combo ? ` · 🔥${r.combo}` : ''} · day ${r.day || 1}</small></span></span>
        <span class="served">${r.served}</span>
        <span class="coins">${r.coins}</span>
        <span class="day">${r.level || '-'}</span>
      </li>`;
      })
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
      b.style.left = x * 100 + '%';
      b.style.top = Math.sin(x * Math.PI * 3) * 10 + 14 + 'px';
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
    $('#btn-open').addEventListener('click', play);
    $('#btn-res-again').addEventListener('click', play);
    $('#btn-res-board').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-board'); });
    $('#btn-res-home').addEventListener('click', () => { show('screen-hub'); if (!maybeDailyGift()) setTimeout(maybeHubTour, 300); });
    $('#hub-me').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-character'); });
    $$('[data-go]').forEach((b) => b.addEventListener('click', () => {
      if (b.classList.contains('day1-lock')) { WR.audio.sfx.nope(); toast('Finish your first day to open this! 🔒', 'bad'); return; }
      WR.audio.sfx.click();
      show(b.dataset.go);
    }));
    $('#btn-res-copy').addEventListener('click', copyScore);
    $$('[data-back]').forEach((b) => b.addEventListener('click', back));

    // Character
    $('#name-input').addEventListener('input', (e) => {
      profile.name = cleanName(e.target.value);
      $('#sign-name').textContent = (profile.name || 'Rush').toUpperCase();
      saveProfile();
    });
    $('#name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') back(); });
    $('#screen-character').addEventListener('click', (e) => {
      const b = e.target.closest('.pick');
      if (!b) return;
      const ch = profile.character;
      if (b.dataset.face) ch.face = b.dataset.face;
      else if (b.dataset.apron) ch.apron = b.dataset.apron;
      else if (b.dataset.hat !== undefined) {
        if (lvl() < Number(b.dataset.level)) { WR.audio.sfx.nope(); toast(`Unlocks at level ${b.dataset.level}`, 'bad'); return; }
        ch.hat = b.dataset.hat;
      }
      WR.audio.sfx.click();
      saveProfile();
      renderCharacter();
      WR.Game.preview(profile);
    });

    // Buying anywhere
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-buy]');
      if (b) buy(b.dataset.buy);
    });

    // Factory designer
    $('#screen-factory').addEventListener('click', (e) => {
      const ed = e.target.closest('[data-edit]');
      if (ed) { editing = Number(ed.dataset.edit); WR.audio.sfx.click(); renderFactory(); return; }
      const em = e.target.closest('[data-cemoji]');
      const sty = e.target.closest('[data-style]');
      const c = profile.customs[editing];
      if ((!em && !sty) || !c) return;
      if (em) c.emoji = em.dataset.cemoji;
      if (sty) c.style = sty.dataset.style;
      WR.audio.sfx.click();
      saveProfile();
      renderFactory();
    });
    $('#screen-factory').addEventListener('input', (e) => {
      const c = profile.customs[editing];
      if (e.target.id !== 'custom-name' || !c) return;
      c.name = cleanName(e.target.value);
      $('.designer-preview b').textContent = c.name || 'Signature Dish';
      const slot = $(`.dish-slot[data-edit="${editing}"] b`);
      if (slot) slot.textContent = c.name || 'Signature Dish';
      saveProfile();
    });
    $('#screen-shop').addEventListener('click', (e) => { const b = e.target.closest('[data-menu]'); if (b) toggleMenu(b.dataset.menu); });

    $$('#screen-board .tab').forEach((t) => t.addEventListener('click', () => { boardTab = t.dataset.tab; WR.audio.sfx.click(); renderBoard(); }));

    // Account
    $('#btn-account').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-account'); });
    document.addEventListener('click', (e) => { if (e.target.closest('[data-go-account]')) { WR.audio.sfx.click(); show('screen-account'); } });
    document.addEventListener('click', (e) => { if (e.target.closest('[data-go-trophies]')) { WR.audio.sfx.click(); show('screen-trophies'); } });
    $('#trophy-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-claim]');
      if (b) claimTrophy(b.dataset.claim);
    });
    $('#claim-pop').addEventListener('click', () => $('#claim-pop').classList.remove('show'));
    $$('.acct-tab').forEach((t) => t.addEventListener('click', () => { acctMode = t.dataset.acct; WR.audio.sfx.click(); renderAccount(); }));
    $('#acct-form').addEventListener('submit', submitAccount);
    $('#btn-acct-sync').addEventListener('click', async () => {
      WR.audio.sfx.click();
      toast((await cloudSync()) ? 'Saved online ☁️' : "Couldn't save right now — will try again", (profile.account && profile.account.syncedAt) ? 'good' : 'bad');
    });
    $('#btn-admin').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-admin'); });
    $('#screen-admin').addEventListener('click', adminClick);
    $('#admin-ban-form').addEventListener('submit', adminBanByName);
    $('#admin-gift-form').addEventListener('submit', adminGift);
    $('#admin-score-form').addEventListener('submit', (e) => adminScore(e, false));
    $('#btn-score-top').addEventListener('click', () => { WR.audio.sfx.click(); adminScore(null, true); });
    $('#self-test').addEventListener('change', () => selfAction('test'));
    $('#self-level').addEventListener('input', (e) => { $('#self-level-num').textContent = e.target.value; });
    $('#admin-search').addEventListener('input', drawAdmin);
    ['#gift-name', '#gift-coins', '#gift-xp'].forEach((id) => $(id).addEventListener('input', drawGive));
    $('#btn-admin-refresh').addEventListener('click', () => { WR.audio.sfx.click(); renderAdmin(); });
    $('#btn-acct-logout').addEventListener('click', () => confirmBox('Log out?', 'Your warung stays on this device and online. Log in again any time with your name and password.', 'Log out', () => {
      cloudSync();
      setAccount(null);
      toast('Logged out');
      show('screen-hub');
    }));

    $('#btn-mute').addEventListener('click', () => { WR.audio.unlock(); setSound(!profile.settings.sound); });
    $('#btn-pause').addEventListener('click', () => { if (WR.Game.paused) resumeGame(); else pauseGame(); });
    $('#btn-resume').addEventListener('click', resumeGame);
    $('#btn-close-early').addEventListener('click', () => { hideScreens(); WR.Game.closeEarly(); });
    $('#btn-toggle-shop').addEventListener('click', () => WR.Game.toggleClosed());
    $('#btn-reopen').addEventListener('click', () => WR.Game.setClosed(false));
    $('#btn-deep-clean').addEventListener('click', () => WR.Game.deepClean());
    $('#area-clean').addEventListener('click', startClean);
    $('#btn-arrange').addEventListener('click', startArrange);
    // Language: English or Bahasa Indonesia (the page reloads in the new language).
    const langNow = WR.i18n ? WR.i18n.lang : 'en';
    $('#btn-lang').textContent = '🌐 ' + (langNow === 'id' ? 'Bahasa Indonesia' : 'English');
    $('#btn-lang').addEventListener('click', () => { saveProfile(); WR.i18n.set(langNow === 'id' ? 'en' : 'id'); });
    $$('.lang-btn').forEach((b) => {
      b.classList.toggle('on', b.dataset.lang === langNow);
      b.addEventListener('click', () => { if (b.dataset.lang !== langNow) { saveProfile(); WR.i18n.set(b.dataset.lang); } });
    });
    $('#lu-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-lu-go]');
      if (!b) return;
      WR.audio.sfx.click();
      screenStack.length = 0;
      show('screen-hub', false);
      show(b.dataset.luGo);
    });
    $('#btn-replay-tips').addEventListener('click', () => {
      profile.seenTips = {};
      saveProfile();
      WR.audio.sfx.click();
      toast('Mbok Darmi will explain everything again 👵🏽', 'good');
      show('screen-hub');
      maybeHubTour();
    });
    $('#btn-decor-done').addEventListener('click', () => WR.Decor.finish());
    $('#btn-calm').addEventListener('click', () => { WR.audio.sfx.click(); setCalm(!profile.settings.calm); });
    $('#btn-daily-claim').addEventListener('click', claimDaily);
    $('#lucky-boxes').addEventListener('click', (e) => { const b = e.target.closest('[data-box]'); if (b) openBox(Number(b.dataset.box)); });
    $('#btn-replay-tut').addEventListener('click', replayTutorial);
    $('#btn-hub-tut').addEventListener('click', replayTutorial);
    $$('[data-first-lang]').forEach((b) => b.addEventListener('click', () => chooseFirstLang(b.dataset.firstLang)));
    $('#age-choices').addEventListener('click', (e) => { const b = e.target.closest('[data-age]'); if (b) chooseAge(b.dataset.age); });
    $('#age-skip').addEventListener('click', () => chooseAge('14'));
    $('#btn-age').addEventListener('click', () => { WR.audio.sfx.click(); show('screen-age'); });
    $('#btn-clean-done').addEventListener('click', finishClean);

    // Reset only wipes this device. It never calls the account API, so the online save stays.
    $('#btn-reset').addEventListener('click', () =>
      confirmBox('Reset everything?', "Your coins, levels, house, upgrades and this device's scores will be deleted. You'll be logged out, and your online save stays: log in again to get it back.", 'Reset', () => confirmBox('Type RESET to confirm', "This deletes this device's progress and can't be undone. Your online account and its save are not touched.", 'Delete my progress', async () => {
        clearTimeout(syncTimer);
        profile.account = null; // stop any online save of the wiped warung
        await WR.db.clear('profile');
        await WR.db.clear('scores');
        const keep = { name: profile.name, character: profile.character, settings: profile.settings, account: null };
        profile = Object.assign(defaultProfile(), keep, { welcomed: true });
        WR.Coach.use(profile, () => saveProfile());
        await saveProfile();
        toast('Fresh start! Selamat berjualan 🍜');
        show('screen-hub');
      }, null, null, 'RESET'))
    );
    $('#btn-confirm-no').addEventListener('click', () => { const cb = confirmNo; confirmNo = null; confirmCb = null; if (cb) cb(); else back(); });
    $('#btn-confirm-yes').addEventListener('click', () => {
      if (confirmTyped && $('#confirm-input').value.trim().toUpperCase() !== confirmTyped) return;
      const cb = confirmCb;
      confirmCb = null;
      if (cb) cb();
    });
    $('#confirm-input').addEventListener('input', (e) => { $('#btn-confirm-yes').disabled = e.target.value.trim().toUpperCase() !== confirmTyped; });
    $('#confirm-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('#btn-confirm-yes').disabled) $('#btn-confirm-yes').click(); });

    document.addEventListener('keydown', (e) => {
      // Typing a name, a dish or a password: no game shortcuts.
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'm') { setSound(!profile.settings.sound); return; }
      if (WR.Game.running) {
        if (k === 'escape' || k === 'p') {
          e.preventDefault();
          if (WR.Game.paused) resumeGame(); else pauseGame();
          return;
        }
        if (!e.repeat && WR.Game.key(k, e.shiftKey)) e.preventDefault();
        return;
      }
      if (WR.Game.cleaning) { if (k === 'escape' || k === 'enter') finishClean(); return; }
      if (WR.Decor.arranging) { if (k === 'escape' || k === 'enter') WR.Decor.finish(); return; }
      if (k === 'escape' && screenStack.length) back();
    });

    document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
    window.addEventListener('blur', pauseGame);
  }

  async function init() {
    buildLights();
    await loadProfile();
    WR.Coach.use(profile, () => saveProfile());
    const persistent = await WR.db.isPersistent();
    if (!persistent) toast("Storage is unavailable in this browser mode — progress won't be saved.", 'bad');
    WR.audio.setEnabled(profile.settings.sound);
    setCalm(profile.settings.calm !== false);
    $('#btn-mute').textContent = profile.settings.sound ? '🔊' : '🔇';
    bind();
    WR.Multi.init({
      profile: () => profile,
      save: () => { saveProfile(); cloudSync(); },
      show,
      hideScreens,
      toast,
      levelUp: showLevelUp,
      play,
      finishClean,
    });
    renderAccountChip();
    renderAgeChip();
    refreshMe();
    show('screen-hub', false);
    if (!profile.welcomed) {
      // First visit: choose the language, then your age, then create your character, then the tutorial.
      if (!WR.i18n.chosen) show('screen-lang');
      else if (!profile.age) show('screen-age');
      else welcome();
    } else if (!profile.age) show('screen-age'); // players from before ages: asked once
    else if (!WR.Multi.fromUrl() && !maybeDailyGift()) setTimeout(maybeHubTour, 600);
    if (WR.leaderboard.publicAvailable()) WR.leaderboard.flushPending().catch(() => {});
    if (loggedIn() && !profile.account.syncedAt) scheduleCloud(3000);
  }

  function welcome() {
    profile.welcomed = true;
    saveProfile();
    show('screen-hub', false); // so "Done" on the character screen goes to the warung, not back here
    show('screen-character');
    toast('Selamat datang! Create your character 🧑‍🍳');
  }
  function chooseFirstLang(code) {
    WR.audio.sfx.click();
    // Another language reloads the page; the character screen follows after the reload.
    if (WR.i18n.choose(code)) return;
    if (!profile.age) show('screen-age');
    else welcome();
  }
  function replayTutorial() {
    WR.audio.sfx.click();
    if (WR.Game.running) return;
    confirmBox('🎓 Play the tutorial again?', 'Mbok Darmi shows you how to cook, serve and clean again, at the start of your next day.', '🎓 Start', () => {
      profile.tutorialDone = false;
      saveProfile();
      hideScreens();
      play();
    }, 'Not now', () => show('screen-hub'));
  }

  init();
})();
