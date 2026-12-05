import type { Ctx } from './ctx';
import { flow, news, t, card, newId } from './ctx';
import { rng } from './rng';
import type { AltOffer, Deal } from './types';
import { PROFILES, loc } from '../config/profiles';
import { isMonthStart } from './calendar';
import { unlocked } from './valuation';

/** Малые сделки на перепродажу, венчур, P2P-займы. */

const DEAL_NAMES = ['Партия наушников', 'Партия термокружек', 'Партия чехлов для телефонов', 'Партия детских игрушек', 'Партия настольных ламп', 'Партия рюкзаков', 'Партия кроссовок (остатки)', 'Партия умных часов'];
const VENTURE = ['Сервис аренды самокатов', 'ИИ-помощник для юристов', 'Агротех-стартап', 'Платформа репетиторов', 'Финтех для фрилансеров', 'Робот-кофейня', 'Маркетплейс запчастей'];

export function stepAlt(c: Ctx) {
  const s = c.s;
  const P = PROFILES[s.profile];
  const r = rng(s.seed, s.week, 'alt');
  // ── сделки на перепродажу
  for (const d of s.deals) {
    if (d.bought === null) continue;
    const settle = d.bought + d.weeks * (d.hidden.stuck ? 2 : 1);
    if (s.week === settle) {
      const back = Math.round(d.cost * (1 + d.hidden.realReturn));
      // возврат вложенного — обмен активов, результат сделки — доход или убыток
      flow(c, card(s).id, d.cost, 'trade', t('tx.dealReturn', { name: d.name }), 'Покупатели', d.id);
      flow(c, card(s).id, back - d.cost, 'deal', t('tx.dealSold', { name: d.name }), 'Покупатели', d.id);
      s.stats.dealsDone = (s.stats.dealsDone ?? 0) + 1;
      if (back > d.cost) s.stats.dealsProfit = (s.stats.dealsProfit ?? 0) + back - d.cost;
      news(c, 'player', d.hidden.stuck ? 'news.dealStuck' : 'news.dealDone', { name: d.name, pct: Math.round(d.hidden.realReturn * 100) }, d.id);
    }
  }
  s.deals = s.deals.filter((d) => (d.bought === null ? d.expires > s.week : s.week <= d.bought + d.weeks * 2));
  const open = s.deals.filter((d) => d.bought === null).length;
  if ((s.week === 0 || (s.week % 3 === 0 && r.chance(0.7))) && open < 2) {
    const cost = Math.round(loc(P, r.range(20_000, 50_000)) * s.macro.cpi * Math.max(1, Math.sqrt(s.week / 52 + 1) * 0.8));
    const exp = r.range(0.12, 0.32);
    const stuck = r.chance(0.2);
    const deal: Deal = {
      id: newId(s, 'd'), name: r.pick(DEAL_NAMES), cost, expectedReturn: exp, weeks: r.int(2, 4), expires: s.week + 3, bought: null,
      hidden: { realReturn: stuck ? r.range(-0.3, -0.05) : exp + r.normal() * 0.06, stuck },
    };
    s.deals.push(deal);
  }

  // ── P2P: проценты и дефолты раз в месяц
  if (isMonthStart(s.week)) {
    const crisis = s.macro.hidden.phase === 'crisis' ? 2.5 : s.macro.hidden.phase === 'slowdown' ? 1.4 : 1;
    for (const h of s.holdings.filter((x) => x.kind === 'p2p')) {
      const o = (s.stats['p2p_rate_' + h.id] ?? 0.2) as number;
      const dr = (s.stats['p2p_def_' + h.id] ?? 0.08) as number;
      const interest = Math.round((h.cost * o) / 12);
      const loss = Math.round((h.cost * dr * crisis) / 12);
      flow(c, card(s).id, Math.round(interest * 0.87), 'interest', t('tx.p2pInterest'), 'P2P-платформа', h.id);
      h.cost = Math.max(0, h.cost - loss);
      s.stats.p2pLoss = (s.stats.p2pLoss ?? 0) + loss;
    }
    s.holdings = s.holdings.filter((h) => !(h.kind === 'p2p' && h.cost <= 0));
  }
  // ── венчур: выходы
  for (const h of s.holdings.filter((x) => x.kind === 'venture')) {
    const exit = s.stats['vexit_' + h.id] as number;
    if (exit !== undefined && s.week >= exit) {
      const mult = (s.stats['vmult_' + h.id] ?? 0) as number;
      const back = Math.round(h.cost * mult);
      if (back > 0) flow(c, card(s).id, back, 'deal', t('tx.ventureExit', { x: mult.toFixed(1) }), 'Покупатель стартапа', h.id);
      news(c, 'player', mult === 0 ? 'news.ventureZero' : 'news.ventureExit', { x: mult.toFixed(1) }, h.id);
      if (mult >= 10) s.stats.ventureUnicorn = 1;
      s.holdings = s.holdings.filter((x) => x !== h);
    }
  }
  // ── предложения
  s.altOffers = s.altOffers.filter((o) => o.expires > s.week);
  if (s.week % 13 === 5) {
    if (unlocked(s, 'venture')) {
      const u = r.next();
      const multiple = u < 0.7 ? 0 : u < 0.9 ? r.range(1, 3) : r.range(10, 25);
      const o: AltOffer = { id: newId(s, 'v'), kind: 'venture', name: r.pick(VENTURE), min: Math.round(loc(P, 500_000) * s.macro.cpi), expires: s.week + 8, hidden: { multiple, exitWeeks: r.int(260, 520), defaultRate: 0 } };
      s.altOffers.push(o);
    }
    if (!s.altOffers.some((o) => o.kind === 'p2p')) {
      const rate = r.range(0.15, 0.25);
      s.altOffers.push({ id: newId(s, 'p'), kind: 'p2p', name: 'P2P-платформа «Займер Плюс»', min: Math.round(loc(P, 10_000) * s.macro.cpi), rate, expires: s.week + 13, hidden: { multiple: 0, exitWeeks: 0, defaultRate: r.range(0.05, 0.15) + (rate - 0.15) * 0.4 } });
    }
  }
}
