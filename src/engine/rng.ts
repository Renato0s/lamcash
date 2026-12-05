/**
 * Ключевой RNG: каждый поток задаётся (seed, неделя, домен, id).
 * Поэтому действия игрока не сдвигают случайность событий и цен (защита от перезагрузки).
 * Math.random в движке запрещён.
 */
export function hashParts(parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = typeof p === 'number' ? 'n' + p : 's' + p;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x7c;
    h = Math.imul(h, 0x01000193);
  }
  // финальное перемешивание (splitmix32)
  h = (h + 0x9e3779b9) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export class Rng {
  private s: number;
  private spare: number | null = null;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  /** mulberry32 */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number): number {
    return Math.floor(this.range(a, b + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<X>(arr: readonly X[]): X {
    return arr[Math.floor(this.next() * arr.length)];
  }
  normal(): number {
    if (this.spare !== null) {
      const v = this.spare;
      this.spare = null;
      return v;
    }
    let u = 0;
    while (u === 0) u = this.next();
    const v = this.next();
    const r = Math.sqrt(-2 * Math.log(u));
    this.spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  }
  /** t-распределение с единичной дисперсией: толстые хвосты */
  t(df = 4): number {
    const z = this.normal();
    let chi = 0;
    for (let i = 0; i < df; i++) {
      const n = this.normal();
      chi += n * n;
    }
    return (z / Math.sqrt(chi / df)) * Math.sqrt((df - 2) / df);
  }
}

export function rng(seed: number, week: number, domain: string, id: string | number = 0): Rng {
  return new Rng(hashParts([seed, week, domain, id]));
}
