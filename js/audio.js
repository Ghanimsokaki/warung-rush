// Synthesized sound effects + a little pentatonic market tune. No audio files needed.
(function () {
  let ctx = null;
  let master = null;
  let musicGain = null;
  let enabled = true;
  let musicTimer = null;
  let musicStep = 0;
  let nextNoteTime = 0;
  let tempo = 1; // 1 = normal, >1 faster (rush hour)

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = enabled ? 0.9 : 0;
    master.connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.55;
    musicGain.connect(master);
    return ctx;
  }

  function tone(freq, dur, opts = {}) {
    if (!enabled || !ensure()) return;
    const t = ctx.currentTime + (opts.delay || 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (opts.slide) osc.frequency.exponentialRampToValueAtTime(opts.slide, t + dur);
    const vol = opts.vol == null ? 0.18 : opts.vol;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(opts.out || master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function noise(dur, vol = 0.12, delay = 0, hp = 1200) {
    if (!enabled || !ensure()) return;
    const t = ctx.currentTime + delay;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t);
  }

  const sfx = {
    cook: () => tone(520, 0.07, { type: 'square', vol: 0.06 }),
    stir: () => tone(300 + Math.random() * 120, 0.05, { type: 'triangle', vol: 0.07 }),
    sizzle: () => noise(0.18, 0.05, 0, 3000),
    ready: () => { tone(880, 0.1, { vol: 0.12 }); tone(1320, 0.16, { vol: 0.12, delay: 0.07 }); },
    give: () => tone(660, 0.08, { type: 'triangle', vol: 0.12, slide: 990 }),
    pay: () => {
      noise(0.05, 0.08, 0, 5000);
      tone(1046, 0.09, { type: 'triangle', vol: 0.14 });
      tone(1568, 0.22, { type: 'triangle', vol: 0.14, delay: 0.08 });
    },
    vip: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.12, delay: i * 0.06 })),
    angry: () => { tone(200, 0.3, { type: 'sawtooth', vol: 0.09, slide: 90 }); },
    full: () => tone(140, 0.12, { type: 'square', vol: 0.07 }),
    tick: () => tone(1200, 0.04, { type: 'square', vol: 0.05 }),
    count: () => tone(660, 0.15, { type: 'square', vol: 0.08 }),
    go: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.2, { type: 'square', vol: 0.07, delay: i * 0.07 })),
    rush: () => [392, 523, 392, 523, 659, 784].forEach((f, i) => tone(f, 0.14, { type: 'sawtooth', vol: 0.06, delay: i * 0.09 })),
    buy: () => { tone(988, 0.08, { type: 'triangle', vol: 0.12 }); tone(1318, 0.18, { type: 'triangle', vol: 0.12, delay: 0.07 }); },
    nope: () => tone(180, 0.15, { type: 'square', vol: 0.06 }),
    merge: () => { tone(440, 0.07, { type: 'triangle', vol: 0.1, slide: 660 }); tone(660, 0.07, { type: 'triangle', vol: 0.1, slide: 990, delay: 0.06 }); tone(1320, 0.14, { vol: 0.1, delay: 0.13 }); },
    special: () => [587, 740, 880].forEach((f, i) => tone(f, 0.12, { type: 'triangle', vol: 0.1, delay: i * 0.07 })),
    sweep: () => { noise(0.12, 0.08, 0, 2500); noise(0.12, 0.07, 0.13, 3200); },
    close: () => { tone(330, 0.12, { type: 'triangle', vol: 0.12 }); tone(247, 0.2, { type: 'triangle', vol: 0.12, delay: 0.12 }); noise(0.2, 0.05, 0.05, 600); },
    end: () => [784, 659, 523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.12, delay: i * 0.11 })),
    record: () => [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => tone(f, 0.25, { type: 'square', vol: 0.06, delay: i * 0.08 })),
    click: () => tone(800, 0.03, { type: 'square', vol: 0.04 }),
    sticker: () => [1046, 1318, 1568, 2093].forEach((f, i) => tone(f, 0.12, { type: 'triangle', vol: 0.09, delay: i * 0.05 })),
    trophy: () => [523, 784, 1046, 784, 1046, 1318, 1568].forEach((f, i) => tone(f, 0.2, { type: 'triangle', vol: 0.11, delay: i * 0.08 })),
    truck: () => { tone(110, 0.25, { type: 'sawtooth', vol: 0.06, slide: 160 }); tone(392, 0.1, { type: 'square', vol: 0.05, delay: 0.22 }); tone(392, 0.1, { type: 'square', vol: 0.05, delay: 0.36 }); },
    event: () => [659, 880, 659, 988].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.06, delay: i * 0.08 })),
    overtake: () => { tone(300, 0.25, { type: 'sawtooth', vol: 0.06, slide: 900 }); tone(1046, 0.12, { type: 'triangle', vol: 0.1, delay: 0.2 }); },
    passed: () => tone(500, 0.3, { type: 'sawtooth', vol: 0.05, slide: 200 }),
  };

  // --- Music: a looping gamelan-flavoured pentatonic groove (values are semitones) ----
  const ROOT = 293.66; // D4
  const BASS = [0, 0, 7, 7, 9, 9, 4, 4];
  const MELODY = [
    0, 4, 7, 4, 9, 7, 4, 2, 0, 2, 4, 7, 4, 2, 0, -1,
    7, 9, 12, 9, 7, 4, 7, 9, 4, 7, 4, 2, 4, 2, 0, -1,
  ];
  const semis = (n) => ROOT * Math.pow(2, n / 12);

  function scheduleMusic() {
    if (!ctx) return;
    const stepDur = 0.2 / tempo;
    while (nextNoteTime < ctx.currentTime + 0.15) {
      const step = musicStep % MELODY.length;
      const when = nextNoteTime - ctx.currentTime;
      const m = MELODY[step];
      if (m >= 0) tone(semis(m + 12), stepDur * 1.6, { type: 'triangle', vol: 0.05, delay: Math.max(0, when), out: musicGain });
      if (step % 4 === 0) tone(semis(BASS[(step / 4) % 8] - 12), stepDur * 3.5, { type: 'sine', vol: 0.11, delay: Math.max(0, when), out: musicGain });
      if (step % 2 === 1) noise(0.03, 0.025, Math.max(0, when), 7000);
      nextNoteTime += stepDur;
      musicStep++;
    }
  }

  // Phones only allow sound after a tap: wake the audio on the first one.
  function firstGesture() {
    ['pointerdown', 'touchend', 'keydown'].forEach((ev) => document.removeEventListener(ev, firstGesture, true));
    if (!ensure()) return;
    try { // a silent blip unlocks iOS Safari
      const b = ctx.createBuffer(1, 1, 22050);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.start(0);
    } catch (e) { /* ignore */ }
  }
  ['pointerdown', 'touchend', 'keydown'].forEach((ev) => document.addEventListener(ev, firstGesture, true));

  WR.audio = {
    unlock: ensure,
    sfx,
    get enabled() { return enabled; },
    setEnabled(on) {
      enabled = on;
      if (master) {
        // Cut the master volume right now, including notes already scheduled.
        const t = ctx.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(on ? 0.9 : 0, t);
      }
      if (!on) { nextNoteTime = ctx ? ctx.currentTime : 0; }
    },
    startMusic() {
      if (!ensure()) return;
      this.stopMusic();
      musicStep = 0;
      tempo = 1;
      nextNoteTime = ctx.currentTime + 0.05;
      musicTimer = setInterval(scheduleMusic, 50);
    },
    stopMusic() {
      if (musicTimer) clearInterval(musicTimer);
      musicTimer = null;
    },
    setTempo(t) { tempo = t; },
  };
})();
