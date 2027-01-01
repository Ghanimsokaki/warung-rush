// Your account (log in, online save) and the leaderboard page.
(function () {
  const { $, $$, esc, toast, page, show, ago } = WR.UI;
  const me = () => WR.Save.p;
  const sfx = WR.audio.sfx;
  let mode = 'login';
  let busy = false;
  let tab = 'public';

  page('screen-account', () => {
    const inside = WR.Save.loggedIn();
    $('#acct-out').hidden = inside;
    $('#acct-in').hidden = !inside;
    if (inside) {
      $('#acct-me-name').textContent = me().account.name;
      $('#acct-me-face').innerHTML = WR.Art.person(me().character.face, { head: true, hat: me().character.hat });
      $('#acct-me-sync').textContent = me().account.syncedAt ? `☁️ Saved online ${ago(me().account.syncedAt)}` : '☁️ Not saved online yet';
      $('#btn-admin').hidden = !WR.Save.admin;
      WR.Save.checkMe();
      return;
    }
    const up = mode === 'signup';
    $$('.acct-tab').forEach((t) => t.classList.toggle('active', t.dataset.acct === mode));
    $('#acct-form').classList.toggle('signup', up);
    $('#acct-submit').textContent = up ? 'Create account' : 'Log in';
    $('#acct-pass').autocomplete = up ? 'new-password' : 'current-password';
    if (up && !$('#acct-name').value && me().name) $('#acct-name').value = me().name.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 16);
    $('#acct-error').textContent = WR.account.available() ? '' : 'Accounts need the game to be online (hosted with npm start or Vercel).';
  });

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const up = mode === 'signup';
    const name = $('#acct-name').value.trim();
    const pw = $('#acct-pass').value;
    const say = (m) => { $('#acct-error').textContent = m; sfx.nope(); };
    if (name.length < 3) { say('Your name needs at least 3 characters.'); return; }
    if (pw.length < 6) { say('Your password needs at least 6 characters.'); return; }
    if (up && pw !== $('#acct-pass2').value) { say('The two passwords are not the same.'); return; }
    busy = true;
    $('#acct-submit').disabled = true;
    $('#acct-error').textContent = up ? 'Creating your account…' : 'Logging in…';
    try {
      const r = up ? await WR.account.signup(name, pw, WR.Save.forCloud()) : await WR.account.login(name, pw);
      const acct = { name: r.name, token: r.token, uid: r.uid, admin: !!r.admin, syncedAt: up ? Date.now() : null };
      $('#acct-pass').value = '';
      $('#acct-pass2').value = '';
      $('#acct-error').textContent = '';
      sfx.buy();
      const cloud = !up && r.save && r.save.profile;
      const useCloud = () => applyCloud(cloud, { ...acct, syncedAt: r.save.at });
      if (cloud && !me().stats.rounds) { useCloud(); return; }
      if (cloud) {
        WR.UI.ask({
          title: 'Which warung do you want to keep?', calm: true, yes: '☁️ Load online save', no: '📱 Keep this device',
          text: `Online save: Level ${cloud.level || 1}, day ${cloud.day || 1}, 🪙${cloud.coins || 0}\nThis device: Level ${me().level}, day ${me().day}, 🪙${me().coins}`,
          onYes: useCloud,
          onNo() { WR.Save.setAccount(acct); WR.Save.sync(); toast(`Welcome back, ${acct.name}! This device's warung is saved online now.`, 'good'); show('screen-hub'); WR.Save.postBest(); },
        });
        return;
      }
      WR.Save.setAccount(acct);
      if (!up) WR.Save.sync();
      toast(up ? `Account created! Welcome, ${acct.name} 🎉` : `Welcome back, ${acct.name}!`, 'good');
      show('screen-hub');
      WR.Save.postBest();
    } catch (ex) {
      say(ex.message === 'timeout' ? "Couldn't reach the server. Check your internet and try again." : ex.message);
    } finally {
      busy = false;
      $('#acct-submit').disabled = false;
    }
  }

  function applyCloud(saved, acct) {
    const keep = me();
    const p = WR.Save.normalize(saved);
    p.settings = Object.assign({}, saved.settings || {}, { lang: keep.settings.lang || (saved.settings || {}).lang });
    p.age = keep.age; // never uploaded, so it stays what it is here
    p.welcomed = true;
    WR.Save.use(p);
    WR.Save.setAccount(acct);
    WR.App.applySettings();
    toast(`Online save loaded: Level ${p.level}, day ${p.day} ☁️`, 'good');
    show('screen-hub');
    WR.Save.postBest();
  }

  // ------------------------------------------------------------------ leaderboard
  page('screen-board', async () => {
    const list = $('#board-list');
    const status = $('#board-status');
    const pub = tab === 'public';
    $$('#screen-board .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    $('#board-account').classList.toggle('hidden', !pub || !WR.leaderboard.publicAvailable());
    $('#board-account').innerHTML = WR.Save.loggedIn()
      ? `You play as <b>${esc(me().account.name)}</b>. Only your best day is shown.`
      : '<button class="link-btn inline" data-go="screen-account">Log in or create an account</button> to get your own spot on the board.';
    list.innerHTML = '<li class="board-empty">Loading…</li>';
    let rows;
    let mine = (r) => r.id === me().lastLocalId;
    if (pub) {
      status.textContent = 'Connecting to the public leaderboard…';
      const res = await WR.leaderboard.fetchPublic();
      if (tab !== 'public') return;
      rows = res.scores;
      const uid = WR.Save.loggedIn() && me().account.uid;
      mine = (r) => !!uid && r.uid === uid;
      status.innerHTML = res.live ? '<span class="dot"></span> Live: each player\'s best single day.'
        : res.error === 'unavailable' ? '<span class="dot off"></span> The public leaderboard needs the game to be hosted (npm start or Vercel).'
        : `<span class="dot off"></span> Offline — ${res.at ? `showing the copy from ${ago(res.at)}` : 'no saved copy yet'}.`;
    } else {
      rows = await WR.leaderboard.local(50);
      status.textContent = 'Every day you played on this device.';
    }
    if (!rows.length) { list.innerHTML = '<li class="board-empty">No scores yet. Be the first! 🍜</li>'; return; }
    const medal = ['🥇', '🥈', '🥉'];
    list.innerHTML = rows.map((r, i) => {
      const home = r.house && WR.HOUSES[r.house] ? ` ${WR.HOUSES[r.house].icon}` : '';
      return `<li class="${mine(r) ? 'me' : ''} ${i < 3 ? 'top' : ''}"><span class="rank">${medal[i] || i + 1}</span><span class="who-face">${WR.Art.isPerson(r.face || '') ? WR.Art.person(r.face, { head: true, mood: i < 3 ? 'joy' : 'ok' }) : esc(r.face || '')}</span>
        <span class="who-text"><b data-noi18n>${esc(r.name)}${home}</b><small>Lv ${r.level || 1} · ${ago(r.date)}${r.combo ? ` · 🔥${r.combo}` : ''}</small></span><span class="score"><b>${r.served}</b> 👥<small>🪙 ${r.coins}</small></span></li>`;
    }).join('');
    const row = list.querySelector('.me');
    if (row) row.scrollIntoView({ block: 'nearest' });
  });

  function bind() {
    $$('.acct-tab').forEach((t) => t.addEventListener('click', () => { mode = t.dataset.acct; sfx.click(); WR.UI.redraw(); }));
    $('#acct-form').addEventListener('submit', submit);
    $('#btn-acct-sync').addEventListener('click', async () => { sfx.click(); const ok = await WR.Save.sync(); toast(ok ? 'Saved online ☁️' : "Couldn't save right now — will try again", ok ? 'good' : 'bad'); });
    $('#btn-acct-logout').addEventListener('click', () => WR.UI.ask({ title: 'Log out?', text: 'Your warung stays on this device and online. Log in again any time with your name and password.', yes: 'Log out', onYes() { WR.Save.sync(); WR.Save.setAccount(null); toast('Logged out'); show('screen-hub'); } }));
    $('#btn-admin').addEventListener('click', () => { sfx.click(); show('screen-admin'); });
    $$('#screen-board .tab').forEach((t) => t.addEventListener('click', () => { tab = t.dataset.tab; sfx.click(); WR.UI.redraw(); }));
  }
  WR.Account = { bind };
})();
