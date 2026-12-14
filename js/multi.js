// Play with friends: the Co-op and Versus lobby, starting a match, and what you take home.
// Rooms and connections are in net.js; the shared day itself is in game.js.
(function () {
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Everyone plays with the same kitchen, so nobody wins just by having more upgrades.
  const ARENA = {
    versus: { level: 10, foods: ['esteh', 'gorengan', 'kopi', 'mie', 'nasgor'], goods: ['kerupuk', 'tehkotak', 'pisang', 'roti'] },
    coop: { level: 16, foods: ['esteh', 'gorengan', 'kopi', 'mie', 'nasgor', 'sate'], goods: ['kerupuk', 'tehkotak', 'pisang', 'roti', 'permen'] },
  };

  /** A borrowed warung for one match. Co-op: more stools and more customers for every friend. */
  WR.arenaProfile = function (mode, n, real) {
    const a = ARENA[mode] || ARENA.versus;
    const owned = {};
    [...a.foods, ...a.goods].forEach((id) => (owned[id] = true));
    const players = clamp(n || 1, 1, 5);
    return {
      name: (real && real.name) || 'Juragan',
      character: { ...((real && real.character) || {}) },
      age: real && real.age, // co-op: the host's age sets the pace; versus: your own
      level: a.level,
      coins: 0, // money made in the match: the same number in the top bar and the VS bar
      house: 0,
      upgrades: { g: { seats: mode === 'coop' ? 1 + 2 * (players - 1) : 1, tray: 1, patience: 1, shelf: 1, truck: 1 }, speed: {}, price: {}, owned },
      shelf: Object.fromEntries(a.goods.map((id) => [id, 10])),
      dirt: [],
      decor: [],
      furniture: {},
      customs: [],
      menuOff: {},
      arena: { mode, n: players, spawn: mode === 'coop' ? 1 / (1 + 0.45 * (players - 1)) : 1 },
    };
  };

  /** What a match pays you. */
  // Scaled to your own level, so a match pays about like a good day in your own warung.
  WR.matchReward = function (r, level) {
    const lv = level || 1;
    const scale = clamp((lv + 4) / (((ARENA[r.mode] || ARENA.versus).level) + 4), 0.35, 1.6);
    if (r.mode === 'coop') {
      const n = Math.max(1, r.n || 1);
      const net = Math.max(0, r.coins - r.spent);
      const podium = r.served > 0 ? [1.25, 1.1, 1][(r.place || 3) - 1] || 1 : 1;
      return { coins: Math.round(((net / n) * podium + 20) * scale), xp: Math.round(r.served / n) + 3 + (r.place === 1 && r.served > 0 ? 3 : 0) };
    }
    const bonus = r.win ? 80 : r.tie ? 50 : 25;
    return { coins: Math.round((r.score * 0.4 + bonus) * scale), xp: Math.round(r.served * 0.6) + (r.win ? 6 : 3) };
  };

  let app = null; // helpers from main.js
  let room = null;
  let mode = 'coop';
  let busy = false;
  let match = null; // { mode, players, result, rivalFinal, timer, done }

  const TEXT = {
    coop: {
      title: '🤝 Co-op',
      sub: 'Run <b>one big warung</b> together with 2–5 friends: more stools, more customers, more food. The coins go to the team, and everyone takes a share home!',
    },
    versus: {
      title: '⚔️ Versus',
      sub: 'Two warungs side by side! You and a friend get the same kitchen. After 90 seconds, whoever made the <b>most money</b> wins (customers break a tie).',
    },
  };

  function me() {
    const p = app.profile();
    const ch = p.character || {};
    return { name: p.name || 'Juragan', face: ch.face || '🧑🏽', hat: ch.hat || '', apron: ch.apron || '#e63946', level: p.level || 1 };
  }
  const lobbyOpen = () => !$('#screen-lobby').classList.contains('hidden');
  const msg = (t, kind) => { const el = $('#lobby-msg'); el.textContent = t || ''; el.dataset.kind = kind || ''; };
  const cleanName = (s, n) => String(s == null ? '' : s).slice(0, n || 16);

  function errText(e) {
    const m = e && e.message;
    return {
      'not-found': 'No room with that code. Check the letters with your friend!',
      full: 'That room is full.',
      started: 'That game already started. Wait for the next one!',
      busy: 'Try again in a moment.',
    }[m] || "Can't reach the game server. Check your internet and try again.";
  }

  // ---------------------------------------------------------------- lobby screen
  function openMode(m) {
    if (room && room.mode !== m) leaveRoom();
    mode = m;
    msg('');
    app.show('screen-lobby');
  }

  function renderLobby() {
    const m = room ? room.mode : mode;
    $('#lobby-title').textContent = TEXT[m].title;
    $('#lobby-sub').innerHTML = TEXT[m].sub;
    $('#lobby-start').classList.toggle('hidden', !!room);
    $('#lobby-room').classList.toggle('hidden', !room);
    $('#btn-room-leave').textContent = room ? '🚪 Leave room' : '← Back';
    if (!room) return;
    $('#room-code').textContent = room.code;
    const list = room.players();
    const [min, max] = WR.ROOM_SIZE[room.mode];
    const ul = $('#room-players');
    ul.innerHTML = '';
    list.slice(0, max).forEach((p) => {
      const li = document.createElement('li');
      li.className = 'room-player' + (p.id === room.me.id ? ' me' : '');
      li.innerHTML = '<span class="rp-face"></span><span class="rp-txt"><b class="rp-name"></b><small class="rp-lv"></small></span><span class="rp-link"></span>';
      li.querySelector('.rp-face').textContent = cleanName(p.face, 8) || '🧑🏽';
      li.querySelector('.rp-name').textContent = cleanName(p.name) + (p.id === room.me.id ? ' (you)' : '');
      li.querySelector('.rp-lv').textContent = (p.host ? '👑 Host · ' : '') + 'Lv ' + (Number(p.level) || 1);
      const peer = room.isHost ? (p.id !== room.me.id ? p.id : null) : (p.host ? p.id : null);
      if (peer) {
        const st = room.linkState(peer);
        const link = li.querySelector('.rp-link');
        link.textContent = st === 'p2p' ? '⚡ direct' : st === 'relay' ? '📡 relay' : '⏳';
        link.title = st === 'p2p' ? 'Connected straight to each other (fastest)' : st === 'relay' ? 'Connected through the server' : 'Connecting…';
      }
      ul.appendChild(li);
    });
    for (let i = list.length; i < max; i++) {
      const li = document.createElement('li');
      li.className = 'room-player empty';
      li.innerHTML = '<span class="rp-face">➕</span><span class="rp-txt"><small>Waiting for a friend…</small></span>';
      ul.appendChild(li);
    }
    const n = Math.min(list.length, max);
    const go = $('#btn-room-go');
    go.classList.toggle('hidden', !room.isHost);
    go.disabled = n < min;
    const host = room.host();
    $('#room-status').textContent = room.isHost
      ? (n < min ? `Share the code with a friend! (${n}/${max})` : `Ready! Tap Start when everyone is here (${n}/${max})`)
      : `Waiting for ${cleanName(host && host.name) || 'the host'} to start… (${n}/${max})`;
  }

  async function createRoom() {
    if (busy || room) return;
    busy = true;
    msg('Making a room…');
    try {
      room = await WR.Net.create(mode, me());
      bindRoom();
      msg('');
      WR.audio.sfx.buy();
    } catch (e) {
      console.warn('room', e);
      room = null;
      msg(errText(e), 'bad');
    }
    busy = false;
    if (lobbyOpen()) renderLobby();
  }

  async function joinRoom(code) {
    code = WR.cleanRoomCode(code);
    if (busy || room) return;
    if (code.length !== 4) { msg('Type the 4-letter code from your friend.', 'bad'); WR.audio.sfx.nope(); return; }
    busy = true;
    msg('Joining…');
    try {
      room = await WR.Net.join(code, me());
      mode = room.mode;
      bindRoom();
      msg('');
      WR.audio.sfx.buy();
    } catch (e) {
      console.warn('join', e);
      room = null;
      msg(errText(e), 'bad');
      WR.audio.sfx.nope();
    }
    busy = false;
    if (lobbyOpen()) renderLobby();
  }

  function leaveRoom() {
    if (match && match.timer) clearTimeout(match.timer);
    match = null;
    if (!room) return;
    const r = room;
    room = null;
    r.leave();
  }

  function bindRoom() {
    const r = room;
    r.on('players', () => { if (room === r && lobbyOpen()) renderLobby(); });
    r.on('link', () => { if (room === r && lobbyOpen()) renderLobby(); });
    r.on('msg', (from, m) => { if (room === r) onMsg(from, m); });
    r.on('left', (id) => { if (room === r) friendLeft(id); });
    r.on('lost', (id) => { if (room === r && !r.isHost && id === r.hostId) roomGone('host-left'); });
    r.on('closed', (why) => { if (room === r) roomGone(why); });
  }

  function friendLeft(id) {
    if (!WR.Game.online && !(match && !match.done)) return;
    WR.Game.netLeft(id);
    const p = match && match.players.find((x) => x.id === id);
    if (p) app.toast(`${cleanName(p.name)} left the room`, 'bad');
    if (match && match.mode === 'versus') {
      match.rivalLeft = true;
      if (match.result && !match.done) finishVs();
    }
  }

  function roomGone(why) {
    const inGame = WR.Game.online;
    leaveRoom();
    app.toast(why === 'host-left' ? 'The host left the room.' : 'Lost the connection to the room.', 'bad');
    if (inGame) WR.Game.abort();
    if (inGame || lobbyOpen()) app.show('screen-hub');
  }

  function onMsg(from, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'act' || m.t === 'chef' || m.t === 's' || m.t === 'vs') { WR.Game.onNet(from, m); return; }
    if (m.t === 'go' && !room.isHost && from === room.hostId) startMatch(m.players);
    else if (m.t === 'end' && !room.isHost && from === room.hostId) WR.Game.endMirror(m.r);
    else if (m.t === 'final' && match && match.mode === 'versus') {
      match.rivalFinal = { score: Math.max(0, Number(m.score) || 0), served: Math.max(0, Number(m.served) || 0) };
      if (match.result && !match.done) finishVs();
    }
  }

  // ---------------------------------------------------------------- the match
  function hostStart() {
    if (!room || !room.isHost || WR.Game.running) return;
    const [min, max] = WR.ROOM_SIZE[room.mode];
    const list = room.players().slice(0, max).map((p) => ({ id: p.id, name: p.name, face: p.face, hat: p.hat, apron: p.apron, level: p.level }));
    if (list.length < min) return;
    room.setMeta({ started: true });
    room.toAll({ t: 'go', players: list });
    startMatch(list);
  }

  function startMatch(players) {
    if (!room || WR.Game.running) return;
    const list = (Array.isArray(players) ? players : [])
      .filter((p) => p && typeof p.id === 'string')
      .slice(0, 5)
      .map((p) => ({ id: p.id, name: cleanName(p.name) || 'Teman', face: cleanName(p.face, 8) || '🧑🏽', hat: cleanName(p.hat, 8), apron: cleanName(p.apron, 9), level: Number(p.level) || 1 }));
    if (!list.some((p) => p.id === room.me.id)) return; // a match without you
    if (WR.Game.cleaning) app.finishClean();
    if (match && match.timer) clearTimeout(match.timer);
    const n = list.length;
    match = { mode: room.mode, players: list, result: null, rivalFinal: null, done: false };
    const info = room.mode === 'versus'
      ? { rival: list.find((p) => p.id !== room.me.id) || { name: 'Rival' } }
      : { best: Math.round(18 * (1 + 0.6 * (n - 1))), team: true };
    app.hideScreens();
    WR.audio.unlock();
    const p = app.profile();
    $('#sign-name').textContent = (p.name || 'Rush').toUpperCase();
    $('#hud-day').textContent = room.mode === 'versus' ? '⚔️' : '🤝';
    WR.Game.start(WR.arenaProfile(room.mode, n, p), { onEnd: onMatchEnd }, info, {
      net: { mode: room.mode, host: room.isHost, room, me: room.me.id, players: list },
    });
  }

  function onMatchEnd(r) {
    if (!match) { app.show('screen-hub'); return; }
    match.result = r;
    if (match.mode === 'versus') {
      if (room) room.toAll({ t: 'final', score: r.score, served: r.served });
      if (match.rivalFinal || match.rivalLeft) { finishVs(); return; }
      showResults(); // "waiting for your rival"
      match.timer = setTimeout(() => { if (match && !match.done) finishVs(); }, 9000);
      return;
    }
    finishCoop();
  }

  function pay(reward, statKey, win) {
    const p = app.profile();
    const before = p.level;
    p.coins += reward.coins;
    p.xp += reward.xp;
    p.level = WR.levelFromXp(p.xp);
    p.stats[statKey] = (p.stats[statKey] || 0) + 1;
    if (win) p.stats.vsWins = (p.stats.vsWins || 0) + 1;
    app.save();
    if (p.level > before) setTimeout(() => app.levelUp(before, p.level), 1200);
  }

  function finishCoop() {
    const r = match.result;
    match.done = true;
    match.reward = WR.matchReward({ ...r, mode: 'coop', n: match.players.length }, app.profile().level);
    pay(match.reward, 'coopGames');
    showResults();
  }

  function finishVs() {
    const r = match.result;
    clearTimeout(match.timer);
    const rv = match.rivalFinal || r.rival || { score: 0, served: 0 };
    const forfeit = !match.rivalFinal && match.rivalLeft;
    const win = forfeit || r.score > rv.score || (r.score === rv.score && r.served > rv.served);
    const tie = !forfeit && r.score === rv.score && r.served === rv.served;
    match.done = true;
    match.vs = { me: { score: r.score, served: r.served }, them: { score: rv.score, served: rv.served }, win, tie, forfeit };
    match.reward = WR.matchReward({ mode: 'versus', score: r.score, served: r.served, win, tie }, app.profile().level);
    pay(match.reward, 'vsGames', win);
    if (win) WR.audio.sfx.record();
    showResults();
  }

  function row(face, name, a, b, cls) {
    const el = document.createElement('div');
    el.className = 'mres-row ' + (cls || '');
    el.innerHTML = '<span class="mr-face"></span><b class="mr-name"></b><span class="mr-a"></span><span class="mr-b"></span>';
    el.querySelector('.mr-face').textContent = face;
    el.querySelector('.mr-name').textContent = name;
    el.querySelector('.mr-a').textContent = a;
    el.querySelector('.mr-b').textContent = b;
    return el;
  }

  function showResults() {
    const r = match.result;
    const board = $('#mres-board');
    board.innerHTML = '';
    const meId = room ? room.me.id : null;
    if (match.mode === 'coop') {
      $('#mres-title').textContent = '🤝 Team day done!';
      $('#mres-sub').innerHTML = `Together you served <b>${r.served}</b> customers and made <b>🪙${Math.max(0, r.coins - r.spent)}</b>. Race: <b>P${r.place}</b> of ${r.racers}.`;
      const team = r.team || {};
      const ps = match.players.slice().sort((a, b) => ((team[b.id] || {}).served || 0) - ((team[a.id] || {}).served || 0));
      ps.forEach((p, i) => {
        const t = team[p.id] || { served: 0, coins: 0 };
        board.appendChild(row(p.face, (i === 0 && t.served > 0 ? '🏅 ' : '') + p.name + (p.id === meId ? ' (you)' : ''), `👥 ${t.served}`, `🪙 ${t.coins || 0}`, p.id === meId ? 'me' : ''));
      });
    } else if (!match.done) {
      const them = match.players.find((p) => p.id !== meId) || { name: 'Rival' };
      $('#mres-title').textContent = `⏳ Waiting for ${them.name}…`;
      $('#mres-sub').textContent = 'Their day is ending too.';
    } else {
      const v = match.vs;
      const meP = match.players.find((p) => p.id === meId) || { face: '🧑🏽', name: 'You' };
      const them = match.players.find((p) => p.id !== meId) || { face: '🧑🏽', name: 'Rival' };
      $('#mres-title').textContent = v.tie ? "🤝 It's a tie!" : v.win ? '🏆 You win!' : `😅 ${them.name} wins!`;
      $('#mres-sub').innerHTML = v.forfeit ? 'Your rival left the room, so the win is yours.' : v.win ? 'You made the most money. Juragan sejati!' : v.tie ? 'Exactly the same! Play again to settle it.' : 'So close! Play again for a rematch.';
      const rows = [
        { p: meP, s: v.me, me: true },
        { p: them, s: v.them, me: false },
      ].sort((a, b) => b.s.score - a.s.score || b.s.served - a.s.served);
      rows.forEach((x, i) => board.appendChild(row(x.p.face, (i === 0 && !v.tie ? '🏆 ' : '') + x.p.name + (x.me ? ' (you)' : ''), `🪙 ${x.s.score}`, `👥 ${x.s.served}`, x.me ? 'me' : '')));
    }
    $('#mres-grid').innerHTML = match.mode === 'coop'
      ? `<div><b>${r.served}</b><span>👥 served</span></div><div><b>${Math.max(0, r.coins - r.spent)}</b><span>🪙 team money</span></div><div><b>${r.combo}</b><span>🔥 best combo</span></div><div><b>${r.lost}</b><span>😤 walked out</span></div>`
      : `<div><b>${r.score}</b><span>🪙 your money</span></div><div><b>${r.served}</b><span>👥 served</span></div><div><b>${r.combo}</b><span>🔥 best combo</span></div><div><b>${r.lost}</b><span>😤 walked out</span></div>`;
    $('#mres-reward').innerHTML = match.reward ? `You take home <b>🪙 ${match.reward.coins}</b> and <b>+${match.reward.xp} XP</b> for your own warung!` : '';
    $('#btn-mres-again').classList.toggle('hidden', !room);
    $('#btn-mres-again').textContent = room && room.isHost ? '🔁 Play again' : '🔁 Back to the room';
    app.show('screen-mresult', false);
  }

  function again() {
    WR.audio.sfx.click();
    if (!room) { app.show('screen-hub'); return; }
    if (room.isHost) room.setMeta({ started: false });
    app.show('screen-lobby', false);
  }

  async function share() {
    if (!room) return;
    const url = `${location.origin}${location.pathname}?room=${room.code}`;
    WR.audio.sfx.click();
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'Warung Rush', text: `Play Warung Rush with me! Room ${room.code}`, url }); return; }
      await navigator.clipboard.writeText(url);
      app.toast('Invite link copied! Send it to your friend 📋', 'good');
    } catch (_) {
      app.toast(`Room code: ${room.code}`);
    }
  }

  WR.Multi = {
    init(api) {
      app = api;
      document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
        const m = b.dataset.mode;
        if (m === 'normal') { app.play(); return; }
        if (!app.profile().tutorialDone) { WR.audio.sfx.nope(); app.toast("Play Mbok Darmi's first day before playing with friends! 👵🏽", 'bad'); return; }
        WR.audio.sfx.click();
        openMode(m);
      }));
      $('#btn-room-create').addEventListener('click', createRoom);
      $('#join-form').addEventListener('submit', (e) => { e.preventDefault(); joinRoom($('#join-code').value); });
      $('#join-code').addEventListener('input', (e) => { e.target.value = WR.cleanRoomCode(e.target.value); });
      $('#btn-room-go').addEventListener('click', () => { WR.audio.sfx.click(); hostStart(); });
      $('#btn-room-share').addEventListener('click', share);
      $('#btn-room-leave').addEventListener('click', () => {
        WR.audio.sfx.click();
        if (room) { leaveRoom(); msg(''); renderLobby(); } else app.show('screen-hub');
      });
      $('#btn-mres-again').addEventListener('click', again);
      $('#btn-mres-leave').addEventListener('click', () => { WR.audio.sfx.click(); leaveRoom(); app.show('screen-hub'); });
      window.addEventListener('pagehide', () => leaveRoom());
    },
    renderLobby,
    get inRoom() { return !!room; },
    leave() { leaveRoom(); },
    /** An invite link (?room=CODE): open the lobby and join. */
    fromUrl() {
      const code = WR.cleanRoomCode(new URLSearchParams(location.search).get('room'));
      if (code.length !== 4) return false;
      history.replaceState(null, '', location.pathname + location.hash);
      if (!app.profile().tutorialDone) { app.toast("Play Mbok Darmi's first day, then join your friend's room! 👵🏽"); return false; }
      mode = 'coop';
      app.show('screen-lobby');
      $('#join-code').value = code;
      joinRoom(code);
      return true;
    },
    _room: () => room,
  };
})();
