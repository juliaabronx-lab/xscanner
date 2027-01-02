// The buy and sell sound "Laser": one falling or rising sweep, pushed into light distortion, with a short knock under it.
(globalThis.TD ||= {}).laser = (ctx, side, out = ctx.destination) => {
  const up = side === 'buy', t = ctx.currentTime + .004, len = up ? .2 : .25, end = t + len;
  const saw = ctx.createOscillator(), drive = ctx.createWaveShaper(), g = ctx.createGain(), hit = ctx.createOscillator(), h = ctx.createGain();
  drive.curve = Float32Array.from({length: 1025}, (_, i) => Math.tanh((i / 512 - 1) * 2.6) / Math.tanh(2.6)); drive.oversample = '4x';
  saw.type = 'sawtooth'; saw.frequency.setValueAtTime(up ? 250 : 1800, t); saw.frequency.exponentialRampToValueAtTime(up ? 1800 : 120, end);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.072, t + .0015); g.gain.exponentialRampToValueAtTime(.0005, end);
  hit.type = 'sine'; hit.frequency.setValueAtTime(up ? 240 : 200, t); hit.frequency.exponentialRampToValueAtTime(up ? 75 : 55, t + .08);
  h.gain.setValueAtTime(.0001, t); h.gain.exponentialRampToValueAtTime(.12, t + .003); h.gain.exponentialRampToValueAtTime(.0005, t + .11);
  saw.connect(drive).connect(g).connect(out); hit.connect(h).connect(out);
  saw.start(t); saw.stop(end + .01); hit.start(t); hit.stop(t + .12);
};
