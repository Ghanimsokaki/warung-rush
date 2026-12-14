// Static game data: products, upgrades, customers, balancing constants.
window.WR = window.WR || {};

WR.CONFIG = Object.assign(
  {
    roundSeconds: 90,
    rushSeconds: 20, // the last N seconds are Rush Hour
    leaderboardUrl: '/api/scores',
  },
  window.WR_CONFIG || {}
);

// Every product is made at its own station. Equipment is what you buy to unlock it.
WR.PRODUCTS = [
  { id: 'esteh',    name: 'Es Teh Manis',   emoji: '🧋', equip: 'Teapot & Ice Bucket', cost: 0,    price: 3,  time: 1.4, batch: 1 , level: 1 },
  { id: 'gorengan', name: 'Gorengan',       emoji: '🍤', equip: 'Frying Wok',          cost: 0,    price: 2,  time: 2.4, batch: 3 , level: 1 },
  { id: 'kopi',     name: 'Kopi Susu',      emoji: '☕', equip: 'Coffee Grinder',      cost: 150,  price: 5,  time: 2.0, batch: 1 , level: 2 },
  { id: 'mie',      name: 'Mie Ayam',       emoji: '🍜', equip: 'Noodle Pot',          cost: 400,  price: 9,  time: 3.0, batch: 1 , level: 5 },
  { id: 'nasgor',   name: 'Nasi Goreng',    emoji: '🍛', equip: 'Fire Wok Stove',      cost: 900,  price: 14, time: 3.8, batch: 1 , level: 10 },
  { id: 'sate',     name: 'Sate Ayam',      emoji: '🍢', equip: 'Charcoal Grill',      cost: 1800, price: 7,  time: 4.2, batch: 3 , level: 16 },
  { id: 'martabak', name: 'Martabak Manis', emoji: '🥞', equip: 'Martabak Pan',        cost: 3500, price: 30, time: 5.5, batch: 1 , level: 22 },
];

// Shelf goods: ready-made items you buy wholesale and resell. They run out —
// order a cargo crate to restock (costs coins, arrives by truck after a few seconds).
// Stock left on the shelf is kept between days.
WR.SHELF = [
  { id: 'kerupuk',  name: 'Kerupuk',    emoji: '🍘', cost: 0,   wholesale: 1, price: 3 , level: 1 },
  { id: 'tehkotak', name: 'Teh Kotak',  emoji: '🧃', cost: 0,   wholesale: 2, price: 4 , level: 1 },
  { id: 'pisang',   name: 'Pisang',     emoji: '🍌', cost: 120, wholesale: 1, price: 4 , level: 3 },
  { id: 'roti',     name: 'Roti Sobek', emoji: '🍞', cost: 260, wholesale: 2, price: 6 , level: 7 },
  { id: 'permen',   name: 'Permen',     emoji: '🍬', cost: 380, wholesale: 1, price: 3 , level: 12 },
  { id: 'eskrim',   name: 'Es Krim',    emoji: '🍦', cost: 650, wholesale: 4, price: 10 , level: 19 },
];
WR.CRATE_SIZE = 6;          // items per cargo order
WR.SHELF_BASE_CAP = 8;      // max stock per shelf item, +4 per "Bigger Shelf" level
WR.TRUCK_SECONDS = 5;       // delivery time, x0.75 per "Faster Truck" level
WR.SHELF_KEYS = ['a', 's', 'd', 'f', 'g', 'h'];
WR.crateCost = (item) => item.wholesale * WR.CRATE_SIZE;

// "Make your own product": signature dishes the player names and designs in the Factory.
// Up to 6 of them; each extra kitchen slot opens at a higher level.
WR.CUSTOM_SLOTS = [
  { level: 6,  cost: 600 },
  { level: 9,  cost: 1200 },
  { level: 12, cost: 2000 },
  { level: 16, cost: 3200 },
  { level: 20, cost: 4800 },
  { level: 25, cost: 7000 },
];
WR.CUSTOM_MAX = WR.CUSTOM_SLOTS.length;
WR.CUSTOM_COST = WR.CUSTOM_SLOTS[0].cost;
WR.CUSTOM_LEVEL = WR.CUSTOM_SLOTS[0].level;
WR.MAX_STATIONS = 8; // stoves that fit in the kitchen; pick your menu in the Computer
WR.CUSTOM_EMOJIS = ['🍡', '🍩', '🧁', '🍪', '🥟', '🍙', '🌮', '🍔', '🍕', '🥗', '🍧', '🍹', '🥙', '🌯', '🍝', '🥘',
  '🍰', '🎂', '🥧', '🍮', '🍭', '🥐', '🥨', '🧇', '🥞', '🌭', '🍟', '🥪', '🍱', '🍣', '🍤', '🥠',
  '🍲', '🫕', '🥮', '🍨', '🧋', '🥤', '🍵', '🥥', '🍉', '🍓', '🥭', '🍍', '🌽', '🍠', '🧆', '🫓'];
