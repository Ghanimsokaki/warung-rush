// The night street behind your customers, and the front of your warung on the home screen.
(function () {
  const INK = WR.ART_INK;
  const P = (d, f, o = '') => `<path d="${d}" fill="${f}" ${o}/>`;
  const R = (x, y, w, h, f, r = 0, o = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${o}/>`;
  const C = (x, y, r, f, o = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${o}/>`;
  const LINE = `stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"`;
  const BULBS = ['#ffe27a', '#ff8f7a', '#8fe3c0', '#9bd4ff'];

  function skyline() {
    const h = [70, 104, 84, 130, 96, 62, 116, 88, 140, 76, 108, 92, 66, 122, 86];
    return h.map((v, i) => {
      const x = i * 55 - 6;
      const win = [];
      for (let a = 0; a < 3; a++) for (let b = 0; b < Math.floor(v / 22); b++) if ((i * 7 + a * 3 + b * 5) % 4 < 2) win.push(R(x + 9 + a * 14, 204 - v + b * 20 + 9, 6, 8, '#ffd98a', 1, 'opacity=".55"'));
      return R(x, 200 - v, 50, v + 40, i % 2 ? '#373a7d' : '#31336f') + win.join('');
    }).join('');
  }
  function house(x, w, wall, roof, lit) {
    return P(`M${x - 12} 176 ${x + w * 0.24} 136H${x + w * 0.76}L${x + w + 12} 176Z`, roof) + P(`M${x - 12} 176h${w + 24}l-3 7H${x - 9}Z`, 'rgba(0,0,0,.25)') + R(x, 182, w, 60, wall)
      + R(x + 10, 194, 20, 20, lit, 2) + R(x + w - 32, 194, 20, 20, lit, 2) + R(x + w / 2 - 10, 198, 20, 44, '#5a3346', 2) + P(`M${x + 20} 194v20M${x + 10} 204h20M${x + w - 22} 194v20M${x + w - 32} 204h20`, 'none', 'stroke="rgba(60,30,50,.5)" stroke-width="2"');
  }
  const tree = (x, s) => `<g transform="translate(${x} 240) scale(${s})">${R(-5, -50, 10, 52, '#5a3a3f', 3)}${C(0, -74, 30, '#2c6b57')}${C(-22, -58, 21, '#286150')}${C(22, -58, 22, '#327660')}${C(-4, -84, 14, '#3b8a6e')}</g>`;
  function lights(y, n, w, sag) {
    let d = `M0 ${y}`;
    let dots = '';
    const step = w / n;
    for (let i = 0; i < n; i++) {
      d += `q${step / 2} ${sag} ${step} 0`;
      for (const t of [0.25, 0.5, 0.75]) {
        const bx = (i + t) * step;
        const by = y + sag * 2 * t * (1 - t);
        const c = BULBS[(i * 3 + t * 4) % 4 | 0];
        dots += `<g class="bulb" style="--d:${((i + t) * 0.37 % 2).toFixed(2)}s">${C(bx, by + 5, 11, c, 'opacity=".25"')}${C(bx, by + 5, 4.5, c)}</g>`;
      }
    }
    return P(d, 'none', 'stroke="#1b1a3d" stroke-width="2.500"') + dots;
  }

  /** The street. Customers sit in front of it. */
  function street() {
    return `<svg class="scene" viewBox="0 0 800 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2160"/><stop offset=".55" stop-color="#5a3f8f"/><stop offset="1" stop-color="#f08a5d"/></linearGradient></defs>
      <rect width="800" height="240" fill="url(#sky)"/>
      <g fill="#fff" opacity=".7">${[[60, 30], [140, 60], [230, 24], [330, 50], [470, 30], [560, 66], [690, 36], [750, 74], [400, 78], [280, 84]].map(([x, y], i) => C(x, y, i % 3 ? 1.4 : 2.1, '#fff')).join('')}</g>
      ${C(650, 58, 26, '#fff2c2')}${C(640, 52, 24, '#3a3580', 'opacity=".9"')}
      <g opacity=".85">${skyline()}</g>
      ${house(30, 96, '#d97f5f', '#8c3b46', '#ffe08a')}${house(168, 84, '#5f9f95', '#3f5470', '#ffd06a')}${house(300, 100, '#e0a95b', '#9a4a3e', '#ffe9a6')}${house(452, 86, '#b9698f', '#5c3566', '#ffd06a')}${house(590, 104, '#6f8fc9', '#3d4580', '#ffe08a')}${house(728, 90, '#d97f5f', '#8c3b46', '#ffe08a')}
      ${tree(146, 0.9)}${tree(424, 1.05)}${tree(570, 0.8)}${tree(714, 0.95)}
      ${R(0, 236, 800, 8, '#8d86a8')}${R(0, 243, 800, 50, '#3d3a5c')}
      <g fill="#f5e6b0" opacity=".8">${Array.from({ length: 14 }, (_, i) => R(i * 60 + 8, 266, 32, 4, '#f5e6b0', 2)).join('')}</g>
      ${Array.from({ length: 21 }, (_, i) => R(i * 40, 290, 40, 7, i % 2 ? '#fff' : '#d9473d')).join('')}
      ${R(0, 297, 800, 30, '#7a7396')}
    </svg>`;
  }

  /** The front of your warung, for the home screen. */
  function front({ name, chef, house: home, open }) {
    const label = WR.Art.esc((name || 'Rush').toUpperCase());
    const size = Math.min(34, Math.round(330 / Math.max(6, label.length)));
    const inset = (svg, x, y, w, h) => svg.replace('<svg ', `<svg x="${x}" y="${y}" width="${w}" height="${h}" `);
    const icon = (e, x, y, s) => `<svg x="${x}" y="${y}" width="${s}" height="${s}" viewBox="0 0 64 64"><g ${LINE}>${WR.ICONS[e] || ''}</g></svg>`;
    const stool = (x, c) => `<g ${LINE}>${P(`M${x - 13} 396l5-34h18l5 34`, 'none', 'stroke-width="5"')}${R(x - 18, 354, 38, 10, c, 4)}</g>`;
    return `<svg class="front ${open ? 'is-open' : ''}" viewBox="0 -64 430 494" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="sky2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2160"/><stop offset=".6" stop-color="#5a3f8f"/><stop offset="1" stop-color="#f08a5d"/></linearGradient>
      <radialGradient id="glow"><stop offset="0" stop-color="#ffe9a0" stop-opacity=".95"/><stop offset="1" stop-color="#ffb84d" stop-opacity="0"/></radialGradient></defs>
      <rect x="-400" y="-400" width="1230" height="760" fill="url(#sky2)"/>
      <g fill="#fff" opacity=".75">${[[30, 40], [90, 16], [160, 50], [250, 20], [330, 60], [400, 24], [-60, 30], [480, 50], [-130, 70], [540, 20]].map(([x, y], i) => C(x, y, i % 3 ? 1.5 : 2.3, '#fff')).join('')}</g>
      ${C(352, 44, 22, '#fff2c2')}${C(343, 39, 20, '#2b2a70')}
      <g transform="translate(-180 96)" opacity=".8">${skyline()}</g>
      <rect x="-400" y="330" width="1230" height="300" fill="#4a4468"/><rect x="-400" y="330" width="1230" height="10" fill="#8d86a8"/>
      <ellipse cx="215" cy="405" rx="215" ry="26" fill="#37325a"/>
      <g transform="translate(-26 168)">${icon(home || '⛺', 0, 0, 150)}</g>
      <g transform="translate(330 214)">${icon('🌴', 0, 0, 130)}</g>
      <circle cx="215" cy="235" r="190" fill="url(#glow)" opacity=".55"/>
      <g ${LINE}>
        ${R(50, 140, 10, 250, '#b8733a', 3)}${R(370, 140, 10, 250, '#b8733a', 3)}
        ${R(58, 148, 314, 150, '#ffe3ad')}
        <g stroke="none">${Array.from({ length: 9 }, (_, i) => R(60 + i * 36, 148, 2, 150, 'rgba(184,115,58,.35)')).join('')}</g>
        ${R(74, 218, 78, 8, '#b8733a', 2)}${R(284, 218, 76, 8, '#b8733a', 2)}
      </g>
      ${icon('🍘', 76, 184, 34)}${icon('🧃', 112, 184, 34)}${icon('🍌', 288, 184, 34)}${icon('🍞', 324, 184, 34)}
      <g class="front-chef">${inset(chef, 158, 168, 114, 180)}</g>
      <g ${LINE}>
        ${R(44, 292, 342, 18, '#e0a25a', 5)}${R(54, 308, 322, 74, '#c97b3d', 3)}
        <g stroke="none">${R(56, 310, 318, 10, 'rgba(43,27,51,.18)')}${Array.from({ length: 7 }, (_, i) => R(98 + i * 46, 312, 2.5, 68, 'rgba(43,27,51,.22)')).join('')}</g>
      </g>
      ${icon('🧋', 84, 252, 44)}${icon('🍤', 124, 254, 42)}${icon('🍜', 268, 252, 44)}${icon('🫙', 314, 252, 42)}
      ${stool(96, '#e4312b')}${stool(174, '#1d62c9')}${stool(256, '#e4312b')}${stool(334, '#1d62c9')}
      <g ${LINE}>${P('M62 92h306l30 58c-4 17-34 17-38 0-4 17-34 17-38 0-4 17-34 17-38 0-4 17-32 17-36 0-4 17-32 17-36 0-4 17-32 17-36 0-4 17-34 17-38 0-4 17-34 17-38 0-4 17-34 17-38 0Z', '#1d62c9')}</g>
      <g clip-path="inset(0)">${P('M96 94h32l-20 56c-4 16-34 16-38 0ZM162 94h32l-10 56c-4 16-32 16-36 0ZM228 94h32l2 56c-4 16-32 16-36 0ZM294 94h32l20 56c-4 16-34 16-38 0Z', '#fffdf6')}</g>
      <g ${LINE}>${P('M62 92h306l30 58c-4 17-34 17-38 0-4 17-34 17-38 0-4 17-34 17-38 0-4 17-32 17-36 0-4 17-32 17-36 0-4 17-32 17-36 0-4 17-34 17-38 0-4 17-34 17-38 0-4 17-34 17-38 0Z', 'none')}
        ${P('M88 34v58M342 34v58', 'none', 'stroke-width="4"')}
        ${R(54, 22, 322, 68, '#fffdf6', 6)}</g>
      <rect x="60" y="28" width="310" height="56" rx="4" fill="none" stroke="#e4312b" stroke-width="4"/>
      <text x="215" y="44" text-anchor="middle" font-family="Lilita One,sans-serif" font-size="13" letter-spacing="6" fill="#1f9d63">WARUNG</text>
      <text x="215" y="${62 + size * 0.34}" text-anchor="middle" font-family="Lilita One,sans-serif" font-size="${size}" fill="#e4312b" stroke="#ffd21f" stroke-width="5" paint-order="stroke" stroke-linejoin="round">${label}</text>
      <g class="lamp">${C(140, 168, 26, 'url(#glow)')}${C(290, 168, 26, 'url(#glow)')}</g>
      <g ${LINE}>${P('M140 152v8M290 152v8', 'none')}${C(140, 168, 8, '#ffe9a0')}${C(290, 168, 8, '#ffe9a0')}</g>
      <g transform="translate(-10 0) scale(1.05 1)">${lights(6, 6, 430, 30)}</g>
    </svg>`;
  }

  WR.Scene = { street, front, lights };
})();
