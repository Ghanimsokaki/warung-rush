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
  { id: 'esteh',    name: 'Es Teh Manis',   emoji: '🧋', equip: 'Teapot & Ice Bucket', cost: 0,    price: 3,  time: 1.4, batch: 1 },
  { id: 'gorengan', name: 'Gorengan',       emoji: '🍤', equip: 'Frying Wok',          cost: 0,    price: 2,  time: 2.4, batch: 3 },
  { id: 'kopi',     name: 'Kopi Susu',      emoji: '☕', equip: 'Coffee Grinder',      cost: 150,  price: 5,  time: 2.0, batch: 1 },
  { id: 'mie',      name: 'Mie Ayam',       emoji: '🍜', equip: 'Noodle Pot',          cost: 400,  price: 9,  time: 3.0, batch: 1 },
  { id: 'nasgor',   name: 'Nasi Goreng',    emoji: '🍛', equip: 'Fire Wok Stove',      cost: 900,  price: 14, time: 3.8, batch: 1 },
  { id: 'sate',     name: 'Sate Ayam',      emoji: '🍢', equip: 'Charcoal Grill',      cost: 1800, price: 7,  time: 4.2, batch: 3 },
  { id: 'martabak', name: 'Martabak Manis', emoji: '🥞', equip: 'Martabak Pan',        cost: 3500, price: 30, time: 5.5, batch: 1 },
];

WR.COOK_KEYS = ['1', '2', '3', '4', '5', '6', '7'];
WR.SERVE_KEYS = ['q', 'w', 'e', 'r', 't', 'y', 'u'];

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
  { id: 'seats',    icon: '🪑', name: 'Extra Stools',      desc: (l) => `Seats for ${3 + l} customers at once`,                 costs: [250, 800, 2000] },
  { id: 'tray',     icon: '🗄️', name: 'Glass Display Case', desc: (l) => `Each tray holds ${3 + l} items (x2 for batch food)`,    costs: [150, 450, 1000, 2000] },
  { id: 'patience', icon: '📻', name: 'Fan & Dangdut Radio', desc: (l) => `Customers are ${l * 12}% more patient`,               costs: [200, 550, 1200, 2400] },
  { id: 'banner',   icon: '🎏', name: 'Promo Banner',      desc: (l) => `Customers arrive ${Math.round((1 - Math.pow(0.9, l)) * 100)}% faster`, costs: [300, 700, 1400, 2600, 4400] },
  { id: 'tips',     icon: '🫙', name: 'Tip Jar',           desc: (l) => `Tips are ${l * 20}% bigger`,                          costs: [280, 850, 2000] },
  { id: 'helper',   icon: '🧒', name: 'Little Helper',     desc: (l) => (l ? `Your helper auto-cooks every ${WR.HELPER_INTERVAL[l]}s` : 'Hire a kid to auto-cook what customers want'), costs: [800, 2200, 5200] },
];
WR.HELPER_INTERVAL = [0, 2.4, 1.5, 0.9];

// Customers: face + a fitting name. f = female, m = male, n = anyone.
WR.FACES = [
  ['🧑🏽', 'n'], ['👩🏻', 'f'], ['👨🏾', 'm'], ['👵🏽', 'f'], ['👴🏻', 'm'], ['🧕🏽', 'f'], ['👷🏽', 'n'], ['👮🏻‍♀️', 'f'],
  ['🧑🏻‍🎓', 'n'], ['🧑🏾‍💼', 'n'], ['👩🏽‍🔧', 'f'], ['🧔🏻', 'm'], ['👱🏼‍♀️', 'f'], ['🧒🏽', 'n'], ['🧑🏽‍🎤', 'n'], ['👩🏻‍⚕️', 'f'],
  ['🧑🏼‍🚀', 'n'], ['👨🏻‍🌾', 'm'], ['👩🏾‍🍳', 'f'], ['🧑🏻‍🎨', 'n'], ['👲🏻', 'm'], ['👳🏾‍♂️', 'm'],
];
WR.CUSTOMER_NAMES = {
  f: ['Bu Sri', 'Mbak Ayu', 'Tante Lia', 'Neng Sari', 'Bu Dewi', 'Mbak Wulan', 'Ci Mei', 'Teh Euis', 'Mbak Fitri', 'Oma Rose'],
  m: ['Pak Budi', 'Mas Joko', 'Om Hendra', 'Bang Ucok', 'Pak RT', 'Mas Agus', 'Kang Asep', 'Koh Ahong', 'Bli Made', 'Uda Rizal', 'Opa Tjahjo', 'Pak Darto'],
  n: ['Kak Rina', 'Dik Tono', 'Kak Bayu', 'Kak Nadia', 'Dik Putri', 'Kak Fajar', 'Kak Indah', 'Dik Raka'],
};

WR.FUN_NAMES = ['Juragan', 'Bos', 'Chef', 'Mas', 'Mbak', 'Kak', 'Koki', 'Sultan'];
WR.FUN_SUFFIX = ['Gorengan', 'Kopi', 'Sambal', 'Martabak', 'Sate', 'Kerupuk', 'Bakso', 'Tempe'];