WR.CUSTOM_STYLES = {
  snack: { label: 'Quick snack',  desc: 'Fast to make, cheap',      time: 1.8, price: 6,  batch: 1 },
  meal:  { label: 'Hearty meal',  desc: 'Slow, but pays a lot',      time: 4.2, price: 18, batch: 1 },
  party: { label: 'Party batch',  desc: 'Makes 3 at once',           time: 3.4, price: 6,  batch: 3 },
};
WR.customId = (i) => (i === 0 ? 'custom' : 'custom' + (i + 1)); // first one keeps the old id
WR.customProduct = function (custom, i = 0) {
  if (!custom) return null;
  const st = WR.CUSTOM_STYLES[custom.style] || WR.CUSTOM_STYLES.snack;
  return {
    id: custom.id || WR.customId(i), custom: true, name: custom.name || 'Signature Dish', emoji: custom.emoji || '🍡',
    equip: 'Signature Kitchen', cost: (WR.CUSTOM_SLOTS[i] || WR.CUSTOM_SLOTS[0]).cost, price: st.price, time: st.time, batch: st.batch,
  };
};
/** The player's own dishes (older saves had one `custom` object). */
WR.customList = function (profile) {
  if (!profile) return [];
  if (Array.isArray(profile.customs)) return profile.customs;
  return profile.custom && profile.custom.owned ? [{ ...profile.custom, id: 'custom' }] : [];
};
// All cooking products the player can make, including their own creations.
WR.allProducts = function (profile) {
  return [...WR.PRODUCTS, ...WR.customList(profile).map((c, i) => WR.customProduct(c, i))];
};
/** Products cooked today: owned and on the menu, at most MAX_STATIONS. */
WR.menuProducts = function (profile) {
  const up = profile.upgrades;
  const off = profile.menuOff || {};
  return WR.allProducts(profile).filter((p) => up.owned[p.id] && !off[p.id]).slice(0, WR.MAX_STATIONS);
};

WR.COOK_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8'];
WR.SERVE_KEYS = ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i'];

// Per-product upgrades.
WR.PRODUCT_UPGRADES = {
  speed: { max: 5, label: 'Faster cooking', icon: '⚡', factor: 0.85 }, // time * 0.85^lvl
  price: { max: 5, label: 'Secret recipe', icon: '⭐', bonus: 0.2 },    // price * (1 + 0.2*lvl)
};

WR.productUpgradeCost = function (product, kind, lvl) {
  const base = kind === 'speed' ? 70 + product.cost * 0.45 : 90 + product.cost * 0.6;
  const growth = kind === 'speed' ? 1.75 : 1.85;
  return Math.round((base * Math.pow(growth, lvl)) / 5) * 5;
};

