// Little flying things, drawn on one canvas: coins, stars, confetti, crumbs, bubbles and rain.
// "Calm effects" keeps the useful ones (coins flying to your purse) and drops the rest.
(function () {
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const PARTY = ['#e4312b', '#ffd21f', '#1f9d63', '#1d62c9', '#ff7eb0', '#ffffff'];
  let cv = null;
  let cx = null;
  let bits = [];
  let raf = 0;
  let last = 0;
  let raining = false;
  let scale = 1;
  const calm = () => document.body.classList.contains('calm');

  function size() {
    scale = Math.min(2, window.devicePixelRatio || 1);
    cv.width = innerWidth * scale;
    cv.height = innerHeight * scale;
  }
  function wake() {
    if (!cv) {
      cv = document.getElementById('sparks');
      cx = cv.getContext('2d');
      size();
      window.addEventListener('resize', size);
    }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
  }

  const SHAPES = {
    coin(b) {
      const w = Math.abs(Math.cos(b.spin)) * 0.8 + 0.2;
      cx.scale(w, 1);
      cx.fillStyle = '#2b1b33'; cx.beginPath(); cx.arc(0, 0, b.r + 1.6, 0, TAU); cx.fill();
      cx.fillStyle = '#ffc91f'; cx.beginPath(); cx.arc(0, 0, b.r, 0, TAU); cx.fill();
      cx.fillStyle = '#ffe99a'; cx.beginPath(); cx.arc(0, 0, b.r * 0.6, 0, TAU); cx.fill();
    },
    star(b) {
      cx.rotate(b.spin);
      cx.fillStyle = b.c;
      cx.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? b.r * 0.45 : b.r; cx.lineTo(Math.cos(i * TAU / 10) * r, Math.sin(i * TAU / 10) * r); }
      cx.fill();
    },
    paper(b) { cx.rotate(b.spin); cx.scale(1, Math.cos(b.spin * 1.7)); cx.fillStyle = b.c; cx.fillRect(-b.r, -b.r * 0.6, b.r * 2, b.r * 1.2); },
    dot(b) { cx.fillStyle = b.c; cx.beginPath(); cx.arc(0, 0, b.r, 0, TAU); cx.fill(); },
    drop(b) { cx.strokeStyle = 'rgba(190,220,255,.55)'; cx.lineWidth = 1.6; cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(-3, 15); cx.stroke(); },
  };

  function step(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (raining) {
      const box = document.getElementById('street').getBoundingClientRect();
      for (let i = 0; i < (calm() ? 1 : 4); i++) bits.push({ k: 'drop', x: rand(box.left, box.right + 30), y: box.top, vx: -60, vy: 620, g: 0, t: 0, life: box.height / 640, r: 1, spin: 0, vs: 0 });
    }
    cx.setTransform(scale, 0, 0, scale, 0, 0);
    cx.clearRect(0, 0, innerWidth, innerHeight);
    bits = bits.filter((b) => (b.t += dt) < b.life);
    for (const b of bits) {
      if (b.t < 0) continue;
      const p = b.t / b.life;
      if (b.to) {
        // Out from the customer first, then home to the purse.
        const q = p < 0.35 ? p / 0.35 : 1;
        const mx = b.x + b.vx * q * (2 - q);
        const my = b.y + b.vy * q * (2 - q);
        const e = p < 0.35 ? 0 : Math.pow((p - 0.35) / 0.65, 2.2);
        b.px = mx + (b.to.x - mx) * e;
        b.py = my + (b.to.y - my) * e;
      } else {
        b.vy += b.g * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.px = b.x;
        b.py = b.y;
      }
      b.spin += b.vs * dt;
      cx.save();
      cx.translate(b.px, b.py);
      cx.globalAlpha = b.to ? 1 : Math.min(1, (1 - p) * 2.5);
      SHAPES[b.k](b);
      cx.restore();
    }
    raf = bits.length || raining ? requestAnimationFrame(step) : 0;
    if (!raf) cx.clearRect(0, 0, innerWidth, innerHeight);
  }

  const add = (o) => bits.push({ k: 'dot', vx: 0, vy: 0, g: 0, t: 0, life: 0.6, r: 4, spin: rand(0, 6), vs: rand(-8, 8), c: '#fff', ...o });

  WR.Sparks = {
    /** Coins fly from a customer to your purse. */
    coins(from, to, n) {
      wake();
      for (let i = 0; i < (calm() ? Math.min(3, n) : n); i++) add({ k: 'coin', x: from.x, y: from.y, vx: rand(-60, 60), vy: rand(-80, -20), to, r: 7, t: -i * 0.045, life: 0.75, vs: 12 });
    },
    stars(p, n = 8, c = '#ffd84d') {
      if (calm()) n = Math.min(n, 4);
      wake();
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rand(-0.3, 0.3); const v = rand(70, 170); add({ k: 'star', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 160, r: rand(3.5, 7), life: rand(0.45, 0.75), c }); }
    },
    puff(p, n = 7, c = 'rgba(255,255,255,.85)') {
      if (calm()) return;
      wake();
      for (let i = 0; i < n; i++) add({ x: p.x + rand(-14, 14), y: p.y, vx: rand(-40, 40), vy: rand(-90, -30), g: 40, r: rand(3, 7), life: rand(0.35, 0.65), c });
    },
    confetti(n = 90) {
      if (calm()) n = Math.round(n / 4);
      wake();
      for (let i = 0; i < n; i++) add({ k: 'paper', x: rand(0, innerWidth), y: rand(-60, -10), vx: rand(-50, 50), vy: rand(60, 200), g: 130, r: rand(4, 8), life: rand(1.6, 3), c: PARTY[i % PARTY.length], t: -Math.random() * 0.5 });
    },
    rain(on) { raining = on; if (on) wake(); },
    clear() { raining = false; bits = []; },
  };
})();
