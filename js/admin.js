// The admin panel: numbers, the leaderboard, gifts and free things for testing. Only admin accounts see
// it, and the server checks every action again.
(function () {
  const { $, $$, esc, fmt, short, ago, page, show } = WR.UI;
  const me = () => WR.Save.p;
  const question = (title, text, yes, onYes) => WR.UI.ask({ title, text, yes, onYes });
  let adminData = null;
  let adminStats = null;
  let adminBusy = false;
  let adminTab = 'stats';
  let adminMsgTimer = 0;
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
      const r = await WR.account.admin(me().account.token, action, data);
      if (r.scores) { adminData = r; drawAdmin(); }
      if (r.stats) { adminStats = r.stats; drawStats(r.stats); }
      drawAdminHead();
      return r;
    } catch (err) {
      if (err.status === 403) { me().account.admin = false; WR.Save.save(true); }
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
    WR.UI.drop('screen-admin');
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
    if (!WR.Save.admin) { show('screen-hub'); return; }
    drawAdminHead();
    setAdminTab(adminTab);
    if (!adminStats) $('#admin-stats').innerHTML = skeleton();
    adminMsg('');
    await adminCall('board');
    await adminCall('stats');
  }
  const skeleton = () => `<div class="as-hero">${'<div class="as-big sk"></div>'.repeat(3)}</div><div class="as-grid">${'<div class="as-card sk"></div>'.repeat(6)}</div>`;

  function drawAdminHead() {
    $('#ad-avatar').innerHTML = WR.Art.icon(me().character.face);
    $('#ad-me').textContent = me().account ? me().account.name : 'Admin';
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
    const myUid = me().account && me().account.uid;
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
        <ol class="ad-rows">${(st.recent || []).map((p) => `<li class="ad-row"><span class="ad-face">${esc(p.face || '🧑🏽')}</span><span class="ad-who"><b data-noi18n>${esc(p.name)}</b><span class="ad-tags"><i>Lv ${p.level}</i><i>📅 ${fmt(p.days)}</i><i>🪙 ${short(p.coins)}</i><i class="${Date.now() - p.last < 3600e3 ? 'live' : ''}">${ago(p.last)}</i></span></span><span class="ad-acts"><button class="ad-act teal" data-admin="gift" data-name="${esc(p.name)}" title="Gift" aria-label="Gift"><span>🎁</span><small>Gift</small></button></span></li>`).join('') || '<li class="ad-empty small">No players yet.</li>'}</ol>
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
    if (document.activeElement !== lvEl) lvEl.value = me().level;
    $('#self-level-num').textContent = lvEl.value;
    $('#self-test').checked = !!me().settings.testMode;
    $('#self-now').innerHTML = `<span class="ad-face">${esc(me().character.face)}</span><span><b>Lv ${me().level}</b><small>Level</small></span><span><b>🪙 ${fmt(me().coins)}</b><small>Coins</small></span>${me().settings.testMode ? '<span class="ad-test-on">🧪 Test mode</span>' : ''}`;
  }
  function selfAction(kind, n) {
    const before = me().level;
    if (kind === 'coins') { me().coins += n; adminMsg(`+${fmt(n)} 🪙`, 'good'); }
    if (kind === 'level') {
      const lv = Math.max(1, Math.min(30, Math.floor(Number($('#self-level').value) || 1)));
      me().xp = WR.levelXp(lv);
      me().level = WR.levelFromXp(me().xp);
      adminMsg(`Level ${me().level} ⭐`, 'good');
    }
    if (kind === 'unlock') {
      let c = 0;
      for (const it of [...WR.PRODUCTS, ...WR.SHELF]) if (it.level <= me().level && !me().upgrades.owned[it.id]) { me().upgrades.owned[it.id] = true; c++; }
      adminMsg(c ? `Unlocked ${c} things for free 🔓` : 'Everything for your level is already unlocked', 'good');
    }
    if (kind === 'upgrades') {
      for (const u of WR.GLOBAL_UPGRADES) if (u.level <= me().level) me().upgrades.g[u.id] = u.costs.length;
      adminMsg('Shop upgrades maxed for your level ⬆️', 'good');
    }
    if (kind === 'shelf') {
      for (const it of WR.SHELF) if (me().upgrades.owned[it.id]) me().shelf[it.id] = WR.Save.shelfCap();
      adminMsg('Shelf filled 📦', 'good');
    }
    if (kind === 'clean') { me().dirt = []; adminMsg('Sparkling clean ✨', 'good'); }
    if (kind === 'test') {
      me().settings.testMode = $('#self-test').checked;
      adminMsg(me().settings.testMode ? "🧪 Test mode on: your days won't go on the public leaderboard" : 'Test mode off', 'good');
    }
    WR.audio.sfx.buy();
    WR.Save.save();
    WR.UI.refresh();
    drawSelf();
    WR.Goals.maybeLevelUp(before, 300);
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
      question(`Remove ${name}?`, "Their best day comes off the public leaderboard. They can post a new day later.", 'Remove', run('remove', { uid }, `Removed ${name} from the leaderboard.`));
    } else if (act === 'ban') {
      question(`Ban ${name}?`, "Their day comes off the public leaderboard and they can't post again until you unban them. Their save is not touched.", '🚫 Ban', run('ban', { uid }, `${name} is banned.`));
    } else if (act === 'unban') {
      adminCall('unban', { uid }).then((r) => { if (r) { adminMsg(`${name} can post again.`, 'good'); WR.audio.sfx.buy(); } });
    } else if (act === 'top') {
      const top = (adminData && adminData.scores[0]) || { served: 0, coins: 0 };
      const entry = adminData && adminData.scores.find((s) => s.name === name);
      const served = Math.min(999, top.served + 1);
      question(`Put ${name} at #1?`, `Their day becomes ${served} customers, one more than #1.`, '👑 Make #1', run('setscore', { name, served, coins: Math.max(entry ? entry.coins : 0, top.coins) }, `${name} is now #1 👑`));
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
    question(`Ban ${name}?`, "Their day comes off the public leaderboard and they can't post again until you unban them. Their save is not touched.", '🚫 Ban', () => {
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
    if (r.to.toLowerCase() === me().account.name.toLowerCase()) WR.Save.recheck();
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

  page('screen-admin', renderAdmin);

  WR.Admin = {
    bind() {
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
    },
  };
})();
