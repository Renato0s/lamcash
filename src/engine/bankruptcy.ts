import type { Ctx } from './ctx';
import { flow, news, t, card, move } from './ctx';
import { rng } from './rng';
import type { GameState, Money } from './types';
import { PROFILES, loc } from '../config/profiles';
import { cashForecast, closeBusiness, bizValuation } from './business';
import { holdingValue } from './market';
import { livingCost } from './player';
import { sellProperty } from './realestate';
import { dti } from './banking';
import { liquid } from './valuation';

/**
 * Банкротство не сваливается внезапно: прогноз кассы предупреждает за 4 недели,
 * просрочка идёт ступенями, личное банкротство предлагается, а не навязывается.
 */

export function personalDebt(s: GameState): Money {
  return s.loans.filter((l) => !l.closed && l.personal).reduce((a, l) => a + l.balance + l.accrued, 0) + (s.stats.livingArrears ?? 0);
}

export function stepBankruptcy(c: Ctx) {
  const s = c.s;
  const r = rng(s.seed, s.week, 'bankruptcy');
  for (const b of s.businesses) {
    if (b.stage === 'closed') continue;
    const a = s.accounts.find((x) => x.id === b.acc)!;
    if (a.bal < 0) {
      if (b.weeksNegative === 0) {
        news(c, 'player', 'news.cashGap', { name: b.name }, b.id);
        c.stops.add('cashShortfall');
      }
      b.weeksNegative++;
      b.stage = 'distress';
      if (b.weeksNegative >= 5) {
        const salvage = Math.round(b.equipment * r.range(0.4, 0.7));
        news(c, 'player', 'news.bizLiquidated', { name: b.name }, b.id);
        s.stats.cashGapDeaths = (s.stats.cashGapDeaths ?? 0) + 1;
        closeBusiness(c, b, salvage, 'tx.bizLiquidation');
        c.stops.add('majorEvent');
        s.reviews.unshift({ week: s.week, kind: 'loss', loss: 0, cause: t('review.cashGap', { name: b.name }), warnings: [t('review.warnForecast')], advice: [t('review.adviceReserve')] });
      }
    } else {
      if (b.stage === 'distress') {
        b.stage = b.ramp >= 1 ? 'operating' : 'rampup';
        if (b.weeksNegative > 0) s.stats.survivedCashGap = (s.stats.survivedCashGap ?? 0) + 1;
      }
      b.weeksNegative = 0;
      const f = cashForecast(s, b);
      if (f < 0 && s.week - (s.stats['gapWarn_' + b.id] ?? -99) >= 4) {
        s.stats['gapWarn_' + b.id] = s.week;
        news(c, 'player', 'news.gapForecast', { name: b.name }, b.id);
        c.stops.add('cashGapForecast');
      }
    }
  }
  // личное банкротство
  const P = PROFILES[s.profile];
  const worst = s.loans.filter((l) => !l.closed && l.personal).reduce((m, l) => Math.max(m, l.overdueWeeks), 0);
  const debt = personalDebt(s);
  const threshold = loc(P, 500_000);
  if (!s.bankruptcy && worst >= 13 && debt > threshold) {
    if (!s.stats.bankruptcyOffer) {
      s.stats.bankruptcyOffer = s.week;
      news(c, 'player', 'news.bankruptcyOffer');
      c.stops.add('bankruptcy');
    }
    if (worst >= 30) {
      news(c, 'player', 'news.bankruptcyForced');
      fileBankruptcy(c, 'liquidation');
    }
  } else if (worst < 13) s.stats.bankruptcyOffer = 0;
  if (s.bankruptcy && (s.stats.restructMissed ?? 0) >= 3) {
    s.stats.restructMissed = 0;
    fileBankruptcy(c, 'liquidation');
  }
}

export function fileBankruptcy(c: Ctx, mode: 'restructuring' | 'liquidation') {
  const s = c.s;
  const P = PROFILES[s.profile];
  const nwBefore = liquid(s);
  if (mode === 'restructuring') {
    const debt = personalDebt(s);
    for (const l of s.loans) if (!l.closed && l.personal) {
      l.closed = true;
      l.balance = 0;
      l.accrued = 0;
    }
    s.stats.livingArrears = 0;
    s.bankruptcy = { kind: 'restructuring', until: s.week + 156, monthly: Math.round(debt / 36) };
    s.player.credit.badUntil = s.week + 260;
    news(c, 'player', 'news.restructuring', { monthly: Math.round(debt / 36 / 100) });
    s.stats.bankruptcies = (s.stats.bankruptcies ?? 0) + 1;
    s.stats.bankruptcyOffer = 0;
    return;
  }
  // реализация имущества: продаётся всё, кроме единственного жилья и минимума денег
  for (const h of [...s.holdings]) {
    const v = holdingValue(s, h);
    if (v !== 0) flow(c, card(s).id, Math.round(v * 0.9), 'trade', t('tx.liquidationSale'), 'Финансовый управляющий');
  }
  s.holdings = [];
  s.orders = [];
  for (const a of s.accounts) {
    if (a.closed || a.kind === 'card' || a.kind === 'business') continue;
    if (a.bal !== 0) move(c, a.id, card(s).id, a.bal, 'transfer', t('tx.liquidationSale'));
    a.closed = true;
  }
  const living = s.properties.filter((p) => p.living);
  for (const p of [...s.properties]) if (!(p.living && living.length === 1 && p === living[0])) sellProperty(c, p, Math.round(p.value * 0.8));
  for (const b of s.businesses) if (b.stage !== 'closed') closeBusiness(c, b, Math.round(bizValuation(s, b) * 0.5), 'tx.bizLiquidation');
  for (const it of s.player.items) flow(c, card(s).id, Math.round(it.value * 0.5), 'trade', t('tx.liquidationSale'), 'Финансовый управляющий');
  s.player.items = [];
  const keep = livingCost(s).total;
  const debt = personalDebt(s);
  const pay = Math.min(debt, Math.max(0, card(s).bal - keep));
  if (pay > 0) flow(c, card(s).id, -pay, 'loan', t('tx.creditorsPaid'), 'Кредиторы');
  for (const l of s.loans) if (!l.closed && l.personal) {
    l.closed = true;
    l.balance = 0;
    l.accrued = 0;
  }
  s.stats.livingArrears = 0;
  s.player.credit.badUntil = s.week + 260;
  s.player.credit.defaults++;
  s.player.managementBanUntil = s.week + 156;
  s.stats.bankruptcies = (s.stats.bankruptcies ?? 0) + 1;
  s.stats.bankruptcyOffer = 0;
  s.bankruptcy = null;
  news(c, 'player', 'news.bankruptcyDone');
  c.stops.add('bankruptcy');
  s.reviews.unshift({
    week: s.week, kind: 'bankruptcy', loss: nwBefore, cause: t('review.bankruptcy'),
    warnings: [t('review.warnDti', { dti: Math.round(dti(s) * 100) }), t('review.warnCushion')],
    advice: [t('review.adviceDebt'), t('review.adviceReserve')],
  });
  if (s.difficulty === 'hardcore') {
    s.gameOver = { reason: t('over.bankrupt'), week: s.week };
    c.stops.add('gameOver');
  }
  void P;
}
