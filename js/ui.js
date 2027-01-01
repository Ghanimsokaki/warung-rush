// Moving around: which screen is showing, the menu, page tabs, messages, questions, and Mbok Darmi's
// explanation the first time you open a page. Pages register themselves with WR.UI.page(id, draw).
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const draw = {};
  const stack = [];

  // The menu, and the pages behind each button.
  const MENU = {
    'screen-hub': [],
    'screen-shop': [['screen-shop', '🖥️', 'Computer'], ['screen-shelf', '🗄️', 'Shelf'], ['screen-factory', '🏭', 'Factory'], ['screen-furniture', '🛋️', 'Furniture'], ['screen-house', '🏠', 'House']],
    'screen-trophies': [['screen-trophies', '🏅', 'Trophies'], ['screen-album', '📖', 'Album'], ['screen-levels', '⭐', 'Levels']],
    'screen-board': [],
    'screen-character': [['screen-character', '🧑‍🍳', 'Character'], ['screen-account', '🔐', 'Account'], ['screen-settings', '⚙️', 'Settings'], ['screen-help', '❓', 'Help']],
  };
  const menuOf = (id) => Object.keys(MENU).find((m) => m === id || MENU[m].some((t) => t[0] === id)) || null;
  // Day 1 is only cooking and serving: shopping and goals open when it's done.
  const AFTER_DAY1 = ['screen-shop', 'screen-trophies'];
  const day1 = () => { const p = WR.Save.p; return !p.stats.rounds && (p.xp || 0) < WR.levelXp(2); };

  const TIPS = {
    'screen-shop': 'This is the <b>Computer</b> 🖥️. Buy <b>kitchen equipment</b> to cook new food, and upgrade food to cook it faster ⚡ or sell it for more ⭐. Your kitchen fits 8 stoves: switch food on or off the menu here.',
    'screen-shelf': 'The <b>Shelf</b> 🗄️ holds ready-made goods: you buy them cheap and sell them for more, no cooking needed. Sign a supplier to sell something new, and buy 📦 crates when stock runs low. Leftovers stay for tomorrow.',
    'screen-factory': 'In the <b>Factory</b> 🏭 you invent <b>your own dishes</b>, up to 6! Give each one a name, a look and a style: quick snack, hearty meal or party batch. From level 13 you can also build lines that make shelf goods for free every night.',
    'screen-furniture': 'Welcome to the <b>Toko Perabot</b> 🛋️! <b>Decor</b> makes your warung cozy, so customers wait longer. <b>Tools</b> help in the kitchen. Things you buy appear in your warung right away; tap <b>🛠️ Arrange</b> to move them wherever you like.',
    'screen-house': 'Your <b>house</b> 🏠. Every bigger house gives you a bonus on <b>every sale</b>. Save up and move in!',
    'screen-levels': 'The <b>level road</b> ⭐ shows what every level unlocks. You earn 1 XP for each customer you serve, plus bonuses for the race podium and missions.',
    'screen-board': 'The <b>leaderboard</b> 🏆 shows each player\'s <b>best day</b>: the most customers served in one day. Log in or create an account to get your own spot. "This device" lists every day you played here.',
    'screen-trophies': '<b>Trophies</b> 🏅 are big goals. Each one has 4 medals: 🥉 🥈 🥇 💎. When you reach one, tap <b>Claim!</b> for coins and XP.',
    'screen-album': 'Your <b>sticker album</b> 📖! You get a sticker the first time you cook a food, sell a good, make a merged dish, serve a special customer or see an event. Every sticker gives coins, and a <b>full page</b> gives a big bonus.',
    'screen-character': 'Make your character! Pick a face, an apron colour and a hat (more hats unlock as you level up). Your <b>warung name</b> goes on your sign.',
  };

  const current = () => { const s = $('.screen:not(.hidden)'); return s ? s.id : null; };

  function show(id, push = true) {
    const now = current();
    if (push && now && now !== id) stack.push(now);
    if (id === 'screen-hub') stack.length = 0;
    $$('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== id));
    document.body.classList.add('menu-open');
    const menu = menuOf(id);
    $('#tabbar').classList.toggle('hidden', !menu);
    $$('#tabbar [data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === menu));
    const tabs = $(`#${id} .subtabs`);
    if (tabs && !tabs.firstChild) tabs.innerHTML = MENU[menu].map(([go, icon, name]) => `<button data-go="${go}" class="${go === id ? 'on' : ''}"><span>${icon}</span>${name}</button>`).join('');
    const on = tabs && tabs.querySelector('.on');
    if (on) tabs.scrollLeft = on.offsetLeft - 60;
    refresh();
    if (draw[id]) draw[id]();
    const body = $(`#${id} .page-body`);
    if (body && now !== id) body.scrollTop = 0;
    if (TIPS[id]) setTimeout(() => { if (WR.Save.p.tutorialDone && !WR.Coach.open && current() === id) WR.Coach.show('scr:' + id, [{ top: true, text: TIPS[id] }]); }, 260);
  }
  function redraw() { const id = current(); if (id && draw[id]) draw[id](); refresh(); }
  function back() { WR.audio.sfx.click(); show(stack.pop() || 'screen-hub', false); }
  function hide() {
    $('#toast').classList.remove('show');
    $$('.screen').forEach((s) => s.classList.add('hidden'));
    $('#tabbar').classList.add('hidden');
    document.body.classList.remove('menu-open');
  }

  /** Coins, badges and your face in the menu. */
  function refresh() {
    const p = WR.Save.p;
    $$('.coins-now').forEach((el) => (el.textContent = p.coins));
    $('#hub-coins').textContent = p.coins;
    $('#nav-face').innerHTML = WR.Art.person(p.character.face, { head: true, hat: p.character.hat, cls: 'ico' });
    const locked = day1();
    AFTER_DAY1.forEach((id) => $(`#tabbar [data-nav="${id}"]`).classList.toggle('locked', locked));
    const todo = locked ? {} : WR.Shop.todo();
    $('#badge-shop').textContent = Object.values(todo).reduce((a, b) => a + b, 0) || '';
    $('#badge-goals').textContent = locked ? '' : WR.Collect.readyCount(p) || '';
    $$('.subtabs [data-go]').forEach((b) => {
      const want = !!todo[b.dataset.go] || (b.dataset.go === 'screen-trophies' && !locked && WR.Collect.readyCount(p) > 0);
      const dot = b.querySelector('em');
      if (want && !dot) b.appendChild(document.createElement('em'));
      else if (!want && dot) dot.remove();
    });
  }

  let toastT = 0;
  function toast(msg, kind) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show ' + (kind ? 'is-' + kind : '');
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove('show'), 2800);
  }

  /** Ask something. o: { title, text, yes, no, calm (not a dangerous answer), typed (word to type first), onYes, onNo } */
  let question = null;
  function ask(o) {
    question = o;
    const input = $('#confirm-input');
    input.hidden = !o.typed;
    input.value = '';
    input.placeholder = o.typed ? `Type ${o.typed}` : '';
    $('#confirm-title').textContent = o.title;
    $('#confirm-text').textContent = o.text;
    $('#confirm-text').style.whiteSpace = 'pre-line';
    $('#btn-confirm-yes').textContent = o.yes;
    $('#btn-confirm-yes').disabled = !!o.typed;
    $('#btn-confirm-yes').className = 'btn ' + (o.calm ? 'btn-go' : 'btn-red');
    $('#btn-confirm-no').textContent = o.no || 'Cancel';
    if (current() !== 'screen-confirm') show('screen-confirm');
    if (o.typed) setTimeout(() => input.focus(), 50);
  }
  function bindAsk() {
    const ok = () => !question || !question.typed || $('#confirm-input').value.trim().toUpperCase() === question.typed;
    $('#btn-confirm-no').addEventListener('click', () => { const q = question; question = null; if (q && q.onNo) q.onNo(); else back(); });
    $('#btn-confirm-yes').addEventListener('click', () => { if (!ok()) return; const q = question; question = null; if (q) q.onYes(); });
    $('#confirm-input').addEventListener('input', () => { $('#btn-confirm-yes').disabled = !ok(); });
    $('#confirm-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && ok()) $('#btn-confirm-yes').click(); });
  }

  /** Open a page from a button, unless day 1 isn't done yet. */
  function go(id) {
    if (day1() && AFTER_DAY1.includes(menuOf(id)) && id !== 'screen-levels') { WR.audio.sfx.nope(); toast('Finish your first day to open this! 🔒', 'bad'); return; }
    WR.audio.sfx.click();
    show(id, menuOf(id) !== menuOf(current()));
  }

  function bind() {
    bindAsk();
    $('#tabbar').addEventListener('click', (e) => { const b = e.target.closest('[data-nav]'); if (b && current() !== b.dataset.nav) go(b.dataset.nav); });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-go]');
      if (b && b.dataset.go) { if (current() !== b.dataset.go) go(b.dataset.go); return; }
      if (e.target.closest('[data-back]')) back();
    });
    $$('[data-mbok]').forEach((el) => (el.innerHTML = WR.Art.person('👵🏽', { look: 'mbok', mood: el.dataset.mbok })));
  }

  // ------------------------------------------------------------------ small helpers
  const esc = WR.Art.esc;
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const short = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : fmt(n));
  function ago(ts) {
    const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.round(h / 24);
    return d < 30 ? `${d}d ago` : new Date(ts).toLocaleDateString();
  }
  const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  const bar = (f, cls = '') => `<span class="xpbar ${cls}"><i style="transform:scaleX(${Math.max(0, Math.min(1, f || 0))})"></i></span>`;
  const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

  WR.UI = {
    $, $$, esc, fmt, short, ago, cleanName, bar, replay,
    page(id, fn) { draw[id] = fn; },
    show, redraw, back, hide, go, current, refresh, toast, ask, bind, day1,
    forget() { stack.length = 0; },
    /** Forget one visit to a page (after a question that returns to it). */
    drop(id) { if (stack[stack.length - 1] === id) stack.pop(); },
    get canGoBack() { return stack.length > 0; },
  };
})();
