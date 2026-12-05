import type { AssetClass, GameState, Money } from './types';
import { holdingValue } from './market';
import { bizValuation } from './business';
import { PROFILES, LEVELS } from '../config/profiles';

/**
 * Капитал = активы − долги. Неликвидные активы оцениваются консервативно:
 * недвижимость по модельной цене минус 3% издержек продажи, бизнес по 2 годовым прибылям
 * или чистым активам с дисконтом 15%, венчур по цене входа до выхода.
 */
export function fxRate(s: GameState, cur: string): number {
  return s.macro.fx[cur as keyof typeof s.macro.fx] ?? 1;
}

export function breakdown(s: GameState): { cls: Record<AssetClass, Money>; assets: Money; debt: Money; nw: Money } {
  const cls: Record<AssetClass, Money> = { cash: 0, deposits: 0, stocks: 0, bonds: 0, funds: 0, fx: 0, gold: 0, crypto: 0, realEstate: 0, business: 0, alt: 0, items: 0 };
  let debt = 0;
  for (const a of s.accounts) {
    if (a.closed) continue;
    const v = Math.round(a.bal * fxRate(s, a.cur));
    if (a.kind === 'card') {
      if (v >= 0) cls.cash += v;
      else debt += -v;
    } else if (a.kind === 'savings' || a.kind === 'deposit') cls.deposits += v + Math.floor(a.accrued);
    else if (a.kind === 'fx') cls.fx += v;
    else if (a.kind === 'business') {
      if (v >= 0) cls.business += v;
      else debt += -v;
    } else {
      // брокерский, ИИС, крипто, альт: деньги на счёте; отрицательный остаток = маржинальный долг
      if (v >= 0) cls.cash += v;
      else debt += -v;
    }
  }
  for (const h of s.holdings) {
    const v = holdingValue(s, h);
    const key: AssetClass = h.kind === 'stock' ? 'stocks' : h.kind === 'bond' ? 'bonds' : h.kind === 'fund' ? 'funds' : h.kind === 'gold' ? 'gold' : h.kind === 'crypto' ? 'crypto' : 'alt';
    if (v >= 0) cls[key] += v;
    else debt += -v; // шорт = обязательство вернуть бумаги
  }
  for (const p of s.properties) cls.realEstate += Math.round(p.value * 0.97);
  for (const b of s.businesses) if (b.stage !== 'closed') cls.business += bizValuation(s, b);
  for (const it of s.player.items) cls.items += it.value;
  for (const l of s.loans) if (!l.closed) debt += l.balance + l.accrued;
  debt += s.stats.livingArrears ?? 0;
  if (s.events.pyramid) cls.alt += s.events.pyramid.amt;
  for (const d of s.deals) if (d.bought !== null) cls.alt += d.cost;
  const assets = Object.values(cls).reduce((a, b) => a + b, 0);
  return { cls, assets, debt, nw: assets - debt };
}

export function netWorth(s: GameState): Money {
  return breakdown(s).nw;
}

export function realNetWorth(s: GameState): Money {
  return Math.round(netWorth(s) / s.macro.cpi);
}

/** Ликвидные деньги: карта, накопительные, вклады (досрочно), брокерский кэш */
export function liquid(s: GameState): Money {
  let v = 0;
  for (const a of s.accounts) {
    if (a.closed) continue;
    if (['card', 'savings', 'deposit', 'fx'].includes(a.kind)) v += Math.max(0, Math.round(a.bal * fxRate(s, a.cur)));
  }
  return v;
}

export function levelIndex(s: GameState): number {
  const P = PROFILES[s.profile];
  const real = realNetWorth(s) / 100;
  let i = 0;
  LEVELS.forEach((l, k) => {
    if (real >= l.min / P.ppp) i = k;
  });
  return i;
}

export function unlocked(s: GameState, feature: 'margin' | 'realEstate' | 'franchise' | 'venture' | 'commercial' | 'mgmtCo' | 'ipo' | 'p2p'): boolean {
  const lvl = Math.max(levelIndex(s), s.stats.maxLevel ?? 0);
  const need = { margin: 1, realEstate: 1, franchise: 1, venture: 2, commercial: 2, mgmtCo: 2, ipo: 3, p2p: 0 }[feature];
  return lvl >= need;
}
