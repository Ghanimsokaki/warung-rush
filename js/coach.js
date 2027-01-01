// Mbok Darmi's tips: a speech bubble with a spotlight on the thing she talks about.
// Used for the hub tour, the first visit of each screen, and the first time something
// new happens during a day. Each tip id is shown once (profile.seenTips).
(function () {
  const $ = (s) => document.querySelector(s);
  let profile = null;
  let save = () => {};
  let queue = []; // [{ steps, i, onDone }]
  let raf = 0;

  function el() {
    let box = $('#tipbox');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'tipbox';
    box.className = 'coach tipbox';
    box.hidden = true;
    box.innerHTML = `
      <div class="coach-face">${WR.Art.person('👵🏽', { look: 'mbok' })}</div>
      <div class="coach-body">
        <b class="coach-name">Mbok Darmi</b>
        <p class="tip-text"></p>
        <div class="coach-row">
          <span class="coach-steps tip-steps"></span>
          <button class="link-btn tip-skip">Skip</button>
          <button class="btn btn-go tip-next">Got it!</button>
        </div>
      </div>`;
    document.getElementById('app').appendChild(box);
    const spot = document.createElement('div');
    spot.id = 'tip-spot';
    spot.className = 'spot';
    spot.hidden = true;
    spot.innerHTML = '<span class="spot-arrow">👇</span>';
    document.getElementById('app').appendChild(spot);
    box.querySelector('.tip-next').addEventListener('click', next);
    box.querySelector('.tip-skip').addEventListener('click', skip);
    return box;
  }

  /** Put the spotlight on something, and the speech bubble where it isn't in the way. */
  function point(spot, box, target) {
    if (!target || !target.getClientRects().length) { spot.hidden = true; return false; }
    const r = target.getBoundingClientRect();
    const pad = 6;
    spot.hidden = false;
    spot.style.left = r.left - pad + 'px';
    spot.style.top = r.top - pad + 'px';
    spot.style.width = r.width + pad * 2 + 'px';
    spot.style.height = r.height + pad * 2 + 'px';
    spot.classList.toggle('below', r.top < 90);
    box.classList.toggle('at-top', r.top + r.height / 2 > innerHeight * 0.5);
    return true;
  }

  const seen = (id) => !!(profile && profile.seenTips && profile.seenTips[id]);
  function mark(id) {
    if (!profile || !id) return;
    profile.seenTips = profile.seenTips || {};
    profile.seenTips[id] = 1;
    save();
  }

  function current() { return queue[0]; }

  function draw() {
    const cur = current();
    const box = el();
    if (!cur) { box.hidden = true; $('#tip-spot').hidden = true; cancelAnimationFrame(raf); return; }
    const step = cur.steps[cur.i];
    box.hidden = false;
    box.querySelector('.tip-text').innerHTML = typeof step.text === 'function' ? step.text() : step.text;
    const many = cur.steps.length > 1;
    box.querySelector('.tip-steps').innerHTML = many ? cur.steps.map((_, j) => `<i class="${j < cur.i ? 'done' : j === cur.i ? 'on' : ''}"></i>`).join('') : '';
    box.querySelector('.tip-skip').hidden = !many || cur.i === cur.steps.length - 1;
    box.querySelector('.tip-next').textContent = step.next || (cur.i < cur.steps.length - 1 ? 'Next' : 'Got it!');
    box.classList.remove('pop');
    void box.offsetWidth;
    box.classList.add('pop');
    if (step.enter) step.enter();
    cancelAnimationFrame(raf);
    const follow = () => { place(step); raf = requestAnimationFrame(follow); };
    follow();
  }

  function place(step) {
    const box = el();
    const target = step.target && step.target();
    if (!point($('#tip-spot'), box, target)) { box.classList.toggle('at-top', !!step.top); return; } // keep the buttons at the bottom free
    const r = target.getBoundingClientRect();
    if ((r.bottom > innerHeight || r.top < 0) && !step._scrolled) {
      step._scrolled = true;
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function next() {
    const cur = current();
    if (!cur) return;
    WR.audio.sfx.click();
    if (cur.i < cur.steps.length - 1) { cur.i++; draw(); return; }
    finish();
  }

  function skip() {
    if (!current()) return;
    WR.audio.sfx.click();
    finish();
  }

  function finish() {
    const cur = queue.shift();
    if (cur) {
      mark(cur.id);
      if (cur.onDone) cur.onDone();
    }
    draw();
  }

  WR.Coach = {
    /** Give the coach the profile so she remembers what she already told you. */
    use(p, saveFn) { profile = p; save = saveFn || save; },
    seen,
    mark,
    point,
    get open() { return queue.length > 0; },
    /**
     * Show tips once. steps: [{ text, target?: () => Element, next? }].
     * Returns false if this id was already shown (or is waiting).
     */
    show(id, steps, onDone) {
      if (id && (seen(id) || queue.some((q) => q.id === id))) return false;
      queue.push({ id, steps: Array.isArray(steps) ? steps : [steps], i: 0, onDone });
      if (queue.length === 1) { WR.audio.sfx.vip(); draw(); }
      return true;
    },
    /** Close everything without marking it seen (e.g. the day ended). */
    clear() { queue = []; draw(); },
  };
})();