// Shop-wide upgrades. costs[i] = price of going from level i to level i+1.
WR.GLOBAL_UPGRADES = [
  { id: 'seats',    icon: '🪑', name: 'Extra Stools',      desc: (l) => `Seats for ${3 + l} customers at once`,                 costs: [250, 800, 2000], level: 6  },
  { id: 'tray',     icon: '🗄️', name: 'Glass Display Case', desc: (l) => `Each tray holds ${3 + l} items (x2 for batch food)`,    costs: [150, 450, 1000, 2000], level: 4  },
  { id: 'patience', icon: '📻', name: 'Fan & Dangdut Radio', desc: (l) => `Customers are ${l * 12}% more patient`,               costs: [200, 550, 1200, 2400], level: 8  },
  { id: 'banner',   icon: '🎏', name: 'Promo Banner',      desc: (l) => `Customers arrive ${Math.round((1 - Math.pow(0.9, l)) * 100)}% faster`, costs: [300, 700, 1400, 2600, 4400], level: 18  },
  { id: 'tips',     icon: '🫙', name: 'Tip Jar',           desc: (l) => `Tips are ${l * 20}% bigger`,                          costs: [280, 850, 2000], level: 14  },
  { id: 'shelf',    icon: '🗃️', name: 'Bigger Shelf',      desc: (l) => `Shelf holds ${WR.SHELF_BASE_CAP + l * 4} of each item`,          costs: [180, 500, 1200], level: 11  },
  { id: 'truck',    icon: '🚚', name: 'Faster Truck',      desc: (l) => `Cargo arrives in ${(WR.TRUCK_SECONDS * Math.pow(0.75, l)).toFixed(1)}s`, costs: [220, 600, 1400], level: 9  },
  { id: 'helper',   icon: '🧒', name: 'Little Helper',     desc: (l) => (l ? `Your helper auto-cooks every ${WR.HELPER_INTERVAL[l]}s` : 'Hire a kid to auto-cook what customers want'), costs: [800, 2200, 5200], level: 20  },
];
WR.HELPER_INTERVAL = [0, 2.4, 1.5, 0.9];

// Customers: face + a fitting name. f = female, m = male, n = anyone.
WR.FACES = [
  ['🧑🏽', 'n'], ['👩🏻', 'f'], ['👨🏾', 'm'], ['👵🏽', 'f'], ['👴🏻', 'm'], ['🧕🏽', 'f'], ['👷🏽', 'n'], ['👮🏻‍♀️', 'f'],
  ['🧑🏻‍🎓', 'n'], ['🧑🏾‍💼', 'n'], ['👩🏽‍🔧', 'f'], ['🧔🏻', 'm'], ['👱🏼‍♀️', 'f'], ['🧒🏽', 'n'], ['🧑🏽‍🎤', 'n'], ['👩🏻‍⚕️', 'f'],
  ['🧑🏼‍🚀', 'n'], ['👨🏻‍🌾', 'm'], ['👩🏾‍🍳', 'f'], ['🧑🏻‍🎨', 'n'], ['👲🏻', 'm'], ['👳🏾‍♂️', 'm'],
  ['👩🏽‍🦱', 'f'], ['👨🏽‍🦱', 'm'], ['👩🏻‍🦰', 'f'], ['👨🏾‍🦳', 'm'], ['👩🏼‍🦳', 'f'], ['🧑🏽‍🦲', 'n'], ['👨🏻‍💻', 'm'], ['👩🏽‍💻', 'f'],
  ['🧑🏾‍🏫', 'n'], ['👨🏽‍🍳', 'm'], ['👩🏻‍🎤', 'f'], ['🧑🏻‍⚕️', 'n'], ['👨🏾‍🔧', 'm'], ['👩🏽‍🌾', 'f'], ['🧑🏽‍🔬', 'n'], ['👸🏻', 'f'],
  ['🤵🏽', 'm'], ['🧙🏽', 'n'], ['🦸🏻', 'n'], ['🥷🏽', 'n'], ['🧛🏻', 'n'], ['🧑🏻‍🎄', 'n'],
];
WR.CUSTOMER_NAMES = {
  f: ['Bu Sri', 'Mbak Ayu', 'Tante Lia', 'Neng Sari', 'Bu Dewi', 'Mbak Wulan', 'Ci Mei', 'Teh Euis', 'Mbak Fitri', 'Oma Rose',
      'Bu Ratna', 'Mbak Dian', 'Neng Lilis', 'Kak Mega', 'Mbok Yem', 'Ci Lan', 'Teh Nining', 'Bu Hajah Aminah', 'Mbak Tari', 'Uni Rahmi'],
  m: ['Pak Budi', 'Mas Joko', 'Om Hendra', 'Bang Ucok', 'Pak RT', 'Mas Agus', 'Kang Asep', 'Koh Ahong', 'Bli Made', 'Uda Rizal', 'Opa Tjahjo', 'Pak Darto',
      'Mas Bagus', 'Bang Jali', 'Pak Haji Somad', 'Kang Ujang', 'Koh Liong', 'Bli Ketut', 'Cak Kartolo', 'Mas Dimas', 'Pak Lurah', 'Abang Ronald'],
  n: ['Kak Rina', 'Dik Tono', 'Kak Bayu', 'Kak Nadia', 'Dik Putri', 'Kak Fajar', 'Kak Indah', 'Dik Raka',
      'Kak Sinta', 'Dik Bima', 'Kak Yoga', 'Kak Laras', 'Dik Ayu', 'Kak Galih', 'Kak Tiara', 'Dik Kevin'],
};

