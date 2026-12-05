import type { Money } from './types';

/** Банковское округление до целого (половина к чётному). */
export function bankRound(x: number): number {
  if (!Number.isFinite(x)) throw new Error('bankRound: non-finite ' + x);
  const f = Math.floor(x);
  const d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

/** Деньги × коэффициент → деньги. Все умножения сумм идут здесь. */
export function mul(m: Money, f: number): Money {
  return bankRound(m * f);
}

export function major(x: number): Money {
  return bankRound(x * 100);
}

export function toMajor(m: Money): number {
  return m / 100;
}

/** Аннуитетный платёж: P * r / (1 - (1+r)^-n), r месячная ставка. */
export function annuity(principal: Money, annualRate: number, months: number): Money {
  if (months <= 0) return principal;
  const r = annualRate / 12;
  if (r <= 0) return bankRound(principal / months);
  return bankRound((principal * r) / (1 - Math.pow(1 + r, -months)));
}

/** Сложный процент с капитализацией. */
export function compound(principal: Money, annualRate: number, years: number, perYear = 12): Money {
  return bankRound(principal * Math.pow(1 + annualRate / perYear, perYear * years));
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
