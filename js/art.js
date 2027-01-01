// Draws the game's pictures: food and icons (js/icons.js), people with live expressions, and your
// chef. Saves, the leaderboard and online rooms only ever hold emoji, and every emoji that shows up
// on the page is swapped for its picture here. One without a picture simply stays an emoji.
(function () {
  const INK = WR.ART_INK;
  const LINE = `stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"`;
  const SKIN = { '🏻': ['#ffe3c8', '#f5bf9d'], '🏼': ['#f8d2a8', '#e9ab7c'], '🏽': ['#e2a878', '#c98556'], '🏾': ['#b67a4d', '#955a32'], '🏿': ['#7f5233', '#5f3a22'] };
  const PLAIN = ['#f0bd8a', '#d99562'];

  const bare = (e) => e.replace(/[\u{1F3FB}-\u{1F3FF}\uFE0F]/gu, '');
  const hash = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };
  const P = (d, f, o = '') => `<path d="${d}" fill="${f || 'none'}" ${o}/>`;
  const C = (x, y, r, f, o = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${o}/>`;
  const E = (x, y, a, b, f, o = '') => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}" ${o}/>`;
  const R = (x, y, w, h, r, f, o = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${o}/>`;
  const N = (...x) => `<g stroke="none">${x.join('')}</g>`;
  const L = (d, s = INK, w = 2.6) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}"/>`;

  // ------------------------------------------------------------------ people
  // Head: centre 50,46, about 46 wide and 48 high. Shoulders start at y 78. ViewBox 0 0 100 108.
  const HAIR = {
    // [behind the head, in front of it]
    bald: () => ['', ''],
    short: (c) => ['', P('M26 44c-3-20 9-27 24-27s27 7 24 27c-3-7-5-11-9-14-9 4-21 4-31 0-4 3-6 7-8 14Z', c)],
    spiky: (c) => ['', P('M25 42c-4-9 0-15 2-18l7 3 3-12 9 7 8-9 5 9 10-4-1 9 8 2-3 13c-3-6-5-9-9-11-9 3-20 3-30 0-4 2-7 5-9 11Z', c)],
    side: (c) => ['', P('M25 46c-3-22 10-30 26-29 15 0 27 8 24 28-2-6-4-10-8-12-12 1-22-2-30-8-3 7-8 12-12 21Z', c)],
    curly: (c) => [P('M26 52c-9-2-10-12-5-17-3-9 5-15 11-15 3-8 14-9 19-5 8-4 17 0 19 7 8 1 12 10 8 16 5 6 1 14-5 14Z', c), P('M28 38c-2-6 2-9 6-9 3-5 9-5 12-2 4-4 11-3 13 1 5-1 10 3 10 9-4-3-8-4-12-2-8-3-20-2-29 3Z', c)],
    long: (c) => [P('M24 46c-3-24 12-30 26-30s29 6 26 30l3 36H21Z', c), P('M26 46c-1-16 8-25 24-25s25 9 24 25c-4-10-9-14-15-17-6 7-24 7-33 17Z', c)],
    bob: (c) => [P('M23 62c-6-34 8-46 27-46s33 12 27 46c-6 4-48 4-54 0Z', c), P('M26 46c0-13 7-23 24-23s24 10 24 23c-6-9-14-12-24-12s-18 3-24 12Z', c)],
    pony: (c) => [P('M68 24c18-6 24 10 18 24-2 8-8 12-10 20-7-10 2-22-6-30Z', c), P('M26 45c-3-21 9-28 24-28s27 7 24 28c-4-9-8-13-14-15-8 5-26 5-34 15Z', c)],
    bun: (c) => [C(50, 13, 11, c), P('M26 44c-3-20 9-27 24-27s27 7 24 27c-4-8-10-13-24-13s-20 5-24 13Z', c)],
    big: (c) => [P('M18 56C6 30 22 8 50 8s44 22 32 48c-2 10-62 10-64 0Z', c), P('M26 46c-2-18 8-26 24-26s26 8 24 26c-6-12-14-13-24-10-10-3-18-2-24 10Z', c)],
    sides: (c) => [P('M25 54c-6-4-5-16 0-20 2 6 3 14 2 20ZM75 54c6-4 5-16 0-20-2 6-3 14-2 20Z', c), ''],
  };
  const HATS = {
    hardhat: P('M24 34c0-17 11-24 26-24s26 7 26 24Z', '#ffc91f') + P('M18 34h64c2 0 3 6 0 6H18c-3 0-2-6 0-6Z', '#ffdd66') + R(45, 8, 10, 26, 3, '#ffdd66'),
    police: P('M24 30c-6-10 4-20 26-20s32 10 26 20c-8 4-44 4-52 0Z', '#25406f') + P('M25 30h50l3 8c-14 5-42 5-56 0Z', '#1a2c4e') + P('M50 14l3 5 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1Z', '#ffc91f', 'stroke-width="1.6"'),
    grad: P('M50 8 88 22 50 37 12 22Z', '#2f3a63') + P('M28 29v9c12 6 32 6 44 0v-9L50 37Z', '#3f4d80') + L('M82 24v16', '#ffc91f', 3) + C(82, 42, 3.5, '#ffc91f'),
    toque: P('M30 34V24c-14-4-8-22 6-18 4-9 24-9 28 0 14-4 20 14 6 18v10Z', '#fff') + R(29, 29, 42, 9, 3, '#e9eef4'),
    helmet: P('M21 50c-4-28 9-40 29-40s33 12 29 40l-6 2c0-12-4-19-8-21H35c-4 2-8 9-8 21Z', '#1f9d63') + N(P('M30 20c5-5 12-7 20-7', 'none', 'stroke="rgba(255,255,255,.5)" stroke-width="5" stroke-linecap="round"')) + R(40, 12, 20, 6, 3, '#fff'),
    fire: P('M24 34c-2-16 10-25 26-25s28 9 26 25Z', '#e4312b') + P('M15 36c8-6 62-6 70 0 1 5-8 6-35 6s-36-1-35-6Z', '#c3231e') + P('M42 32V17c5-3 11-3 16 0v15Z', '#ffc91f') + R(47, 5, 6, 12, 2, '#ffc91f'),
    caping: P('M50 4c10 12 24 20 42 30-18 9-66 9-84 0C26 24 40 16 50 4Z', '#e0b15f') + L('M50 6v30M36 19l-8 18M64 19l8 18M24 27c16 5 36 5 52 0', '#b0803a', 1.8),
    peci: P('M27 33 29 11c12-4 30-4 42 0l2 22c-13-5-33-5-46 0Z', '#2a2640') + N(P('M32 15c3-1 6-2 9-2l-1 13c-3 0-6 1-9 2Z', 'rgba(255,255,255,.14)')),
    turban: P('M23 38c-6-20 10-30 27-30s33 10 27 30c-6-6-14-10-27-10s-21 4-27 10Z', '#ff8a1f') + L('M30 20c12-4 28-2 42 12M38 11c12 2 24 7 34 15', '#c9600f', 2) + C(50, 24, 4, '#e4312b'),
    beret: P('M22 30c-4-16 14-22 30-20 20 2 30 12 24 20-10 6-44 6-54 0Z', '#e4312b') + L('M50 10l2-6', INK, 4),
    crownp: P('M28 30 24 9l13 9 13-14 13 14 13-9-4 21Z', '#ffc91f') + C(50, 23, 3.5, '#e4312b'),
    wizard: P('M50-6c8 14 14 26 22 38H26c8-10 18-22 24-38Z', '#6b3fd1') + P('M14 34c10-8 62-8 72 0 0 6-72 6-72 0Z', '#8b5cf6') + P('M50 12l2 4 5 1-4 3 1 5-4-3-5 3 1-5-3-3 5-1Z', '#ffd21f', 'stroke-width="1.4"'),
    santa: P('M26 32C26 12 44 4 60 6c14 2 22 12 24 26-8-6-12-8-14-10l2 10Z', '#e4312b') + R(23, 28, 54, 10, 5, '#fff') + C(84, 33, 6, '#fff'),
    cap: P('M25 36C23 18 34 10 50 10s27 8 25 26Z', '#1d62c9') + P('M46 34c14-5 32-3 38 5-10 5-28 3-38-5Z', '#5b9bff') + C(50, 10, 3, '#ffd21f'),
    sunhat: P('M28 32c0-16 8-24 22-24s22 8 22 24Z', '#ffe9ae') + E(50, 33, 42, 9, '#ffdf8a') + P('M28 31c8 4 36 4 44 0v-6c-10 4-34 4-44 0Z', '#e4312b'),
    tophat: P('M31 30 29-4c10-4 32-4 42 0l-2 34Z', '#3f3858') + P('M30.500 24c10 4 29 4 39 0v6H31Z', '#e4312b') + E(50, 31, 34, 7, '#2f2a42'),
    headphones: L('M24 46c-4-44 56-44 52 0', INK, 7.500) + L('M24 46c-4-44 56-44 52 0', '#8b5cf6', 3.500) + R(17, 41, 11, 17, 5, '#8b5cf6') + R(72, 41, 11, 17, 5, '#8b5cf6'),
    bandana: P('M26 36c0-14 10-20 24-20s24 6 24 20c-12-5-36-5-48 0Z', '#e4312b') + N(C(38, 27, 2, '#fff'), C(50, 23, 2, '#fff'), C(62, 27, 2, '#fff'), C(44, 32, 1.600, '#fff'), C(57, 32, 1.600, '#fff')) + P('M74 32l11-5-2 9 5 5-13-3Z', '#e4312b'),
  };
  const batik = (c) => N(...[[28, 88], [40, 96], [60, 96], [72, 88], [22, 100], [78, 100], [34, 102], [66, 102]].map(([x, y]) => P(`M${x} ${y - 4}c4 1 4 7 0 8-4-1-4-7 0-8Z`, c)));
  const body = (f) => P('M14 108c-1-20 6-30 22-33 9 6 19 6 28 0 16 3 23 13 22 33Z', f);
  const TOPS = {
    tee: (c) => body(c) + L('M36 76c8 8 20 8 28 0', INK, 2.200),
    batik: (c, d) => body(c) + batik(d || '#ffd98c') + P('M38 75l12 13 12-13 5 4-13 17h-8L33 79Z', '#fff') + L('M50 92v16', INK, 2),
    school: () => body('#fff') + P('M37 75l13 12 13-12 5 5-15 13h-6L32 80Z', '#fff') + P('M46 86h8l3 20h-14Z', '#e4312b'),
    suit: (c) => body(c) + P('M38 75h24l-9 33h-6Z', '#fff') + P('M46 82h8l-2 5 4 21H44l4-21Z', '#e4312b') + L('M38 75l9 33M62 75l-9 33', INK, 2.200),
    vest: () => body('#1d62c9') + P('M30 77l8 31H18c0-16 3-25 12-31ZM70 77l-8 31h20c0-16-3-25-12-31Z', '#ff8a1f') + N(P('M17 95h18l2 6H16ZM83 95H65l-2 6h21Z', '#fff3a8')),
    uniform: (c) => body(c) + P('M37 75l13 12 13-12 5 5-16 12h-4L32 80Z', c) + L('M50 92v16', INK, 2) + P('M28 92l2.500 4 5 .7-3.700 3.300 1 5-4.800-2.500-4.600 2.500.9-5-3.700-3.300 5-.7Z', '#ffc91f', 'stroke-width="1.400"') + R(62, 92, 13, 6, 1, '#ffc91f', 'stroke-width="1.600"'),
    coat: () => body('#fff') + P('M39 75h22l-11 20Z', '#4cc4f0') + L('M39 75l11 20 11-20M50 95v13', INK, 2.200) + L('M34 78c0 14 2 20 8 20M42 98a3 3 0 1 0 .1 0', '#3a4568', 2.400),
    overall: () => body('#ffd21f') + P('M32 108V92h36v16ZM34 77l4 16h-6l-3-14ZM66 77l-4 16h6l3-14Z', '#1d62c9'),
    space: () => body('#fff') + R(36, 90, 28, 14, 3, '#cfd6e6') + N(C(43, 97, 2.600, '#e4312b'), C(51, 97, 2.600, '#ffc91f'), C(59, 97, 2.600, '#1f9d63')),
    farmer: () => body('#45a53c') + P('M33 108V93h34v15Z', '#b8733a') + L('M36 76l2 17M64 76l-2 17', '#b8733a', 5),
    chef: () => body('#fff') + P('M37 75l13 9 13-9 2 6-15 10-15-10Z', '#e4312b') + N(C(44, 97, 2.200, INK), C(56, 97, 2.200, INK), C(44, 105, 2.200, INK), C(56, 105, 2.200, INK)),
    kebaya: (c) => body(c) + P('M39 75h22L50 108Z', '#fff1d6') + batik('rgba(255,255,255,.6)') + C(50, 90, 4, '#ffc91f'),
    jacket: (c) => body(c) + P('M42 76h16v32H42Z', '#fff') + N(P('M15 98h22v5H14ZM85 98H63v5h23Z', '#fff')) + L('M42 76v32M58 76v32', INK, 2.200),
    glam: () => body('#ff4f8b') + N(...[[26, 90], [36, 98], [64, 98], [74, 90], [22, 102], [78, 102], [50, 100]].map(([x, y]) => P(`M${x} ${y - 4}l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z`, '#fff'))) + L('M36 76c8 12 20 12 28 0', '#ffc91f', 5),
    bride: () => body('#fff') + N(...[[28, 92], [40, 100], [60, 100], [72, 92]].map(([x, y]) => C(x, y, 2.600, '#ffd1e2'))) + L('M36 77c8 10 20 10 28 0', '#dfe6ef', 4),
    cape: (c) => P('M8 108c0-22 8-32 28-33h28c20 1 28 11 28 33Z', '#e4312b') + P('M28 108c0-20 2-27 10-32 8 5 16 5 24 0 8 5 10 12 10 32Z', c) + P('M50 84l13 7-4 13H41l-4-13Z', '#ffd21f') + P('M53 87l-8 9h5l-2 7 8-9h-5Z', '#e4312b', 'stroke-width="1.400"'),
    gold: () => body('#8b5cf6') + batik('#ffd98c') + [0, 1, 2, 3, 4].map((i) => C(36 + i * 7, 79 + [0, 4, 6, 4, 0][i], 4, '#ffc91f')).join(''),
    fire: () => body('#3a4568') + N(P('M15 92h70l1 6H14Z', '#ffd21f'), P('M46 78h8v30h-8Z', '#ffd21f')) + L('M50 78v30', INK, 2),
  };
  const EXTRA = {
    glasses: C(40, 48, 8, 'rgba(255,255,255,.35)') + C(60, 48, 8, 'rgba(255,255,255,.35)') + L('M48 47h4M32 46l-6-2M68 46l6-2', INK, 2.400),
    shades: P('M30 42h17l-1 8c-1 5-13 5-15 0ZM53 42h17l-1 8c-2 5-14 5-15 0Z', '#2b1b33') + L('M47 43h6', INK, 3) + N(P('M33 44h5l-3 5ZM56 44h5l-3 5Z', 'rgba(255,255,255,.4)')),
    monocle: C(60, 48, 9, 'rgba(255,255,255,.4)') + L('M69 50c4 10 2 18-2 26', '#c98b1c', 2),
    goggles: R(28, 38, 44, 15, 7, '#9be6ff') + L('M50 38v15', INK, 2.400),
    mask: P('M28 42c12-6 32-6 44 0 1 9-4 13-11 12-5 0-7-4-11-4s-6 4-11 4c-7 1-12-3-11-12Z', '#1d62c9') + N(E(40, 47, 5, 5, '#fff'), E(60, 47, 5, 5, '#fff')),
    beard: null, tash: null,
    flower: C(72, 27, 7, '#ff4f8b') + N(C(72, 27, 2.600, '#ffd21f')),
    earrings: C(27, 60, 3, '#ffc91f', 'stroke-width="1.800"') + C(73, 60, 3, '#ffc91f', 'stroke-width="1.800"'),
    jilbab: null,
  };

  /** What a face emoji (without its skin tone) looks like. */
  const ORDINARY = ['#1f9d63', '#1d62c9', '#ff8a1f', '#8b5cf6', '#e4312b', '#19a7b8', '#ff7eb0', '#d9a514'];
  const LOOKS = {
    '🧑': { hair: 'short' }, '👧': { hair: 'pony', top: 'school', kid: 1 }, '👦': { hair: 'side', top: 'school', kid: 1 }, '👨': { hair: 'side' }, '👩': { hair: 'long' }, '🧒': { hair: 'short', top: 'school', kid: 1 },
    '👵': { hair: 'bun', hc: '#d5d9e2', top: 'kebaya', c: '#8b5cf6', extra: ['glasses'], old: 1 }, '👴': { hair: 'sides', hc: '#dfe3ea', top: 'batik', c: '#8b4a22', extra: ['tash'], old: 1 },
    '🧕': { jilbab: 1, top: 'tee' }, '🧔': { hair: 'short', extra: ['beard'] }, '👱‍♀': { hair: 'long', hc: '#f2c14b' },
    '👷': { hat: 'hardhat', top: 'vest' }, '👷‍♂': { hat: 'hardhat', top: 'vest', extra: ['tash'], big: 1 },
    '👮': { hair: 'short', hat: 'police', top: 'uniform', c: '#8b6b3f', extra: ['tash'] }, '👮‍♀': { hair: 'bob', hat: 'police', top: 'uniform', c: '#8b6b3f' },
    '🧑‍🎓': { hair: 'side', hat: 'grad', top: 'tee', c: '#3f4d80' }, '🧑‍💼': { hair: 'side', top: 'suit', c: '#3a4568' }, '👩‍🔧': { hair: 'pony', hat: 'bandana', top: 'overall' }, '👨‍🔧': { hair: 'short', hat: 'cap', top: 'overall' },
    '🧑‍🎤': { hair: 'spiky', hc: '#ff4f8b', top: 'jacket', c: '#2b1b33' }, '👩‍🎤': { hair: 'big', hc: '#8b5cf6', top: 'glam' }, '👩‍⚕': { hair: 'bun', top: 'coat' }, '🧑‍⚕': { hair: 'short', top: 'coat', extra: ['glasses'] },
    '🧑‍🚀': { hair: 'short', top: 'space', bubble: 1 }, '👨‍🌾': { hair: 'short', hat: 'caping', top: 'farmer', extra: ['tash'] }, '👩‍🌾': { hair: 'bob', hat: 'caping', top: 'farmer' },
    '👩‍🍳': { hair: 'bob', hat: 'toque', top: 'chef' }, '👨‍🍳': { hair: 'short', hat: 'toque', top: 'chef', extra: ['tash'] }, '🧑‍🍳': { hair: 'short', hat: 'toque', top: 'chef' }, '🧑‍🎨': { hair: 'bob', hat: 'beret', top: 'tee', c: '#4cc4f0' },
    '👲': { hair: 'short', hat: 'peci', top: 'batik', c: '#1f7a48' }, '👳‍♂': { hat: 'turban', top: 'tee', extra: ['beard'] },
    '👩‍🦱': { hair: 'curly', top: 'tee' }, '👨‍🦱': { hair: 'curly', top: 'batik', c: '#1d62c9' }, '🧑‍🦱': { hair: 'curly' }, '👩‍🦰': { hair: 'long', hc: '#d9592b' }, '👨‍🦳': { hair: 'side', hc: '#dfe3ea', top: 'batik', c: '#b8733a', old: 1 }, '👩‍🦳': { hair: 'bob', hc: '#dfe3ea', top: 'kebaya', c: '#19a7b8', old: 1 },
    '🧑‍🦲': { hair: 'bald' }, '👨‍🦲': { hair: 'bald', extra: ['tash'] }, '👨‍💻': { hair: 'side', hat: 'headphones', extra: ['glasses'] }, '👩‍💻': { hair: 'long', hat: 'headphones' }, '🧑‍🏫': { hair: 'side', top: 'batik', c: '#8b4a22', extra: ['glasses'] }, '🧑‍🔬': { hair: 'spiky', top: 'coat', extra: ['goggles'] },
    '👸': { hair: 'long', hat: 'crownp', top: 'glam', extra: ['earrings'] }, '🤵': { hair: 'side', top: 'suit', c: '#2b1b33' }, '🧙': { hair: 'sides', hc: '#dfe3ea', hat: 'wizard', top: 'tee', c: '#6b3fd1', extra: ['beard'] },
    '🦸': { hair: 'spiky', top: 'cape', c: '#1d62c9', extra: ['mask'], kid: 1 }, '🥷': { ninja: 1, top: 'tee', c: '#2f2a42' }, '🧛': { hair: 'side', hc: '#2b1b33', top: 'suit', c: '#7a1420', fangs: 1 }, '🧑‍🎄': { hair: 'sides', hc: '#fff', hat: 'santa', top: 'tee', c: '#e4312b', extra: ['beard'] },
    '💁‍♀': { hair: 'long', hc: '#7a3b1f', top: 'glam', extra: ['earrings', 'flower'] }, '🧐': { hair: 'side', hc: '#5b5f6b', top: 'suit', c: '#5b2b1e', extra: ['monocle', 'tash'] }, '💃': { hair: 'big', top: 'glam', extra: ['flower', 'earrings'] },
    '🧑‍🚒': { hair: 'short', hat: 'fire', top: 'fire', extra: ['tash'] }, '👰': { hair: 'bun', top: 'bride', veil: 1, extra: ['flower'] },
    // people with their own look: id instead of an emoji
    ojol: { hair: 'short', hat: 'helmet', top: 'jacket', c: '#1f9d63' }, turis: { hair: 'side', hc: '#e9b44c', hat: 'sunhat', top: 'batik', c: '#19a7b8', extra: ['shades'] },
    borong: { hair: 'big', hc: '#3a1f1a', top: 'gold', extra: ['shades', 'earrings'] }, mbok: { hair: 'bun', hc: '#d5d9e2', top: 'kebaya', c: '#1f9d63', extra: ['flower'], old: 1 },
  };
  const OWN = { 'sp:ojol': 'ojol', 'sp:turis': 'turis', 'sp:borong': 'borong' };
  const HAT_EMOJI = { '🧢': 'cap', '👒': 'sunhat', '🎓': 'grad', '🎩': 'tophat', '👑': 'crownp' };
  const ANIMALS = {
    '🐱': { f: '#ffb066', back: P('M27 36 22 8l22 12ZM73 36 78 8 56 20Z', '#ffb066') + N(P('M29 27l-3-12 10 7ZM71 27l3-12-10 7Z', '#ff9ec0')), on: N(P('M44 24h3v8h-3ZM50 22h3v10h-3ZM56 24h3v8h-3Z', '#d9731b')) + L('M24 52H11M24 58l-12 3M76 52h13M76 58l12 3', INK, 1.800) },
    '🐼': { f: '#fff', back: C(28, 24, 10, '#2f2a42') + C(72, 24, 10, '#2f2a42'), on: N(E(39, 48, 8, 9.500, '#2f2a42', 'transform="rotate(20 39 48)"'), E(61, 48, 8, 9.500, '#2f2a42', 'transform="rotate(-20 61 48)"')), eye: '#fff' },
    '🐸': { f: '#6cc35a', back: C(34, 24, 11, '#6cc35a') + C(66, 24, 11, '#6cc35a') + N(C(34, 23, 6, '#fff'), C(66, 23, 6, '#fff')), on: N(E(36, 58, 4, 2.500, '#ff9d7a'), E(64, 58, 4, 2.500, '#ff9d7a')), eyeAt: [34, 66, 23] },
    '🤖': { f: '#b9c6d8', square: 1, back: L('M50 22V8', INK, 4) + C(50, 7, 5, '#e4312b') + R(20, 40, 8, 16, 3, '#8fa0b8') + R(72, 40, 8, 16, 3, '#8fa0b8'), on: R(32, 38, 36, 18, 6, '#2f3a63'), eye: '#7ff0c8' },
    '👽': { f: '#9be08a', alien: 1, back: '', on: '', big: 1 },
  };

  /** Eyes, brows and mouth for each mood. CSS shows the one that matches data-mood. */
  function faceOf(o) {
    const eye = o.eye || INK;
    const [x1, x2, y] = o.eyeAt || [40, 60, 48];
    const big = o.big ? 1.9 : 1;
    const dot = (x, dy = 0) => E(x, y + dy, 3.200 * big, 4.400 * big, eye) + (big > 1 || eye !== INK ? '' : C(x + 1.100, y - 1.500 + dy, 1.100, '#fff'));
    const look = N(`<g class="eyes">${dot(x1)}${dot(x2)}</g>`);
    const brow = (d) => L(d, o.brow || INK, 2.600);
    const mouthY = o.mouthY || 59;
    const old = o.old ? L('M31 54l-4 2M69 54l4 2', 'rgba(43,27,51,.35)', 1.800) : '';
    const my = (d) => `<g transform="translate(0 ${mouthY - 59})">${d}</g>`;
    return old
      + `<g class="m m-ok">${look}${o.noBrow ? '' : brow(`M${x1 - 5} ${y - 9}c3-2 7-2 9 0M${x2 - 4} ${y - 9}c3-2 7-2 9 0`)}${my(L('M43 58c4 5 10 5 14 0', INK, 2.800) + (o.fangs ? N(P('M45 60l1.500 4 1.500-3ZM52 61l1.500 3 1.500-4Z', '#fff')) : ''))}</g>`
      + `<g class="m m-meh">${look}${o.noBrow ? '' : brow(`M${x1 - 5} ${y - 8}h9M${x2 - 4} ${y - 9}l9-2`)}${my(L('M44 61h12', INK, 2.800))}</g>`
      + `<g class="m m-bad">${look}${brow(`M${x1 - 6} ${y - 11}l10 5M${x2 + 6} ${y - 11}l-10 5`)}${my(L('M43 64c4-5 10-5 14 0', INK, 2.800))}${N(E(33, 57, 5, 3, 'rgba(228,49,43,.45)'), E(67, 57, 5, 3, 'rgba(228,49,43,.45)'))}</g>`
      + `<g class="m m-joy">${L(`M${x1 - 5} ${y + 1}c2-6 8-6 10 0M${x2 - 5} ${y + 1}c2-6 8-6 10 0`, eye === INK ? INK : eye, 3)}${my(P('M41 56h18c-1 9-5 11-9 11s-8-2-9-11Z', '#8b2a2a', 'stroke-width="2.200"') + N(E(50, 64, 4, 2.400, '#ff8a8a')))}</g>`;
  }

  /** Head and shoulders, without the <svg>. hat: one of your character's hats (an emoji). noTop: head only. */
  function bust(emoji, o = {}) {
    const tone = (emoji.match(/[\u{1F3FB}-\u{1F3FF}]/u) || [])[0];
    const [skin, shade] = SKIN[tone] || PLAIN;
    const key = o.look || bare(emoji);
    const h = hash(emoji + (o.seed || ''));
    const an = ANIMALS[bare(emoji)];
    const extraHat = HAT_EMOJI[o.hat] ? HATS[HAT_EMOJI[o.hat]] : '';
    const shirt = o.shirt || ORDINARY[h % ORDINARY.length];
    if (an) {
      const head = an.square ? R(26, 22, 48, 46, 10, an.f) : an.alien ? P('M50 16c22 0 28 16 24 30-3 12-14 26-24 26S29 58 26 46c-4-14 2-30 24-30Z', an.f) : P('M50 20c16 0 26 11 26 26 0 16-11 25-26 25s-26-9-26-25c0-15 10-26 26-26Z', an.f);
      return (o.noTop ? '' : TOPS.tee(shirt)) + an.back + head + an.on + faceOf({ noBrow: 1, ...an }) + (bare(emoji) === '🐱' ? N(P('M47 54h6l-3 3.500Z', '#ff4f8b')) : '') + extraHat;
    }
    const k = LOOKS[key] || LOOKS['🧑'];
    const hairC = k.hc || (k.old ? '#dfe3ea' : ['#2b1b33', '#3a2418', '#4b2e1d'][h % 3]);
    const [back, front] = (HAIR[k.hair] || HAIR.bald)(hairC);
    const top = (TOPS[k.top] || (h % 3 === 0 ? TOPS.batik : TOPS.tee))(k.c || shirt, ['#ffd98c', '#ffffffb0', '#ffb08f'][h % 3]);
    const scarf = ORDINARY[(h >> 3) % ORDINARY.length];
    const head = P('M27 42c0-16 9-24 23-24s23 8 23 24c0 18-8 29-23 29S27 60 27 42Z', skin);
    const ears = k.jilbab || k.ninja ? '' : E(26.500, 48, 4.500, 6.500, skin) + E(73.500, 48, 4.500, 6.500, skin);
    const neck = P('M42 64h16v12c-5 5-11 5-16 0Z', shade);
    const cheeks = N(E(33, 56, 4.500, 2.800, 'rgba(240,90,80,.28)'), E(67, 56, 4.500, 2.800, 'rgba(240,90,80,.28)'));
    const beard = (k.extra || []).includes('beard') ? P('M27 46c0 20 8 30 23 30s23-10 23-30c-3 8-8 9-12 8-6-3-16-3-22 0-4 1-9 0-12-8Z', hairC) : '';
    const tash = (k.extra || []).includes('tash') ? P('M50 54c5-3 13-1 15 4-5 1-10 1-15-2-5 3-10 3-15 2 2-5 10-7 15-4Z', k.old ? '#dfe3ea' : hairC, 'stroke-width="1.800"') : '';
    const face = faceOf({ old: k.old, fangs: k.fangs, mouthY: tash ? 62 : 59, brow: k.old ? '#9aa1ad' : INK, eye: INK, noBrow: k.ninja || (k.extra || []).some((x) => x === 'shades' || x === 'goggles' || x === 'mask') });
    const extras = (k.extra || []).map((x) => EXTRA[x] || '').join('');
    let out = (k.veil ? P('M18 30C22 6 78 6 82 30c4 26 6 50 8 78H10c2-28 4-52 8-78Z', 'rgba(255,255,255,.8)') : '') + back;
    if (k.jilbab) out += P('M20 52C16 22 32 10 50 10s34 12 30 42c0 14 6 26 8 34-12 12-64 12-76 0 2-8 8-20 8-34Z', scarf);
    out += (o.noTop ? '' : top) + (k.jilbab ? '' : neck) + ears + head + cheeks;
    if (beard) out += beard;
    out += face + tash;
    if (k.jilbab) out += P('M29 42c0-14 8-20 21-20s21 6 21 20c0 16-8 27-21 27S29 58 29 42Z', 'none', `stroke="${scarf}" stroke-width="8"`) + P('M26 42c0-16 9-24 24-24s24 8 24 24c0 18-9 31-24 31S26 60 26 42ZM32.500 42c0 15 7 23 17.500 23s17.500-8 17.500-23c0-11-6-16-17.500-16S32.500 31 32.500 42Z', 'none') + P('M30 66c8 12 32 12 40 0l8 18c-14 10-42 10-56 0Z', scarf);
    if (k.ninja) out += P('M26 42c0-18 9-26 24-26s24 8 24 26c-14-5-34-5-48 0ZM27 54c10 3 36 3 46 0-2 12-10 20-23 20s-21-8-23-20Z', '#3a3456') + P('M26 36c14-4 34-4 48 0v6c-14-5-34-5-48 0Z', '#e4312b');
    out += (k.ninja || k.jilbab ? '' : k.hat === 'toque' || k.hat ? '' : front);
    if (k.hat && !extraHat) out += (k.hair && k.hair !== 'sides' && k.hat !== 'headphones' ? '' : front) + HATS[k.hat];
    out += extras + extraHat;
    if (k.bubble) out += C(50, 44, 35, 'rgba(190,235,255,.35)') + L('M28 28c4-7 9-11 16-13', '#fff', 4);
    return out;
  }

  const isPerson = (e) => { const b = bare(e); return !!(LOOKS[b] || ANIMALS[b]); };

  /** A customer, friend or portrait. o: { mood, look (a special's id), shirt, hat, head: crop to the head, cls } */
  function person(emoji, o = {}) {
    const look = o.look && (OWN['sp:' + o.look] || (LOOKS[o.look] ? o.look : null));
    return `<svg class="person ${o.cls || ''}" viewBox="${o.head ? '10 -4 80 84' : '0 -8 100 116'}" data-mood="${o.mood || 'ok'}" aria-hidden="true"><g ${LINE}>${bust(emoji, { ...o, look })}</g></svg>`;
  }

  /** Your chef, standing: head, apron, arms and legs (the legs walk with CSS). */
  function chef(ch = {}) {
    const face = ch.face || '🧑🏽';
    const tone = (face.match(/[\u{1F3FB}-\u{1F3FF}]/u) || [])[0];
    const an = ANIMALS[bare(face)];
    const skin = an ? an.f : (SKIN[tone] || PLAIN)[0];
    const apron = /^#[0-9a-f]{3,8}$/i.test(ch.apron || '') ? ch.apron : '#e63946';
    const k = LOOKS[bare(face)] || {};
    return `<svg class="chef-svg" viewBox="-4 -12 108 172" aria-hidden="true"><g ${LINE}>
      <g class="leg l">${P('M37 124h11v22H37Z', '#3a4568')}${P('M33 145h16v9H29c0-5 1-8 4-9Z', '#fff')}</g>
      <g class="leg r">${P('M52 124h11v22H52Z', '#3a4568')}${P('M51 145h16c3 1 4 4 4 9H51Z', '#fff')}</g>
      <g class="bodyup">
      <g class="arm l">${P('M27 84c-9 4-13 16-12 27l10 1c0-9 2-15 8-19Z', '#fff')}${C(20, 114, 6.500, skin)}</g>
      ${P('M29 130c-2-26-2-44 4-50 8-5 26-5 34 0 6 6 6 24 4 50Z', '#fff')}
      ${k.jilbab ? '' : P('M43 66h14v12c-4 4-10 4-14 0Z', (SKIN[tone] || PLAIN)[1])}
      ${P('M36 84h28l6 20v25H30v-25Z', apron)}${L('M36 84l4-7M64 84l-4-7', apron, 5)}${P('M41 106h18v12H41Z', 'rgba(255,255,255,.28)', 'stroke-width="2"')}
      <g class="arm r">${P('M73 84c9 4 13 16 12 27l-10 1c0-9-2-15-8-19Z', '#fff')}${C(80, 114, 6.500, skin)}</g>
      ${bust(face, { hat: ch.hat, noTop: true })}
      </g></g></svg>`;
  }

  // ------------------------------------------------------------------ icons
  // Each picture goes into the page once; copies point at it with <use>.
  const ids = new Map();
  let bank = null;
  function symbol(key, svg) {
    if (ids.has(key)) return ids.get(key);
    if (!bank) {
      bank = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      bank.setAttribute('width', '0');
      bank.setAttribute('height', '0');
      bank.style.position = 'absolute';
      bank.setAttribute('aria-hidden', 'true');
      bank.setAttribute('data-noart', '');
      document.body.appendChild(bank);
    }
    const id = 'art' + ids.size;
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
    s.id = id;
    s.setAttribute('viewBox', '0 0 64 64');
    s.innerHTML = `<g ${LINE}>${svg}</g>`;
    bank.appendChild(s);
    ids.set(key, id);
    return id;
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clean = (e) => (WR.ICONS[e] ? e : e.replace(/\uFE0F/g, ''));
  const lookup = (e) => (WR.ICONS[e] ? e : WR.ICONS[e + '\uFE0F'] ? e + '\uFE0F' : WR.ICONS[clean(e)] ? clean(e) : null);

  /** The picture for an emoji (or the emoji itself when there is no picture). */
  function icon(emoji, cls = '') {
    const k = lookup(emoji);
    if (k) return `<svg class="ico ${cls}" viewBox="0 0 64 64" aria-hidden="true"><use href="#${symbol(k, WR.ICONS[k])}"/></svg>`;
    if (isPerson(emoji)) return person(emoji, { head: true, cls: 'ico ' + cls });
    return `<span class="emo ${cls}">${esc(emoji)}</span>`;
  }
  function cooker(p) {
    const key = WR.COOKERS[p.id] ? p.id : 'custom';
    return `<svg class="ico cooker" viewBox="0 0 64 64" aria-hidden="true"><use href="#${symbol('cook:' + key, WR.COOKERS[key])}"/></svg>`;
  }

  // ------------------------------------------------------------------ emoji in text
  const EMOJI = /(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*|[\u2714\u2715])/gu;
  const SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|SELECT|OPTION|svg|TITLE)$/;
  const known = (e) => !!lookup(e) || isPerson(e);

  function swapText(node) {
    const text = node.nodeValue;
    EMOJI.lastIndex = 0;
    if (!EMOJI.test(text)) return;
    EMOJI.lastIndex = 0; // matchAll starts from here
    const frag = document.createDocumentFragment();
    let last = 0;
    let any = false;
    for (const m of text.matchAll(EMOJI)) {
      if (!known(m[0])) continue;
      any = true;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const t = document.createElement('template');
      t.innerHTML = icon(m[0]);
      frag.appendChild(t.content);
      last = m.index + m[0].length;
    }
    if (!any) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.replaceWith(frag);
  }
  function swap(root) {
    if (root.nodeType === 3) { const p = root.parentElement; if (p && !SKIP.test(p.tagName) && !p.closest('[data-noart]')) swapText(root); return; }
    if (root.nodeType !== 1 || SKIP.test(root.tagName) || root.closest('[data-noart]')) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.nodeType === 1 && (SKIP.test(n.tagName) || n.hasAttribute('data-noart')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const texts = [];
    while (w.nextNode()) if (w.currentNode.nodeType === 3) texts.push(w.currentNode);
    texts.forEach(swapText);
  }
  /** Keep swapping as the page changes. Started after i18n.js, so texts are translated first. */
  function watch() {
    swap(document.body);
    new MutationObserver((list) => {
      for (const r of list) {
        if (r.type === 'characterData') { if (r.target.isConnected) swap(r.target); }
        else for (const n of r.addedNodes) if (n.isConnected) swap(n);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  WR.Art = { icon, person, chef, cooker, isPerson, known, swap, watch, esc };
})();