WR.FUN_NAMES = ['Juragan', 'Bos', 'Chef', 'Mas', 'Mbak', 'Kak', 'Koki', 'Sultan'];
WR.FUN_SUFFIX = ['Gorengan', 'Kopi', 'Sambal', 'Martabak', 'Sate', 'Kerupuk', 'Bakso', 'Tempe'];

// ---------------------------------------------------------------- special customers
// Characters with a trait. One may show up instead of a normal customer once you reach their level.
// order: how they order. patience/pay: multipliers. effect: what happens when they pay or walk out.
WR.SPECIALS = [
  { id: 'opa',    face: '👴🏽', badge: '🦯', name: 'Opa Sabar',        tag: 'Very patient',      level: 1,  chance: 0.03, patience: 1.9 },
  { id: 'kids',   face: '🧒🏻', badge: '🎒', name: 'Anak Sekolah',     tag: 'In a hurry!',       level: 2,  chance: 0.04, patience: 0.6, pay: 1.4, order: 'small' },
  { id: 'kuli',   face: '👷🏽‍♂️', badge: '💪', name: 'Pak Kuli',         tag: 'Super hungry',      level: 3,  chance: 0.04, patience: 1.25, pay: 1.2, order: 'bulk' },
  { id: 'ojol',   face: '🧑🏽', badge: '🛵', name: 'Mas Ojol',          tag: 'Delivery order',    level: 5,  chance: 0.04, patience: 1.1, pay: 1.5, order: 'many' },
  { id: 'gossip', face: '🧕🏻', badge: '🗣️', name: 'Bu RT',             tag: 'Brings friends',    level: 7,  chance: 0.03, effect: 'friends' },
  { id: 'seleb',  face: '💁🏻‍♀️', badge: '🤳', name: 'Selebgram Sasa',    tag: 'Posts a review',    level: 9,  chance: 0.03, patience: 0.85, effect: 'viral' },
  { id: 'critic', face: '🧐', badge: '📝', name: 'Kritikus Kuliner', tag: 'Wants your best',   level: 14, chance: 0.03, patience: 0.8, pay: 3, order: 'best' },
  // More characters
  { id: 'mhs',     face: '🧑🏻‍🎓', badge: '📚', name: 'Mahasiswa',       tag: 'On a budget',       level: 3,  chance: 0.02, patience: 1.5, pay: 0.8, order: 'small' },
  { id: 'polisi',  face: '👮🏽', badge: '🚨', name: 'Pak Polisi',       tag: 'Keeps everyone calm', level: 4,  chance: 0.02, patience: 0.9, effect: 'calm' },
  { id: 'hero',    face: '🦸🏻', badge: '⚡', name: 'Anak Superhero',   tag: 'Loves combos',      level: 6,  chance: 0.02, patience: 0.8, effect: 'combo' },
  { id: 'biduan',  face: '💃🏽', badge: '🎤', name: 'Biduan Dangdut',   tag: 'Starts a party',    level: 8,  chance: 0.018, effect: 'party' },
  { id: 'pemadam', face: '🧑🏽‍🚒', badge: '🧯', name: 'Pak Pemadam',      tag: 'Cleans up for you', level: 10, chance: 0.018, patience: 0.75, pay: 1.3, effect: 'clean' },
  { id: 'nikah',   face: '👰🏻', badge: '💍', name: 'Pengantin Baru',   tag: 'Wedding order',     level: 12, chance: 0.018, patience: 1.25, pay: 2.2, order: 'many', effect: 'wedding' },
  { id: 'turis',   face: '🧑🏼', badge: '📷', name: 'Turis',            tag: 'Big tipper',        level: 15, chance: 0.018, pay: 2, order: 'newest' },
  { id: 'tani',    face: '👨🏽‍🌾', badge: '🌾', name: 'Pak Tani',         tag: 'Brings fresh crops', level: 17, chance: 0.018, patience: 1.2, effect: 'crops' },
];
// At most this share of customers is special, however many you've unlocked.
// How old is the chef? Sets how patient customers are, how fast they come,
// how big orders get and when Mbok Darmi suggests a break. Only kept on this device.
WR.AGES = [
  { id: '5', icon: '🐣', label: '5–7', name: 'Little chef', patience: 1.6, spawn: 1.35, lines: 2, breakMin: 20, desc: 'Very patient customers and small orders' },
  { id: '8', icon: '🧒', label: '8–10', name: 'Young chef', patience: 1.3, spawn: 1.15, lines: 3, breakMin: 30, desc: 'Patient customers, a calm pace' },
  { id: '11', icon: '🧑', label: '11–13', name: 'Junior chef', patience: 1.12, spawn: 1.05, lines: 3, breakMin: 40, desc: 'A little extra help' },
  { id: '14', icon: '🧑‍🎓', label: '14–17', name: 'Chef', patience: 1, spawn: 1, lines: 3, breakMin: 45, desc: 'The normal game' },
  { id: '18', icon: '🧑‍💼', label: '18+', name: 'Master chef', patience: 0.88, spawn: 0.92, lines: 3, breakMin: 60, desc: 'Faster, less patient customers: a real challenge' },
];
WR.ageInfo = (id) => WR.AGES.find((a) => a.id === id) || WR.AGES[3];

