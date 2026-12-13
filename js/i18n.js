// Language setting: English (the source text) or Bahasa Indonesia.
// The game is written in English. When another language is chosen, this file
// watches the page and swaps every English text it knows for its translation,
// using the dictionary in js/i18n-<lang>.js. Keys may contain {} for a changing
// part (a number, a name...). A translation can use {} in the same order, or
// {1} {2}... to reorder. Changing parts are translated too when they are known.
// Mark an element with data-noi18n to leave it alone.
(function () {
  window.WR = window.WR || {};
  const LANGS = { en: 'English', id: 'Bahasa Indonesia' };
  const DICTS = { id: () => WR.I18N_ID };
  let lang = 'en';
  try {
    lang = localStorage.getItem('wr-lang') || ((navigator.language || '').toLowerCase().startsWith('id') ? 'id' : 'en');
  } catch (e) { /* storage blocked: stay in English */ }
  if (!LANGS[lang] || !DICTS[lang] || !DICTS[lang]()) lang = 'en';

  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const exact = new Map();
  const lower = new Map();
  const buckets = new Map();
  const wild = [];
  let cache = new Map();

  function compile(dict) {
    for (const key of Object.keys(dict)) {
      const k = norm(key);
      const val = dict[key];
      if (!k.includes('{}')) { exact.set(k, val); lower.set(k.toLowerCase(), val); continue; }
      const parts = k.split('{}');
      const re = new RegExp('^' + parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)') + '$');
      const tpl = { re, val, fixed: k.length - 2 * (parts.length - 1) };
      const pre = parts[0].toLowerCase();
      if (pre.length >= 2) {
        const b = pre.slice(0, 2);
        if (!buckets.has(b)) buckets.set(b, []);
        buckets.get(b).push(tpl);
      } else wild.push(tpl);
    }
  }

  // Most specific first: "Day {} done!" must win over "Day {}".
  function sortTemplates() {
    const bySize = (a, b) => b.fixed - a.fixed;
    for (const list of buckets.values()) list.sort(bySize);
    wild.sort(bySize);
  }

  function fill(val, caps, depth) {
    const t = caps.map((c) => {
      const tc = c.trim() ? tr(c.trim(), depth + 1) : null;
      return tc == null ? c : c.replace(c.trim(), tc);
    });
    if (/\{\d\}/.test(val)) return val.replace(/\{(\d)\}/g, (_, n) => t[n - 1] || '');
    let i = 0;
    return val.replace(/\{\}/g, () => (t[i++] ?? ''));
  }

  /** Translate one normalized string; null if unknown. */
  function tr(s, depth = 0) {
    if (lang === 'en' || !s || depth > 3) return null;
    const v = exact.get(s);
    if (v !== undefined) return v;
    if (cache.has(s)) return cache.get(s);
    let r = null;
    const lw = lower.get(s.toLowerCase());
    if (lw !== undefined) r = lw;
    if (r == null && /[A-Za-z]/.test(s)) {
      const list = buckets.get(s.slice(0, 2).toLowerCase());
      for (const group of [list || [], wild]) {
        for (const tpl of group) {
          const m = tpl.re.exec(s);
          if (m) { r = fill(tpl.val, m.slice(1), depth); break; }
        }
        if (r != null) break;
      }
    }
    if (r == null) {
      // "🍘 Shelf good: Kerupuk": translate the part after the leading emoji/symbols.
      const m = /^([^A-Za-z0-9"'(<{]+)(.+)$/.exec(s);
      if (m) { const rest = tr(m[2], depth + 1); if (rest != null) r = m[1] + rest; }
    }
    if (cache.size > 5000) cache = new Map();
    cache.set(s, r);
    return r;
  }

  // ------------------------------------------------------------- the page
  const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'KBD', 'BR', 'SMALL', 'U']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'svg']);
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const letters = /[A-Za-z]{2}/;

  function inlineOnly(el) {
    if (!el.children.length) return false;
    for (const c of el.children) if (!INLINE.has(c.tagName) || c.children.length || c.id) return false;
    return true;
  }
  function skipped(el) {
    for (let e = el; e && e.nodeType === 1; e = e.parentNode) if (e.hasAttribute('data-noi18n')) return true;
    return false;
  }
  function doText(n) {
    const raw = n.nodeValue;
    if (!letters.test(raw)) return;
    const s = norm(raw);
    const v = tr(s);
    if (v == null || v === s) return;
    n.nodeValue = raw.match(/^\s*/)[0] + v + raw.match(/\s*$/)[0];
  }
  function doAttrs(el) {
    for (const a of ATTRS) {
      const raw = el.getAttribute(a);
      if (!raw || !letters.test(raw)) continue;
      const v = tr(norm(raw));
      if (v != null && v !== raw) el.setAttribute(a, v);
    }
  }
  function doEl(el) {
    if (el.hasAttribute('data-noi18n')) return;
    // Inputs keep what the player typed, but their placeholder/title are translated.
    if (SKIP.has(el.tagName)) { if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.attributes.length) doAttrs(el); return; }
    if (el.attributes.length) doAttrs(el);
    if (inlineOnly(el)) {
      const k = norm(el.innerHTML);
      if (letters.test(k)) {
        const v = tr(k);
        if (v != null) { if (v !== k) el.innerHTML = v; return; }
      }
    }
    for (const c of Array.from(el.childNodes)) {
      if (c.nodeType === 3) doText(c);
      else if (c.nodeType === 1) doEl(c);
    }
  }
  function doNode(n) {
    if (n.nodeType === 3) {
      const p = n.parentNode;
      if (!p || p.nodeType !== 1 || SKIP.has(p.tagName) || skipped(p)) return;
      if (inlineOnly(p)) doEl(p); else doText(n);
    } else if (n.nodeType === 1 && n.isConnected && !skipped(n.parentNode || n)) {
      const p = n.parentNode;
      if (p && p.nodeType === 1 && INLINE.has(n.tagName) && inlineOnly(p)) doEl(p); else doEl(n);
    }
  }

  function start() {
    compile(DICTS[lang]());
    sortTemplates();
    document.documentElement.lang = lang;
    doEl(document.body);
    document.title = tr(norm(document.title)) || document.title;
    new MutationObserver((records) => {
      const seen = new Set();
      for (const r of records) {
        if (r.type === 'attributes') { if (!seen.has(r.target) && !skipped(r.target)) doAttrs(r.target); continue; }
        if (r.type === 'characterData') { if (!seen.has(r.target)) { seen.add(r.target); doNode(r.target); } continue; }
        if (r.target.nodeType === 1 && inlineOnly(r.target)) { if (!seen.has(r.target)) { seen.add(r.target); doNode(r.target.firstChild || r.target); } continue; }
        for (const n of r.addedNodes) if (!seen.has(n)) { seen.add(n); doNode(n); }
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  WR.i18n = {
    LANGS,
    get lang() { return lang; },
    /** Translate a string from code (for things outside the page, e.g. a canvas). */
    t(s) { const v = tr(norm(String(s))); return v == null ? s : v; },
    /** Switch language. The page reloads so everything is drawn in the new language. */
    set(code) {
      if (!LANGS[code] || code === lang) return;
      try { localStorage.setItem('wr-lang', code); } catch (e) { return; }
      location.reload();
    },
    /** Has the player picked a language yet (first visit)? */
    get chosen() { try { return !!localStorage.getItem('wr-lang'); } catch (e) { return true; } },
    /** First-visit choice: remember it; returns true when the page reloads to switch. */
    choose(code) {
      if (!LANGS[code]) return false;
      try { localStorage.setItem('wr-lang', code); } catch (e) { return false; }
      if (code === lang) return false;
      location.reload();
      return true;
    },
  };
  if (lang !== 'en') start();
})();
