// Spending coins: the Computer (equipment and upgrades), Shelf, Factory, Furniture and House.
(function () {
  const { $, esc, toast, page } = WR.UI;
  const me = () => WR.Save.p;
  const sfx = WR.audio.sfx;
  const icon = WR.Art.icon;
  let editing = 0; // which of your own dishes the designer shows
  let bought = ''; // the thing just bought, for a little jump

  // ------------------------------------------------------------------ parts of a card
  const lock = (L) => `<span class="lock-tag">🔒 Level ${L}</span>`;
  const pips = (l, max) => `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < l ? 'on' : ''}"></i>`).join('')}</span>`;
  function price(key, cost, label, level) {
    if (level && me().level < level) return lock(level);
    return `<button class="buy ${me().coins >= cost ? '' : 'cant'}" data-buy="${key}">${label ? `<span>${label}</span>` : ''}<b>🪙 ${cost}</b></button>`;
  }
  const card = (pic, title, sub, body, cls = '', key = '') => `<div class="item ${cls} ${key && key === bought ? 'fresh' : ''}"><div class="item-pic">${pic}</div><div class="item-body"><div class="item-title">${title}${sub ? `<small>${sub}</small>` : ''}</div>${body}</div></div>`;
  const desc = (t) => `<div class="item-desc">${t}</div>`;

  // ------------------------------------------------------------------ computer
  function productCard(p) {
    const up = me().upgrades;
    const U = WR.PRODUCT_UPGRADES;
    const sl = up.speed[p.id] || 0;
    const pl = up.price[p.id] || 0;
    const secs = (l) => (p.time * Math.pow(U.speed.factor, l)).toFixed(1);
    const coins = (l) => Math.round(p.price * (1 + U.price.bonus * l) * 10) / 10;
    const off = (me().menuOff || {})[p.id];
    const row = (kind, l, text) => `<div class="up-row"><div><span>${text}</span>${pips(l, U[kind].max)}</div>${l < U[kind].max ? price(`${kind}:${p.id}`, WR.productUpgradeCost(p, kind, l)) : '<span class="maxed">MAX</span>'}</div>`;
    return card(icon(p.emoji), esc(p.name), p.custom ? 'your dish' : p.batch > 1 ? `makes ${p.batch}` : '&nbsp;',
      `<button class="menu-toggle ${off ? '' : 'on'}" data-menu="${p.id}" aria-label="On the menu"><span>Menu</span><i class="switch"></i></button>`
      + row('speed', sl, `⚡ ${secs(sl)}s${sl < U.speed.max ? ` → ${secs(sl + 1)}s` : ''}`)
      + row('price', pl, `🪙 ${coins(pl)}${pl < U.price.max ? ` → ${coins(pl + 1)}` : ''}`), off ? 'off' : '', p.id);
  }
  page('screen-shop', () => {
    const up = me().upgrades;
    const all = WR.allProducts(me());
    $('#shop-menu-count').textContent = `${all.filter((p) => up.owned[p.id] && !(me().menuOff || {})[p.id]).length}/${WR.MAX_STATIONS} stoves on the menu`;
    const order = [...all.filter((p) => !up.owned[p.id] && me().level >= p.level), ...all.filter((p) => up.owned[p.id]), ...all.filter((p) => !up.owned[p.id] && me().level < p.level)];
    $('#shop-products').innerHTML = order.map((p) => (up.owned[p.id] ? productCard(p)
      : card(icon(p.emoji), p.name, `sells for 🪙${p.price}${p.batch > 1 ? ` · makes ${p.batch}` : ''}`, desc(`Buy a <b>${p.equip}</b> to cook and sell ${p.name}.`) + price('own:' + p.id, p.cost, 'Buy', p.level), me().level < p.level ? 'locked' : ''))).join('');
    $('#shop-global').innerHTML = WR.GLOBAL_UPGRADES.slice().sort((a, b) => (me().level < a.level) - (me().level < b.level)).map((u) => {
      const l = up.g[u.id] || 0;
      const max = u.costs.length;
      return card(icon(u.icon), `${u.name} ${pips(l, max)}`, '', desc(`${u.desc(l)}${l < max ? `<br><span class="next">Next: ${u.desc(l + 1)}</span>` : ''}`) + (l < max ? price('g:' + u.id, u.costs[l], l ? 'Upgrade' : 'Buy', u.level) : '<span class="maxed">MAX LEVEL</span>'), me().level < u.level ? 'locked' : '', u.id);
    }).join('');
  });

  // ------------------------------------------------------------------ shelf
  page('screen-shelf', () => {
    const cap = WR.Save.shelfCap();
    $('#shelf-list').innerHTML = WR.SHELF.map((it) => {
      const sub = `buy 🪙${it.wholesale} · sell 🪙${it.price}`;
      if (!me().upgrades.owned[it.id]) return card(icon(it.emoji), it.name, sub, desc(`Sign a deal with a supplier to sell ${it.name}. The first crate is free.`) + price('sup:' + it.id, it.cost, 'Sign supplier', it.level), me().level < it.level ? 'locked' : '');
      const stock = me().shelf[it.id] || 0;
      return card(icon(it.emoji), it.name, sub, `<div class="stockbar"><i style="transform:scaleX(${stock / cap})"></i><span>${stock ? `${stock} / ${cap} in stock` : 'SOLD OUT'}</span></div>${stock >= cap ? '<span class="maxed">SHELF FULL</span>' : price('crate:' + it.id, WR.crateCost(it), `📦 Crate +${Math.min(WR.CRATE_SIZE, cap - stock)}`)}`, stock ? '' : 'soldout', it.id);
    }).join('');
  });

  // ------------------------------------------------------------------ factory
  page('screen-factory', () => {
    const mine = me().customs;
    const L = me().level;
    const box = $('#factory-custom');
    if (L < WR.CUSTOM_LEVEL) box.innerHTML = card(icon('🏭'), 'Signature Kitchen', '', desc(`Reach level ${WR.CUSTOM_LEVEL} to design your own dish.`) + lock(WR.CUSTOM_LEVEL), 'locked');
    else {
      editing = Math.min(editing, Math.max(0, mine.length - 1));
      const slots = WR.CUSTOM_SLOTS.map((sl, i) => {
        const c = mine[i];
        if (c) return `<button class="dish-slot ${i === editing ? 'on' : ''}" data-edit="${i}"><span class="ds-e">${c.emoji}</span><b>${esc(c.name || 'Signature Dish')}</b><small>${WR.CUSTOM_STYLES[c.style].label}</small></button>`;
        if (i === mine.length && L >= sl.level) return `<div class="dish-slot"><span class="ds-e">➕</span><b>Dish #${i + 1}</b>${price('custom:' + i, sl.cost, 'Build')}</div>`;
        return `<div class="dish-slot locked"><span class="ds-e">🔒</span><b>Dish #${i + 1}</b><small>Level ${sl.level}</small></div>`;
      }).join('');
      const c = mine[editing];
      const used = new Set(mine.filter((x) => x !== c).map((x) => x.emoji));
      box.innerHTML = `<div class="dish-slots">${slots}</div>${c ? `<div class="designer">
        <label class="field"><span>Dish name</span><input id="custom-name" maxlength="16" value="${esc(c.name)}" placeholder="e.g. Es Doger Budi" /></label>
        <div><div class="pick-label">Style</div><div class="styles">${Object.entries(WR.CUSTOM_STYLES).map(([k, v]) => `<button class="style-btn ${c.style === k ? 'on' : ''}" data-style="${k}"><b>${v.label}</b><small>${v.desc}<br>${v.time}s · 🪙${v.price}${v.batch > 1 ? ` · x${v.batch}` : ''}</small></button>`).join('')}</div>
        <div class="pick-label">Look</div><div class="pick-grid">${WR.CUSTOM_EMOJIS.map((e) => `<button class="pick ${c.emoji === e ? 'on' : ''} ${used.has(e) ? 'used' : ''}" data-cemoji="${e}">${e}</button>`).join('')}</div></div></div>` : ''}`;
    }
    $('#factory-lines').innerHTML = L < WR.FACTORY_LEVEL
      ? card(icon('⚙️'), 'Production lines', '', desc(`Reach level ${WR.FACTORY_LEVEL} to build lines that make shelf goods for free every night.`) + lock(WR.FACTORY_LEVEL), 'locked')
      : WR.SHELF.filter((it) => me().upgrades.owned[it.id]).map((it) => {
        const l = me().factory[it.id] || 0;
        return card(icon(it.emoji), `${it.name} line ${pips(l, WR.FACTORY_MAX)}`, '', desc(`${l ? `Makes <b>${WR.factoryOutput(l)}</b> every night` : 'Not built yet'}${l < WR.FACTORY_MAX ? ` <span class="next">→ ${WR.factoryOutput(l + 1)}</span>` : ''}`) + (l < WR.FACTORY_MAX ? price('line:' + it.id, WR.factoryCost(it, l), l ? 'Upgrade' : 'Build line') : '<span class="maxed">MAX</span>'), '', it.id);
      }).join('');
  });

  // ------------------------------------------------------------------ furniture
  page('screen-furniture', () => {
    const b = WR.decorBonus(me());
    const placed = me().decor || [];
    const tools = WR.FURNITURE.filter((f) => f.kind === 'tool' && placed.some((d) => d.id === f.id));
    $('#furn-summary').innerHTML = `<span>✨ Cozy <b>${b.cozy}</b>: customers wait <b>${Math.round(b.patience * 100)}%</b> longer</span><span>🧰 Working tools: ${tools.length ? tools.map((f) => f.emoji).join(' ') : 'none yet'}</span>`;
    const one = (f) => {
      const owned = (me().furniture || {})[f.id] || 0;
      const store = WR.Decor.inStorage(me(), f.id);
      return card(icon(f.emoji), f.name, owned ? (store > 0 ? `📦 ${store} not placed` : '✔ placed') : '', desc(f.kind === 'tool' ? f.desc : `✨ +${f.cozy} cozy`)
        + (owned >= f.max ? `<span class="maxed">${f.max > 1 ? `OWNED ${owned}/${f.max}` : 'OWNED'}</span>` : price('furn:' + f.id, f.cost, owned ? `Buy another (${owned}/${f.max})` : 'Buy', f.level)), me().level < f.level ? 'locked' : '', f.id);
    };
    $('#furn-tools').innerHTML = WR.FURNITURE.filter((f) => f.kind === 'tool').map(one).join('');
    $('#furn-decor').innerHTML = WR.FURNITURE.filter((f) => f.kind === 'decor').map(one).join('');
  });

  /** Drag your furniture around the warung. */
  function arrange() {
    if (WR.Game.running || WR.Game.cleaning) return;
    const from = WR.UI.current();
    WR.audio.unlock();
    sfx.click();
    WR.UI.hide();
    WR.App.signName();
    WR.Game.preview(me());
    WR.Decor.arrange(me(), { onChange: () => WR.Save.save(), onDone: () => { WR.Save.save(); WR.UI.show(from || 'screen-hub', false); } });
  }

  // ------------------------------------------------------------------ house
  page('screen-house', () => {
    const now = me().house;
    const h = WR.HOUSES[now];
    $('#house-big').innerHTML = icon(h.icon);
    $('#house-name').textContent = h.name;
    $('#house-bonus').textContent = now ? `+${Math.round(now * WR.HOUSE_BONUS * 100)}% coins from every sale` : 'Upgrade your house for a bonus on every sale';
    $('#house-list').innerHTML = WR.HOUSES.map((x, i) => {
      const right = i === now ? '<span class="maxed">YOU LIVE HERE</span>'
        : i < now ? '<span class="owned">✔</span>'
        : i === now + 1 ? price('house:' + i, x.cost, 'Move in', x.level) : lock(x.level);
      return `<div class="house-row ${i === now ? 'current' : ''}"><span class="hr-icon">${x.icon}</span><span class="hr-text"><b>${x.name}</b><small>+${Math.round(i * WR.HOUSE_BONUS * 100)}% coins</small></span>${right}</div>`;
    }).join('');
  });

  // ------------------------------------------------------------------ buying
  /** What a "data-buy" key means: { cost, level, label, apply }, or null if it can't be bought. */
  function offer(key) {
    const [kind, id] = key.split(':');
    const p = me();
    const up = p.upgrades;
    const good = WR.SHELF.find((x) => x.id === id);
    switch (kind) {
      case 'own': {
        const f = WR.PRODUCTS.find((x) => x.id === id);
        return f && !up.owned[id] && { cost: f.cost, level: f.level, label: `${f.equip}! You can now cook ${f.emoji} ${f.name}`, apply() { up.owned[id] = true; menuRoom(id); } };
      }
      case 'speed': case 'price': {
        const f = WR.allProducts(p).find((x) => x.id === id);
        const l = up[kind][id] || 0;
        return f && l < WR.PRODUCT_UPGRADES[kind].max && { cost: WR.productUpgradeCost(f, kind, l), label: `${f.name}: ${WR.PRODUCT_UPGRADES[kind].label} Lv ${l + 1}`, apply() { up[kind][id] = l + 1; } };
      }
      case 'g': {
        const u = WR.GLOBAL_UPGRADES.find((x) => x.id === id);
        const l = up.g[id] || 0;
        return u && l < u.costs.length && { cost: u.costs[l], level: u.level, label: `${u.name} Lv ${l + 1}`, apply() { up.g[id] = l + 1; } };
      }
      case 'sup': return good && !up.owned[id] && { cost: good.cost, level: good.level, label: `Supplier deal: ${good.emoji} ${good.name} (+${WR.CRATE_SIZE} free)`, apply() { up.owned[id] = true; p.shelf[id] = WR.CRATE_SIZE; } };
      case 'crate': {
        const room = WR.Save.shelfCap() - (p.shelf[id] || 0);
        return good && room > 0 && { cost: WR.crateCost(good), label: `📦 ${Math.min(WR.CRATE_SIZE, room)} × ${good.emoji} ${good.name} on the shelf`, apply() { p.shelf[id] = (p.shelf[id] || 0) + Math.min(WR.CRATE_SIZE, room); } };
      }
      case 'line': {
        const l = p.factory[id] || 0;
        return good && l < WR.FACTORY_MAX && { cost: WR.factoryCost(good, l), level: WR.FACTORY_LEVEL, label: `${good.name} production line Lv ${l + 1}`, apply() { p.factory[id] = l + 1; } };
      }
      case 'custom': {
        const i = Number(id) || 0;
        const sl = WR.CUSTOM_SLOTS[i];
        return sl && i === p.customs.length && { cost: sl.cost, level: sl.level, label: `Kitchen #${i + 1} built! Now design your dish`, apply() {
          const first = (p.name || 'Juragan').split(' ')[0];
          const c = { id: WR.customId(i), name: `${first} ${['Special', 'Spesial', 'Istimewa', 'Mantap', 'Juara', 'Sultan'][i]}`.slice(0, 16), emoji: WR.CUSTOM_EMOJIS.find((e) => !p.customs.some((x) => x.emoji === e)), style: ['snack', 'meal', 'party'][i % 3] };
          p.customs.push(c);
          up.owned[c.id] = true;
          editing = i;
          menuRoom(c.id);
        } };
      }
      case 'furn': {
        const f = WR.FURNITURE.find((x) => x.id === id);
        const owned = (p.furniture || {})[id] || 0;
        return f && owned < f.max && { cost: f.cost, level: f.level, label: `${f.emoji} ${f.name} is in your warung! Move it with 🛠️ Arrange`, apply() { (p.furniture = p.furniture || {})[id] = owned + 1; WR.Decor.autoPlace(p, id); } };
      }
      case 'house': {
        const i = Number(id);
        const h = WR.HOUSES[i];
        return h && i === p.house + 1 && { cost: h.cost, level: h.level, label: `Welcome home: ${h.icon} ${h.name}`, big: true, apply() { p.house = i; } };
      }
      default: return null;
    }
  }
  function buy(key) {
    const o = offer(key);
    if (!o) return;
    if (me().level < (o.level || 1)) { sfx.nope(); toast(`Reach level ${o.level} first`, 'bad'); return; }
    if (me().coins < o.cost) { sfx.nope(); toast(`Need 🪙${o.cost - me().coins} more coins`, 'bad'); return; }
    me().coins -= o.cost;
    o.apply();
    WR.Save.save();
    sfx.buy();
    if (o.big) WR.Sparks.confetti(80);
    toast('✔ ' + o.label, 'good');
    bought = key.split(':')[1];
    WR.UI.redraw();
    bought = '';
  }

  /** A new product goes on the menu if a stove is free; otherwise it waits off the menu. */
  function menuRoom(id) {
    const p = me();
    p.menuOff = p.menuOff || {};
    const on = WR.allProducts(p).filter((x) => p.upgrades.owned[x.id] && !p.menuOff[x.id] && x.id !== id).length;
    if (on >= WR.MAX_STATIONS) {
      p.menuOff[id] = true;
      setTimeout(() => toast(`Your kitchen is full (${WR.MAX_STATIONS} stoves). Swap it onto the menu at the 🖥️ Computer.`), 2900);
    } else delete p.menuOff[id];
  }
  function toggleMenu(id) {
    const p = me();
    p.menuOff = p.menuOff || {};
    const on = WR.allProducts(p).filter((x) => p.upgrades.owned[x.id] && !p.menuOff[x.id]).length;
    if (p.menuOff[id]) {
      if (on >= WR.MAX_STATIONS) { sfx.nope(); toast(`Only ${WR.MAX_STATIONS} stoves fit. Take something else off the menu first.`, 'bad'); return; }
      delete p.menuOff[id];
    } else {
      if (on <= 1) { sfx.nope(); toast('You need at least one food on the menu!', 'bad'); return; }
      p.menuOff[id] = true;
    }
    sfx.click();
    WR.Save.save();
    WR.UI.redraw();
  }

  /** How many things you could do on each shopping page, for the badges. */
  function todo() {
    const p = me();
    const up = p.upgrades;
    const can = (x) => p.level >= (x.level || 1) && p.coins >= x.cost;
    const slot = WR.CUSTOM_SLOTS[p.customs.length];
    const house = WR.HOUSES[p.house + 1];
    return {
      'screen-shop': WR.PRODUCTS.filter((x) => !up.owned[x.id] && can(x)).length + WR.GLOBAL_UPGRADES.filter((u) => { const l = up.g[u.id] || 0; return l < u.costs.length && can({ level: u.level, cost: u.costs[l] }); }).length,
      'screen-shelf': WR.SHELF.filter((x) => up.owned[x.id] && !(p.shelf[x.id] > 0)).length,
      'screen-factory': slot && can(slot) ? 1 : 0,
      'screen-house': house && can(house) ? 1 : 0,
    };
  }

  function bind() {
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-buy]'); if (b) buy(b.dataset.buy); });
    $('#screen-shop').addEventListener('click', (e) => { const b = e.target.closest('[data-menu]'); if (b) toggleMenu(b.dataset.menu); });
    $('#screen-factory').addEventListener('click', (e) => {
      const ed = e.target.closest('[data-edit]');
      const em = e.target.closest('[data-cemoji]');
      const st = e.target.closest('[data-style]');
      const c = me().customs[editing];
      if (ed) editing = Number(ed.dataset.edit);
      else if (em && c) c.emoji = em.dataset.cemoji;
      else if (st && c) c.style = st.dataset.style;
      else return;
      sfx.click();
      WR.Save.save();
      WR.UI.redraw();
    });
    $('#screen-factory').addEventListener('input', (e) => {
      const c = me().customs[editing];
      if (e.target.id !== 'custom-name' || !c) return;
      c.name = WR.UI.cleanName(e.target.value);
      $(`.dish-slot[data-edit="${editing}"] b`).textContent = c.name || 'Signature Dish';
      WR.Save.save();
    });
    $('#btn-arrange').addEventListener('click', arrange);
    $('#area-arrange').addEventListener('click', arrange);
  }

  WR.Shop = { bind, todo, arrange, buy };
})();
