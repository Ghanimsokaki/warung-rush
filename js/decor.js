// Furniture you place in your warung, and the "arrange" mode to place it.
// profile.furniture = { id: count owned }, profile.decor = [{ uid, id, x, y }] (x, y in % of the stall).
(function () {
  const $ = (s) => document.querySelector(s);
  const byId = (id) => WR.FURNITURE.find((f) => f.id === id);
  let P = null; // profile while arranging
  let hooks = {};
  let drag = null; // { el, uid?, id, ghost?, moved, sx, sy }
  let selected = null;

  function layer() {
    let el = $('#decor');
    if (!el) {
      el = document.createElement('div');
      el.id = 'decor';
      el.className = 'decor-layer';
      $('#stall').appendChild(el);
    }
    return el;
  }

  function itemEl(d) {
    const f = byId(d.id);
    const el = document.createElement('div');
    el.className = 'decor-item ' + (f.kind === 'tool' ? 'tool' : 'deco');
    el.dataset.uid = d.uid;
    el.style.left = d.x + '%';
    el.style.top = d.y + '%';
    el.style.fontSize = f.size + 'px';
    el.title = f.name;
    el.innerHTML = `<span class="di-e">${f.emoji}</span><button class="di-away" aria-label="Put away">✕</button>`;
    return el;
  }

  function render(profile) {
    const wrap = layer();
    wrap.innerHTML = '';
    for (const d of (profile && profile.decor) || []) if (byId(d.id)) wrap.appendChild(itemEl(d));
  }

  /** How many of an item are owned but not placed. */
  function inStorage(profile, id) {
    const owned = (profile.furniture || {})[id] || 0;
    return owned - (profile.decor || []).filter((d) => d.id === id).length;
  }

  // Fallback spots for new furniture when the stall isn't drawn, in % of the stall.
  const SPOTS = [[5, 38], [95, 38], [30, 41], [70, 41], [50, 41], [18, 41], [82, 41]];

  /** Free places that don't cover stoves or the shelf: the counter (tools) or between stools (decor). */
  function candidateSpots(kind) {
    const stall = $('#stall');
    if (!stall || !stall.getBoundingClientRect().width) return SPOTS;
    const r = stall.getBoundingClientRect();
    const pct = (x, y) => [((x - r.left) / r.width) * 100, ((y - r.top) / r.height) * 100];
    const out = [];
    const counter = $('#counter');
    if (counter && kind === 'tool') {
      const c = counter.getBoundingClientRect();
      for (const fx of [0.2, 0.8, 0.3, 0.7, 0.4, 0.6, 0.25, 0.75, 0.35, 0.65]) out.push(pct(c.left + c.width * fx, c.top + c.height / 2));
    }
    const seats = [...document.querySelectorAll('#seats .seat')].map((el) => el.getBoundingClientRect());
    if (seats.length) {
      const y = seats[0].top + seats[0].height * 0.62;
      for (let i = 0; i < seats.length - 1; i++) out.push(pct((seats[i].right + seats[i + 1].left) / 2, y));
      out.push(pct(r.left + 26, y), pct(r.right - 26, y));
    }
    if (counter) {
      const c = counter.getBoundingClientRect();
      for (const fx of [0.2, 0.8, 0.3, 0.7, 0.4, 0.6]) out.push(pct(c.left + c.width * fx, c.top + c.height / 2));
    }
    return out.length ? out.map(([x, y]) => [clampPct(x), clampPct(y)]) : SPOTS;
  }

  /** Put a newly bought item somewhere free. */
  function autoPlace(profile, id) {
    profile.decor = profile.decor || [];
    const f = byId(id);
    const free = candidateSpots(f && f.kind).find(([x, y]) => !profile.decor.some((d) => Math.abs(d.x - x) < 5 && Math.abs(d.y - y) < 5));
    const [x, y] = free || [10 + Math.random() * 80, 30 + Math.random() * 12];
    profile.decor.push({ uid: uid(), id, x, y });
  }

  const uid = () => Math.random().toString(36).slice(2, 9);
  const clampPct = (v) => Math.max(2, Math.min(98, v));

  function toPct(clientX, clientY) {
    const r = $('#stall').getBoundingClientRect();
    return {
      x: clampPct(((clientX - r.left) / r.width) * 100),
      y: clampPct(((clientY - r.top) / r.height) * 100),
      inside: clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom,
    };
  }

  function overTray(clientY) {
    const bar = $('#decor-bar');
    return bar && clientY >= bar.getBoundingClientRect().top;
  }

  // ---------------------------------------------------------------- arrange mode
  function renderTray() {
    const owned = Object.keys(P.furniture || {}).filter((id) => byId(id) && P.furniture[id] > 0);
    const tray = $('#decor-tray');
    if (!owned.length) {
      tray.innerHTML = '<span class="decor-empty">Nothing yet: buy furniture and tools at the 🛋️ Furniture store first.</span>';
      return;
    }
    tray.innerHTML = owned.map((id) => {
      const f = byId(id);
      const n = inStorage(P, id);
      return `<button class="tray-item ${n > 0 ? '' : 'empty'}" data-fid="${id}" title="${f.name}"><span>${f.emoji}</span><small>${n > 0 ? '×' + n : '✔'}</small></button>`;
    }).join('');
    const b = WR.decorBonus(P);
    $('#decor-cozy').textContent = `✨ Cozy ${b.cozy}: customers wait ${Math.round(b.patience * 100)}% longer`;
  }

  function select(el) {
    if (selected) selected.classList.remove('selected');
    selected = el;
    if (el) el.classList.add('selected');
  }

  function onDown(e) {
    if (!P) return;
    const away = e.target.closest('.di-away');
    if (away) {
      e.preventDefault();
      const el = away.closest('.decor-item');
      remove(el.dataset.uid);
      return;
    }
    const placed = e.target.closest('.decor-item');
    const fromTray = e.target.closest('.tray-item');
    if (!placed && !fromTray) { select(null); return; }
    e.preventDefault();
    if (placed) {
      drag = { el: placed, uid: placed.dataset.uid, sx: e.clientX, sy: e.clientY, moved: false };
      placed.classList.add('dragging');
    } else {
      const id = fromTray.dataset.fid;
      if (inStorage(P, id) <= 0) { WR.audio.sfx.nope(); hint('All of them are already in your warung. Drag one to move it.'); return; }
      const f = byId(id);
      const ghost = document.createElement('div');
      ghost.className = 'decor-ghost';
      ghost.style.fontSize = f.size + 'px';
      ghost.textContent = f.emoji;
      document.body.appendChild(ghost);
      drag = { id, ghost, sx: e.clientX, sy: e.clientY, moved: false };
      moveGhost(e);
    }
    WR.audio.sfx.click();
  }

  function moveGhost(e) {
    drag.ghost.style.left = e.clientX + 'px';
    drag.ghost.style.top = e.clientY + 'px';
    drag.ghost.classList.toggle('bad', !toPct(e.clientX, e.clientY).inside || overTray(e.clientY));
  }

  function onMove(e) {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 6) drag.moved = true;
    if (drag.ghost) { moveGhost(e); return; }
    if (!drag.moved) return;
    const p = toPct(e.clientX, e.clientY);
    drag.el.style.left = p.x + '%';
    drag.el.style.top = p.y + '%';
    drag.el.classList.toggle('to-tray', overTray(e.clientY));
  }

  function onUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.ghost) {
      d.ghost.remove();
      const p = toPct(e.clientX, e.clientY);
      if (!p.inside || overTray(e.clientY)) return;
      P.decor = P.decor || [];
      const rec = { uid: uid(), id: d.id, x: p.x, y: p.y };
      P.decor.push(rec);
      layer().appendChild(itemEl(rec));
      WR.audio.sfx.buy();
      changed();
      return;
    }
    d.el.classList.remove('dragging', 'to-tray');
    if (!d.moved) { select(selected === d.el ? null : d.el); return; }
    if (overTray(e.clientY)) { remove(d.uid); return; }
    const rec = P.decor.find((x) => x.uid === d.uid);
    const p = toPct(e.clientX, e.clientY);
    if (rec) { rec.x = p.x; rec.y = p.y; }
    WR.audio.sfx.give();
    changed();
  }

  function remove(id) {
    P.decor = (P.decor || []).filter((x) => x.uid !== id);
    const el = layer().querySelector(`[data-uid="${id}"]`);
    if (el) el.remove();
    selected = null;
    WR.audio.sfx.sweep();
    changed();
  }

  function changed() {
    renderTray();
    if (hooks.onChange) hooks.onChange();
  }

  function hint(msg) {
    const el = $('#decor-hint');
    el.textContent = msg;
  }

  function arrange(profile, h) {
    P = profile;
    hooks = h || {};
    document.body.classList.add('decorating');
    render(P);
    renderTray();
    hint('Drag things from the tray onto your warung. Drag them again to move, or tap ✕ to put away. Furniture only works while it is placed.');
  }

  function finish() {
    if (!P) return;
    document.body.classList.remove('decorating');
    select(null);
    P = null;
    if (hooks.onDone) hooks.onDone();
  }

  document.addEventListener('pointerdown', (e) => { if (P && (e.target.closest('#decor') || e.target.closest('#decor-tray'))) onDown(e); else if (P && !e.target.closest('#decor-bar')) select(null); });
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', (e) => { if (drag && drag.ghost) drag.ghost.remove(); if (drag && drag.el) drag.el.classList.remove('dragging', 'to-tray'); drag = null; });

  WR.Decor = { render, arrange, finish, autoPlace, inStorage, get arranging() { return !!P; } };
})();