WR.SPECIAL_MAX = 0.28;
/** The special customers who can come at this level, with their chances (scaled down to SPECIAL_MAX in total). */
WR.specialOdds = function (level) {
  const list = WR.SPECIALS.filter((sp) => level >= sp.level);
  const total = list.reduce((n, sp) => n + sp.chance, 0);
  const k = total > WR.SPECIAL_MAX ? WR.SPECIAL_MAX / total : 1;
  return list.map((sp) => ({ sp, chance: sp.chance * k }));
};
WR.PARTY_SECONDS = 10; // Biduan Dangdut's party: customers come faster and pay more

// ---------------------------------------------------------------- food merge
// Meja Racik: combine two ready foods into a special dish that pays more.
// Unlocks at its level once you own both ingredients. Price = ingredients x MERGE_BONUS.
WR.MERGE_BONUS = 1.6;
WR.MERGE_CAP = 3;
WR.MERGE_KEYS = ['z', 'x', 'v', 'b', 'n', ',', '.'];
WR.MERGES = [
  { id: 'paket',   name: 'Paket Hemat',      emoji: '🍱', a: 'esteh',    b: 'gorengan', level: 4 },
  { id: 'pisgor',  name: 'Pisang Goreng',    emoji: '🧆', a: 'pisang',   b: 'gorengan', level: 6 },
  { id: 'miekrup', name: 'Mie Kerupuk',      emoji: '🍝', a: 'mie',      b: 'kerupuk',  level: 8 },
  { id: 'rotkop',  name: 'Roti Kopi',        emoji: '🥪', a: 'kopi',     b: 'roti',     level: 11 },
  { id: 'kenyang', name: 'Paket Kenyang',    emoji: '🍲', a: 'nasgor',   b: 'esteh',    level: 13 },
  { id: 'nasate',  name: 'Nasi Goreng Sate', emoji: '🥘', a: 'nasgor',   b: 'sate',     level: 18 },
  { id: 'marges',  name: 'Martabak Es Krim', emoji: '🍨', a: 'martabak', b: 'eskrim',   level: 24 },
];

