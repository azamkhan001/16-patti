/* Original sounds synthesised with Web Audio. No audio files or licences needed. */
(function () {
  'use strict';
  let ctx, noiseBuffer, musicTimer, step = 0;
  const prefs = { sfx: true, music: false };

  function ensure() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function envelope(source, at, length, volume) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(volume, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(g).connect(ctx.destination);
  }

  function tone(freq, delay, length, volume = 0.12, type = 'sine') {
    const o = ctx.createOscillator(), at = ctx.currentTime + delay;
    o.type = type;
    o.frequency.value = freq;
    envelope(o, at, length, volume);
    o.start(at);
    o.stop(at + length + 0.05);
  }

  function swish(delay, length, freq, volume = 0.18) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), at = ctx.currentTime + delay;
    s.buffer = noiseBuffer;
    f.type = 'bandpass';
    f.frequency.setValueAtTime(freq, at);
    f.frequency.exponentialRampToValueAtTime(freq / 2, at + length);
    s.connect(f);
    envelope(f, at, length, volume);
    s.start(at, Math.random() * 0.5);
    s.stop(at + length + 0.05);
  }

  const effects = {
    click: () => tone(660, 0, 0.07, 0.08, 'triangle'),
    shuffle: () => { for (let i = 0; i < 9; i++) swish(i * 0.07, 0.08, 2200 + i * 90); },
    deal: () => { for (let i = 0; i < 4; i++) swish(i * 0.13, 0.1, 3000); },
    select: () => tone(880, 0, 0.1, 0.09, 'triangle'),
    pass: () => swish(0, 0.28, 2400, 0.25),
    turn: () => { tone(587, 0, 0.18); tone(880, 0.09, 0.22); },
    start: () => [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.1, 0.3, 0.12, 'triangle')),
    victory: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.14, 0.45, 0.14, 'triangle'))
  };

  /* Slow original ambient loop: four chords, one soft note at a time. */
  const CHORDS = [[110, 220, 261.6, 329.6], [87.3, 174.6, 220, 261.6], [130.8, 196, 261.6, 329.6], [98, 196, 246.9, 293.7]];
  function musicStep() {
    if (!ctx || document.hidden) return;
    const chord = CHORDS[Math.floor(step / 8) % CHORDS.length];
    if (step % 8 === 0) tone(chord[0], 0, 3.6, 0.05);
    tone(chord[1 + ([0, 1, 2, 1, 0, 2, 1, 2][step % 8])], 0, 1.1, 0.025);
    step++;
  }

  function sync() {
    clearInterval(musicTimer);
    musicTimer = null;
    if (prefs.music && ensure()) musicTimer = setInterval(musicStep, 480);
  }

  window.Sound = {
    set(next) {
      const changed = next.music !== prefs.music;
      Object.assign(prefs, next);
      if (changed) sync();
    },
    play(name) { if (prefs.sfx && ensure() && effects[name]) effects[name](); },
    /* Browsers only allow audio after a tap or click. */
    unlock() { if (ensure() && prefs.music && !musicTimer) sync(); }
  };
})();
