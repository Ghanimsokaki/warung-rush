// Tiny promise wrapper around IndexedDB.
// Stores:
//   profile  { id: 'main', name, coins, day, upgrades, stats, settings, ... }
//   scores   { id (auto), name, served, coins, combo, lost, day, date }   (this device's rounds)
//   cache    { key, value, at }  (last-synced public leaderboard, pending uploads)
// If IndexedDB is unavailable (some private modes), falls back to memory so the game still runs.
(function () {
  const DB_NAME = 'warung-rush';
  const DB_VERSION = 1;
  let dbPromise = null;
  let memory = null; // fallback: { storeName: Map }

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('IndexedDB not supported'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('profile')) db.createObjectStore('profile', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('scores')) {
          const s = db.createObjectStore('scores', { keyPath: 'id', autoIncrement: true });
          s.createIndex('served', 'served');
          s.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    }).catch((err) => {
      console.warn('[db] IndexedDB unavailable, using memory storage:', err);
      memory = { profile: new Map(), scores: new Map(), cache: new Map(), nextId: 1 };
      return null;
    });
    return dbPromise;
  }

  function run(store, mode, fn) {
    return open().then((db) => {
      if (!db) return fn(memoryStore(store));
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
      });
    });
  }

  // Minimal synchronous imitation of the object-store API used below.
  function memoryStore(name) {
    const map = memory[name];
    const keyOf = (v) => (name === 'cache' ? v.key : v.id);
    return {
      get: (k) => ({ result: clone(map.get(k)) }),
      getAll: () => ({ result: [...map.values()].map(clone) }),
      put: (v) => {
        if (name === 'scores' && v.id == null) v = Object.assign({}, v, { id: memory.nextId++ });
        map.set(keyOf(v), clone(v));
        return { result: keyOf(v) };
      },
      delete: (k) => { map.delete(k); return { result: undefined }; },
      clear: () => { map.clear(); return { result: undefined }; },
    };
  }
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

  WR.db = {
    ready: () => open().then((db) => !!db),
    get: (store, key) => run(store, 'readonly', (s) => s.get(key)),
    getAll: (store) => run(store, 'readonly', (s) => s.getAll()),
    put: (store, value) => run(store, 'readwrite', (s) => s.put(value)),
    delete: (store, key) => run(store, 'readwrite', (s) => s.delete(key)),
    clear: (store) => run(store, 'readwrite', (s) => s.clear()),
    isPersistent: () => open().then((db) => !!db),
  };
})();