// ---------------------------------------------------------------- furniture & tools
// Bought at the Toko Perabot (furniture store) and placed anywhere in your warung.
// They only work while placed. Decor makes the warung cozy (customers wait longer);
// tools help in the kitchen. size = emoji size in px.
WR.FURNITURE = [
  // decor: cozy points
  { id: 'plant',    kind: 'decor', emoji: '🪴', name: 'Potted Plant',     cost: 90,   level: 1,  max: 4, cozy: 1, size: 34 },
  { id: 'flowers',  kind: 'decor', emoji: '💐', name: 'Flower Vase',      cost: 120,  level: 1,  max: 3, cozy: 1, size: 28 },
  { id: 'lantern',  kind: 'decor', emoji: '🏮', name: 'Red Lantern',      cost: 150,  level: 2,  max: 4, cozy: 2, size: 32 },
  { id: 'flag',     kind: 'decor', emoji: '🎏', name: 'Umbul-umbul',      cost: 180,  level: 3,  max: 3, cozy: 2, size: 34 },
  { id: 'chair',    kind: 'decor', emoji: '🪑', name: 'Rattan Chair',     cost: 220,  level: 3,  max: 4, cozy: 2, size: 34 },
  { id: 'painting', kind: 'decor', emoji: '🖼️', name: 'Painting',         cost: 260,  level: 4,  max: 3, cozy: 2, size: 32 },
  { id: 'catbed',   kind: 'decor', emoji: '🐈', name: 'Warung Cat',       cost: 400,  level: 6,  max: 1, cozy: 3, size: 34 },
  { id: 'tree',     kind: 'decor', emoji: '🌴', name: 'Palm Tree',        cost: 450,  level: 7,  max: 2, cozy: 3, size: 46 },
  { id: 'sofa',     kind: 'decor', emoji: '🛋️', name: 'Sofa',             cost: 650,  level: 8,  max: 2, cozy: 4, size: 44 },
  { id: 'aquarium', kind: 'decor', emoji: '🐠', name: 'Aquarium',         cost: 900,  level: 10, max: 1, cozy: 5, size: 38 },
  { id: 'tv',       kind: 'decor', emoji: '📺', name: 'TV for Football',  cost: 1500, level: 12, max: 1, cozy: 5, size: 40 },
  { id: 'statue',   kind: 'decor', emoji: '🗿', name: 'Stone Statue',     cost: 1200, level: 14, max: 1, cozy: 6, size: 42 },
  { id: 'bajaj',    kind: 'decor', emoji: '🛺', name: 'Painted Bajaj',    cost: 2000, level: 18, max: 1, cozy: 7, size: 46 },
  { id: 'fountain', kind: 'decor', emoji: '⛲', name: 'Fountain',         cost: 2600, level: 20, max: 1, cozy: 8, size: 48 },
  { id: 'disco',    kind: 'decor', emoji: '🪩', name: 'Disco Ball',       cost: 3200, level: 25, max: 1, cozy: 9, size: 38 },
  // tools: kitchen bonuses
  { id: 'kettle',   kind: 'tool', emoji: '🫖', name: 'Big Kettle',        cost: 300,  level: 2,  max: 1, size: 32, desc: 'Es Teh & Kopi cook 20% faster', speed: { esteh: 0.8, kopi: 0.8 } },
  { id: 'wok',      kind: 'tool', emoji: '🍳', name: 'Big Wok',           cost: 450,  level: 4,  max: 1, size: 32, desc: 'Gorengan & Martabak cook 20% faster', speed: { gorengan: 0.8, martabak: 0.8 } },
  { id: 'knife',    kind: 'tool', emoji: '🔪', name: 'Chef Knife',        cost: 350,  level: 5,  max: 1, size: 28, desc: 'Stirring works 50% better', stir: 1.5 },
  { id: 'bell',     kind: 'tool', emoji: '🛎️', name: 'Service Bell',      cost: 400,  level: 6,  max: 1, size: 28, desc: 'Tips are 15% bigger', tips: 0.15 },
  { id: 'spices',   kind: 'tool', emoji: '🧂', name: 'Spice Rack',        cost: 800,  level: 8,  max: 1, size: 30, desc: 'Cooked food sells for 8% more', cooked: 0.08 },
  { id: 'ricecook', kind: 'tool', emoji: '🍚', name: 'Rice Cooker',       cost: 600,  level: 10, max: 1, size: 32, desc: 'Nasi Goreng & Mie cook 20% faster', speed: { nasgor: 0.8, mie: 0.8 } },
  { id: 'tray',     kind: 'tool', emoji: '🧺', name: 'Serving Basket',    cost: 700,  level: 11, max: 1, size: 30, desc: 'Merged dishes sell for 12% more', merged: 0.12 },
  { id: 'fridge',   kind: 'tool', emoji: '🧊', name: 'Cold Fridge',       cost: 1100, level: 13, max: 1, size: 34, desc: 'Shelf goods sell for 15% more', shelf: 0.15 },
  { id: 'grill',    kind: 'tool', emoji: '♨️', name: 'Charcoal Fan',      cost: 900,  level: 16, max: 1, size: 30, desc: 'Sate & your own dishes cook 20% faster', speed: { sate: 0.8, custom: 0.8 } },
  { id: 'fan',      kind: 'tool', emoji: '🌀', name: 'Standing Fan',      cost: 1400, level: 15, max: 1, size: 32, desc: 'Customers wait 10% longer', patience: 0.1 },
];
WR.COZY_STEP = 0.01;  // +1% patience per cozy point
WR.COZY_MAX = 0.3;    // up to +30%

