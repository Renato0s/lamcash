/** Короткие звуки на WebAudio: без файлов, работают в песочнице после первого клика. */
let ctx: AudioContext | null = null;

export function sound(kind: 'tick' | 'down' | 'click' | 'ach' | 'alarm') {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const notes: Record<typeof kind, [number, number][]> = {
      tick: [[880, 0.04]],
      down: [[330, 0.06]],
      click: [[1200, 0.025]],
      ach: [[660, 0.08], [880, 0.08], [1320, 0.12]],
      alarm: [[440, 0.12], [330, 0.12]],
    };
    let t = now;
    for (const [f, d] of notes[kind]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + d + 0.02);
      t += d * 0.8;
    }
  } catch {
    /* звук недоступен */
  }
}
