// Ages a voice by about forty years: a little lower, a slow wobble, a bit less sparkle.
export const RATE = 0.95; // Played with preservesPitch off, so this lowers and slows her together.
export function quaver(ctx, source) {
  const osc = (hz, depth, target) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(target); o.start(); };
  const wobble = ctx.createDelay(0.05); wobble.delayTime.value = 0.012;
  osc(5.3, 0.0007, wobble.delayTime); osc(0.9, 0.0016, wobble.delayTime);
  const breath = ctx.createGain(); breath.gain.value = 0.92;
  osc(5.1, 0.08, breath.gain); osc(1.7, 0.04, breath.gain);
  const dull = ctx.createBiquadFilter(); dull.type = 'highshelf'; dull.frequency.value = 5200; dull.gain.value = -5;
  const reedy = ctx.createBiquadFilter(); reedy.type = 'peaking'; reedy.frequency.value = 1300; reedy.Q.value = 0.8; reedy.gain.value = 3;
  source.connect(wobble).connect(breath).connect(dull).connect(reedy).connect(ctx.destination);
}