/** What the placed furniture does. Only placed items count. */
WR.decorBonus = function (profile) {
  const b = { cozy: 0, patience: 0, tips: 0, cooked: 0, merged: 0, shelf: 0, stir: 1, speed: {} };
  const placed = (profile && profile.decor) || [];
  const seenTool = new Set();
  for (const d of placed) {
    const f = WR.FURNITURE.find((x) => x.id === d.id);
    if (!f) continue;
    if (f.kind === 'decor') { b.cozy += f.cozy; continue; }
    if (seenTool.has(f.id)) continue;
    seenTool.add(f.id);
    if (f.speed) for (const [id, m] of Object.entries(f.speed)) b.speed[id] = (b.speed[id] || 1) * m;
    if (f.stir) b.stir *= f.stir;
    b.tips += f.tips || 0;
    b.cooked += f.cooked || 0;
    b.merged += f.merged || 0;
    b.shelf += f.shelf || 0;
    b.patience += f.patience || 0;
  }
  b.patience += Math.min(WR.COZY_MAX, b.cozy * WR.COZY_STEP);
  return b;
};

// ---------------------------------------------------------------- events
// Random things that happen during a day. Each unlocks at a player level.
WR.EVENTS = [
  { id: 'rain',     icon: '🌧️', name: 'Hujan Deras!',   desc: 'Rain: fewer customers, but they wait longer', dur: 12, level: 3 },
  { id: 'blogger',  icon: '📸', name: 'Food Blogger!',  desc: 'The next 3 customers pay x3',                  dur: 15, level: 9 },
  { id: 'festival', icon: '🎉', name: 'Festival Night!', desc: 'Customers arrive twice as fast',             dur: 12, level: 13 },
  { id: 'cat',      icon: '🐈', name: 'Kucing Nakal!',  desc: 'A cat stole food from your trays',             dur: 3,  level: 15 },
  { id: 'outage',   icon: '⚡', name: 'Mati Lampu!',     desc: 'Power cut: cooking is 40% slower',             dur: 10, level: 17 },
  { id: 'bus',      icon: '🚌', name: 'Tour Bus!',       desc: 'A bus full of tourists fills every seat',      dur: 3,  level: 21 },
  { id: 'happy',    icon: '💸', name: 'Happy Hour!',     desc: 'Every sale pays double',                       dur: 10, level: 25 },
];

// ---------------------------------------------------------------- house
WR.HOUSES = [
  { icon: '⛺', name: 'Tent behind the stall', cost: 0,     level: 1 },
  { icon: '🛖', name: 'Bamboo Hut',            cost: 500,   level: 5 },
  { icon: '🏠', name: 'Kampung House',         cost: 1500,  level: 10 },
  { icon: '🏡', name: 'House with Garden',     cost: 4000,  level: 15 },
  { icon: '🏘️', name: 'Ruko Shophouse',        cost: 9000,  level: 20 },
  { icon: '🏰', name: 'Juragan Mansion',       cost: 20000, level: 25 },
  { icon: '🕌', name: 'Istana Sultan Warung',   cost: 50000, level: 30 },
];
WR.HOUSE_BONUS = 0.06; // +6% coins per house tier

// ---------------------------------------------------------------- factory
// Production lines make shelf goods for free every night (unlocks at level 13).
WR.FACTORY_LEVEL = 13;
WR.FACTORY_MAX = 5;
WR.factoryCost = (item, lvl) => Math.round((120 + item.wholesale * 90) * Math.pow(1.9, lvl) / 10) * 10;
WR.factoryOutput = (lvl) => lvl * 2; // items per night

// ---------------------------------------------------------------- your character
WR.CHAR_FACES = ['🧑🏽', '👩🏻', '👨🏾', '🧕🏽', '👩🏽‍🦱', '🧔🏻', '👱🏼‍♀️', '👨🏻‍🦲', '🧑🏾‍🦱', '👵🏽', '👴🏻', '🐱', '🐼', '🐸', '🤖', '👽'];
WR.APRONS = ['#e63946', '#ff8a3d', '#ffc93c', '#22c3a6', '#3a86ff', '#8b5cf6', '#ff5fa2', '#2b2d42'];
WR.HATS = [
  { icon: '',   name: 'No hat',       level: 1 },
  { icon: '🧢', name: 'Cap',          level: 1 },
  { icon: '👒', name: 'Sun hat',      level: 4 },
  { icon: '🎓', name: 'Graduate',     level: 12 },
  { icon: '🎩', name: 'Top hat',      level: 20 },
  { icon: '👑', name: 'Crown',        level: 30 },
];

// ---------------------------------------------------------------- levels
WR.MAX_LEVEL = 30;
// Total XP needed to reach a level. XP = customers served (+ podium bonus).
WR.levelXp = (L) => (L <= 1 ? 0 : Math.round(12 * Math.pow(L - 1, 1.55)));
WR.levelFromXp = (xp) => {
  let L = 1;
  while (L < WR.MAX_LEVEL && xp >= WR.levelXp(L + 1)) L++;
  return L;
};
WR.REPUTATION_STEP = 0.03;

// Tante Borong: a rich auntie who buys a bit of everything, in bulk. High-level only.
WR.BORONG = {
  level: 23,       // she starts visiting at this level
  twiceLevel: 28,  // from here she can come twice a day
  face: '👸🏽',
  name: 'Tante Borong',
  pay: 4,          // her whole order pays x4
  xp: 5,           // bonus XP when you finish her order
  maxLines: 5,
};

// What every level unlocks. Levels with nothing else give a reputation bonus (+3% coins).
WR.LEVEL_UNLOCKS = (function () {
  const map = {};
  const add = (lvl, icon, text, kind) => (map[lvl] = map[lvl] || []).push({ icon, text, kind });
  WR.PRODUCTS.forEach((p) => add(p.level, p.emoji, p.level === 1 ? `Make ${p.name}` : `Equipment: ${p.equip} (${p.name})`, 'product'));
  WR.SHELF.forEach((it) => add(it.level, it.emoji, `Shelf good: ${it.name}`, 'shelf'));
  WR.GLOBAL_UPGRADES.forEach((u) => add(u.level, u.icon, `Upgrade: ${u.name}`, 'upgrade'));
  WR.EVENTS.forEach((e) => add(e.level, e.icon, `Event: ${e.name.replace('!', '')}`, 'event'));
  WR.HOUSES.forEach((h, i) => i && add(h.level, h.icon, `House: ${h.name}`, 'house'));
  WR.CUSTOM_SLOTS.forEach((sl, i) => add(sl.level, '🏭', i ? `Factory: kitchen for your own dish #${i + 1}` : 'Factory: design your own dish', 'factory'));
  WR.HATS.forEach((h) => h.level > 1 && add(h.level, h.icon, `Hat for your character: ${h.name}`, 'hat'));
  add(WR.BORONG.level, '🛍️', 'Special customer: Tante Borong buys a huge order (pays x4)', 'special');
  add(WR.BORONG.twiceLevel, '🛍️', 'Tante Borong can visit twice a day', 'special');
  add(WR.FACTORY_LEVEL, '⚙️', 'Factory production lines (free stock every night)', 'factory');
  const em = (id) => ([...WR.PRODUCTS, ...WR.SHELF].find((p) => p.id === id) || {}).emoji;
  WR.MERGES.forEach((m) => add(m.level, m.emoji, `Food merge: ${m.name} (${em(m.a)}+${em(m.b)})`, 'merge'));
  WR.SPECIALS.forEach((c) => c.level > 1 && add(c.level, c.face, `New customer: ${c.name} (${c.tag.toLowerCase().replace('!', '')})`, 'customer'));
  add(1, '🛋️', 'Furniture store: decorate your warung and buy kitchen tools', 'furniture');
  WR.FURNITURE.forEach((f) => f.level > 1 && f.kind === 'tool' && add(f.level, f.emoji, `Tool: ${f.name} (${f.desc.toLowerCase()})`, 'furniture'));
  for (let L = 2; L <= WR.MAX_LEVEL; L++) if (!map[L]) add(L, '🌟', `Reputation: +${WR.REPUTATION_STEP * 100}% coins`, 'rep');
  return map;
})();
WR.reputationBonus = (level) => {
  let n = 0;
  for (let L = 2; L <= level; L++) if (WR.LEVEL_UNLOCKS[L].some((u) => u.kind === 'rep')) n++;
  return n * WR.REPUTATION_STEP;
};
