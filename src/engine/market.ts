import type { Ctx } from './ctx';
import { flow, news, t, acc, newId } from './ctx';
import { rng, Rng } from './rng';
import type { Bond, Company, GameState, Holding, Money, Sector } from './types';
import { SECTOR_PE, RATING_SPREAD, RATING_PD, COINS } from '../config/market';
import { PROFILES } from '../config/profiles';
import { CRISIS } from '../config/crises';
import { bubbleTarget } from './macro';
import { clamp, mul } from './money';
import { PROFILE_TAX } from './tax';

/**
 * Биржа. Цена акции в лог-форме: ln P = fair + β·market + sector + idio + news.
 * fair = ln(справедливая стоимость / число акций), где стоимость = max(прибыль × P/E, выручка × P/S).
 * Поэтому разложение «почему изменилась цена» честное: это разности слагаемых.
 */

export const FEE = 0.001;
export const MARGIN_MAINT = 0.25;
export const MARGIN_LEVERAGE = 3;

export function spread(s: GameState, c: Company): number {
  const small = c.revenueQ * 4 < loc(s, 100e9) ? 2.5 : 1;
  const panic = s.macro.hidden.phase === 'crisis' ? 3 : 1;
  return 0.001 * small * panic;
}

function loc(s: GameState, rub: number): Money {
  return Math.round((rub / PROFILES[s.profile].ppp) * 100);
}

export function sectorPE(s: GameState, sector: Sector): number {
  const P = PROFILES[s.profile];
  const d = SECTOR_PE[sector];
  return d.pe * Math.pow((P.startKeyRate + 0.06) / (s.macro.keyRate + 0.06), d.rateSens);
}

export function cyclical(s: GameState, c: Company): number {
  const m = s.macro;
  const P = PROFILES[s.profile];
  const d = SECTOR_PE[c.sector];
  let cyc = 1 + d.gapBeta * (m.outputGap / 100) * 4;
  if (c.sector === 'oilgas') cyc *= Math.pow(m.oil / 75, 0.8);
  if ((c.sector === 'oilgas' || c.sector === 'metals') && P.foreign.length) {
    const f = P.foreign[0];
    cyc *= Math.pow(m.fx[f] / (P.fxStart[f]! * m.cpi), 0.5);
  }
  if (c.sector === 'banks') cyc *= 1 - m.creditTight * 0.5;
  if (c.sector === 'development') cyc *= Math.pow(m.housingIndex / m.cpi, 1.2);
  if (c.ticker === 'EKNM') cyc = m.demand.discount;
  if (c.sector === 'retail' && c.ticker !== 'EKNM') cyc *= m.demand.essentials;
  if (c.sector === 'it') cyc *= m.demand.b2b;
  // кризис: доп. удар по секторам
  if (s.crisis && s.macro.hidden.phase === 'crisis') {
    const def = CRISIS[s.crisis.templateId];
    const sh = def.sectors[c.sector];
    if (sh) cyc *= Math.exp(sh * 0.4);
  }
  return clamp(cyc, 0.2, 3);
}

export function annualEarnings(c: Company): Money {
  const rs = c.reports.slice(-4);
  if (rs.length === 0) return Math.round(c.revenueQ * 4 * c.marginQ);
  return Math.round((rs.reduce((a, r) => a + r.net, 0) * 4) / rs.length);
}

export function fairValue(s: GameState, c: Company): number {
  const d = SECTOR_PE[c.sector];
  const earn = annualEarnings(c) * 0.5 + c.revenueQ * 4 * c.baseMargin * cyclical(s, c) * 0.5;
  // рынок закладывает, что рост со временем вернётся к норме отрасли: цена не «недооценивает» скучные компании систематически
  const gLong = clamp(0.065 - c.payout / d.pe, -0.04, 0.06);
  const gEff = gLong + (c.growth - gLong) * 0.4;
  const pe = sectorPE(s, c.sector) * (1 + Math.max(0, gEff) * 2.5);
  const rev = c.revenueQ * 4 * cyclical(s, c);
  const debtDrag = Math.max(0, c.debt * 0.4 * (s.macro.keyRate / 0.12));
  const v = Math.max(earn * pe, rev * d.ps * (1 + Math.max(0, gEff) * 3) * 0.5) - debtDrag * 0.1;
  return Math.max(v, rev * 0.05);
}

export function priceOf(c: Company): Money {
  return Math.max(1, Math.round(Math.exp(c.pl.fair + c.beta * c.pl.market + c.pl.sector + c.pl.idio + c.pl.news + c.pl.style)));
}

function bridge(r: Rng, o: number, cl: number, sigma: number): number[] {
  // броуновский мост в лог-пространстве, 5 торговых дней
  const lo = Math.log(o);
  const lc = Math.log(cl);
  const path: number[] = [];
  let x = 0;
  const steps = 5;
  const inc: number[] = [];
  for (let i = 0; i < steps; i++) inc.push(r.normal() * (sigma / Math.sqrt(steps)));
  const sum = inc.reduce((a, b) => a + b, 0);
  for (let i = 0; i < steps; i++) {
    x += inc[i] - sum / steps;
    path.push(Math.exp(lo + ((lc - lo) * (i + 1)) / steps + x));
  }
  path[steps - 1] = cl;
  return path;
}

export function stepMarket(c: Ctx) {
  const s = c.s;
  const m = s.market;
  const r = rng(s.seed, s.week, 'market');
  const crisisPhase = s.macro.hidden.phase === 'crisis';
  const theta = crisisPhase ? 0.14 : 0.045;

  // ── общий и отраслевой сентимент
  const bub = bubbleTarget(s);
  const overheat = s.macro.hidden.phase === 'overheat' ? 0.12 : 0;
  m.sentiment += theta * (m.sentimentTarget + overheat - m.sentiment) + r.t(4) * 0.022;
  for (const sec of Object.keys(m.sector) as Sector[]) {
    const bubbleHere = s.crisis && CRISIS[s.crisis.templateId].bubbleSector === sec ? bub : 0;
    const tgt = m.sectorTarget[sec] + bubbleHere;
    m.sector[sec] += (crisisPhase ? 0.12 : 0.05) * (tgt - m.sector[sec]) + r.t(4) * 0.014;
  }

  // фактор стоимости: годами дешёвые бумаги могут отставать от дорогих (σ ≈ 13% в год, без дрейфа)
  m.valueRet = 0.9 * m.valueRet + r.normal() * 0.0025;

  const P = PROFILES[s.profile];
  let cap = 0;
  let divPaid = 0;
  for (const co of s.companies) {
    if (co.status !== 'listed') continue;
    const cr = rng(s.seed, s.week, 'co', co.id);
    co.plPrev = { ...co.pl };
    co.prevPrice = co.price;
    const open = co.price;
    // тренд выручки
    co.revenueQ = Math.round(co.revenueQ * Math.pow((1 + co.growth) * (1 + s.macro.inflationYoY), 1 / 52) * Math.exp(cr.normal() * 0.004));
    // рост не вечен: темп сходится к росту экономики (~2%) с полупериодом ~4 года,
    // убыточные растущие компании постепенно выходят на прибыль
    // равновесие: в долгую полная реальная доходность ≈ 6,5% у всех, поэтому щедрые дивиденды
    // дешёвых секторов оплачиваются низким ростом, а дорогие IT-компании обязаны расти
    const gLong = clamp(0.065 - co.payout / SECTOR_PE[co.sector].pe, -0.04, 0.06);
    co.growth += (gLong - co.growth) / 300;
    if (co.baseMargin < 0.08) co.baseMargin += (0.1 - co.baseMargin) / 400;
    // консенсус за неделю до отчёта
    const isReport = s.week > 0 && (s.week - co.reportOffset) % 13 === 0;
    const isPre = (s.week + 1 - co.reportOffset) % 13 === 0;
    if (isPre) {
      co.consensus = Math.round(co.revenueQ * cyclical(s, co) * co.baseMargin * (1 + cr.normal() * 0.01));
    }
    co.pl.news *= 0.9;
    let dividend = 0;
    if (isReport) {
      const cyc = cyclical(s, co);
      const rev = Math.round(co.revenueQ * cyc * Math.exp(cr.normal() * 0.03));
      const fraudBoost = co.hidden.problem === 'fraud' && s.week < co.hidden.revealWeek ? 0.1 : 0;
      const margin = co.baseMargin + (cyc - 1) * 0.15 + cr.normal() * 0.01 + fraudBoost;
      co.marginQ = margin;
      const net = Math.round(rev * margin);
      const cons = co.consensus ?? Math.round(co.revenueQ * cyc * co.baseMargin);
      co.reports.push({ week: s.week, revenue: rev, net, consensus: cons });
      if (co.reports.length > 40) co.reports.shift();
      const surprise = clamp((net - cons) / Math.max(Math.abs(cons), 1), -1, 1);
      co.pl.news += clamp(0.5 * surprise, -0.15, 0.15);
      co.consensus = null;
      const held = s.holdings.some((h) => h.kind === 'stock' && h.ref === co.id);
      if (held || Math.abs(surprise) > 0.12) news(c, 'company', surprise >= 0 ? 'news.reportBeat' : 'news.reportMiss', { ticker: co.ticker, pct: Math.abs(Math.round(surprise * 100)) }, co.id);
      // дивиденды
      if (co.payout > 0 && net > 0 && !co.divSuspended) {
        dividend = Math.floor((net * co.payout) / co.shares);
      }
      if (crisisPhase && net < 0 && co.payout > 0 && !co.divSuspended) {
        co.divSuspended = true;
        news(c, 'company', 'news.divCut', { ticker: co.ticker }, co.id);
      }
      if (!crisisPhase && co.divSuspended && net > 0 && cr.chance(0.3)) co.divSuspended = false;
    }
    // скрытые проблемы
    if (co.hidden.problem !== 'none' && s.week === co.hidden.revealWeek) revealProblem(c, co, cr);
    if (co.hidden.problem === 'hiddenDebt' && crisisPhase && s.week > co.hidden.revealWeek - 400 && co.hidden.revealWeek > s.week && cr.chance(0.05)) {
      co.hidden.revealWeek = s.week + 1;
    }
    // корпоративные события
    corporate(c, co, cr);
    // компоненты цены
    // случайное блуждание без возврата к нулю: прошлое падение не обещает отскока
    co.pl.idio += cr.t(4) * (co.vol / Math.sqrt(52)) * 0.6;
    // цена опережает отчёты: часть отклонения каждую неделю «сбывается» в выручке.
    // Дешёвая бумага чаще дешёвая не зря (ловушка стоимости), поэтому «купи упавшее» не даёт бесплатной премии
    {
      const x = co.pl.idio * 0.004;
      co.revenueQ = Math.max(1, Math.round(co.revenueQ * Math.exp(x)));
      co.pl.idio -= x;
    }
    co.pl.market = m.sentiment;
    co.pl.sector = m.sector[co.sector];
    // чувствительность к фактору стоимости: насколько бумага дешевле своей отрасли по P/E
    {
      const e = annualEarnings(co);
      const pe = e > 0 ? (co.price * co.shares) / e : 60;
      const cheap = clamp(Math.log(sectorPE(s, co.sector) / Math.max(1, pe)) / 0.4, -1, 1);
      co.pl.style += cheap * m.valueRet;
    }
    // рынок переоценивает справедливую стоимость не скачком, а за 2–3 недели
    const fairT = Math.log(fairValue(s, co) / co.shares);
    co.pl.fair += (crisisPhase ? 0.5 : 0.35) * (fairT - co.pl.fair);
    if (dividend > 0) {
      const pBefore = priceOf(co);
      // не больше 3% цены за квартал: компания с обвалившейся ценой режет дивиденд
      const d = Math.min(dividend, Math.round(pBefore * 0.03));
      co.pl.news += Math.log(Math.max(0.05, 1 - d / pBefore));
      co.lastDiv = d;
      divPaid += d * co.shares;
      payDividends(c, co, d);
    }
    // банкротство закредитованных в кризис
    if (crisisPhase && co.debt > co.revenueQ * 4 * 0.9 && cr.chance(0.002)) {
      bankrupt(c, co);
      continue;
    }
    co.price = priceOf(co);
    const sigma = Math.sqrt(Math.pow(0.022 * co.beta, 2) + Math.pow(co.vol / Math.sqrt(52), 2));
    const path = bridge(cr, open, co.price, sigma).map((x) => Math.max(1, Math.round(x)));
    co.bar = { o: open, c: co.price, h: Math.max(open, ...path), l: Math.min(open, ...path), path };
    co.history.push(co.price);
    if (!co.isPlayer) cap += co.price * co.shares;
  }

  // ── индекс и фонды
  const cap0 = s.stats.cap0 || cap;
  if (!s.stats.cap0) s.stats.cap0 = cap;
  const prevIdx = m.index;
  m.index = (1000 * cap) / cap0;
  const prevCapEst = (prevIdx * cap0) / 1000;
  const divYield = prevCapEst > 0 ? divPaid / prevCapEst : 0;
  m.indexFundNav = Math.max(1, mul(m.indexFundNav, (m.index / prevIdx) * (1 + divYield) * (1 - 0.007 / 52)));
  m.indexHistory.push(m.index);

  // ── облигации
  const prevY = (s.stats.bondY ?? s.macro.keyRate) as number;
  const y5 = (s.macro.keyRate + s.macro.yield10) / 2;
  m.bondFundNav = mul(m.bondFundNav, 1 + y5 / 52 - 4 * (y5 - prevY) - 0.005 / 52);
  s.stats.bondY = y5;
  for (const b of m.bonds) stepBond(c, b, r);

  // ── золото
  const goldSentTarget = crisisPhase ? 0.3 : s.crisis && s.week >= s.crisis.signalsFrom ? 0.12 : 0;
  s.stats.goldSent = (s.stats.goldSent ?? 0) + 0.04 * (goldSentTarget - (s.stats.goldSent ?? 0)) + r.normal() * 0.018;
  const foreignCpi = Math.pow(1.025, s.week / 52);
  const usdGold = (P.id === 'RUB' ? 95 : 95) * foreignCpi * Math.pow(1.01, s.week / 52) * Math.exp(s.stats.goldSent);
  const fxUsd = P.id === 'RUB' ? s.macro.fx.USD : 1;
  const prevGold = m.gold;
  m.gold = Math.max(1, Math.round(usdGold * fxUsd * 100));
  m.goldFundNav = mul(m.goldFundNav, (m.gold / prevGold) * (1 - 0.005 / 52));
  m.goldHistory.push(m.gold);

  // ── крипта
  for (const coin of m.coins) {
    if (coin.status !== 'active') {
      coin.history.push(coin.price);
      continue;
    }
    const cr = rng(s.seed, s.week, 'coin', coin.id);
    const cycle = Math.cos((2 * Math.PI * (s.week + 40)) / 208);
    coin.hype += 0.05 * (cycle * 0.8 - coin.hype) + cr.normal() * 0.05;
    const crash = crisisPhase ? -0.03 : 0;
    const drift = coin.hype * 0.025 + crash;
    const def = COINS.find((x) => x.ticker === coin.ticker)!;
    coin.price = Math.max(1, Math.round(coin.price * Math.exp(drift + cr.t(3) * (coin.vol / Math.sqrt(52)) + (s.macro.inflationYoY / 52))));
    if (def.newToken && cr.chance(0.006)) {
      coin.price = Math.max(1, Math.round(coin.price * 0.02));
      coin.status = 'dead';
      news(c, 'company', 'news.rugpull', { ticker: coin.ticker });
    }
    coin.history.push(coin.price);
  }
  if (r.chance(0.0015)) cryptoHack(c);

  // ── маржа, шорты, заявки
  processOrders(c);
  marginInterest(c);
}

function revealProblem(c: Ctx, co: Company, r: Rng) {
  if (co.hidden.problem === 'fraud') {
    co.pl.news -= 0.9;
    co.baseMargin = Math.max(0.02, co.baseMargin - 0.08);
    co.divSuspended = true;
    news(c, 'company', 'news.fraud', { ticker: co.ticker, name: co.name }, co.id);
    if (r.chance(0.3)) bankrupt(c, co);
  } else if (co.hidden.problem === 'hiddenDebt') {
    co.pl.news -= 0.8;
    co.debt += co.revenueQ * 4 * 2;
    co.divSuspended = true;
    news(c, 'company', 'news.hiddenDebt', { ticker: co.ticker, name: co.name }, co.id);
    if (r.chance(0.4)) bankrupt(c, co);
  }
  co.hidden.problem = 'none';
}

function corporate(c: Ctx, co: Company, r: Rng) {
  if (co.isPlayer) return;
  const x = r.next();
  if (x < 0.0015) {
    co.pl.news += 0.05;
    co.shares = Math.round(co.shares * 0.97);
    news(c, 'company', 'news.buyback', { ticker: co.ticker }, co.id);
  } else if (x < 0.0025) {
    co.pl.news -= 0.07;
    co.shares = Math.round(co.shares * 1.1);
    news(c, 'company', 'news.spo', { ticker: co.ticker }, co.id);
  } else if (x < 0.0035) {
    const d = r.normal() * 0.06;
    co.pl.news += d;
    news(c, 'company', 'news.ceo', { ticker: co.ticker }, co.id);
  } else if (x < 0.0039) {
    co.pl.news += 0.22;
    news(c, 'company', 'news.merger', { ticker: co.ticker }, co.id);
  }
}

function bankrupt(c: Ctx, co: Company) {
  co.status = 'bankrupt';
  co.price = 0;
  co.history.push(0);
  news(c, 'company', 'news.bankrupt', { ticker: co.ticker, name: co.name }, co.id);
  const s = c.s;
  for (const h of s.holdings.filter((h) => h.kind === 'stock' && h.ref === co.id)) {
    if (h.qty < 0) {
      // шорт закрывается в ноль с прибылью полной стоимости
      s.stats.shortWins = (s.stats.shortWins ?? 0) + 1;
    }
    s.stats.lostOnBankrupt = (s.stats.lostOnBankrupt ?? 0) + (h.qty > 0 ? h.cost : 0);
  }
  s.holdings = s.holdings.filter((h) => !(h.kind === 'stock' && h.ref === co.id));
  s.orders = s.orders.filter((o) => o.ref !== co.id);
}

function payDividends(c: Ctx, co: Company, dps: Money) {
  const s = c.s;
  const tax = PROFILE_TAX(s).dividend;
  for (const h of s.holdings) {
    if (h.kind !== 'stock' || h.ref !== co.id) continue;
    const gross = dps * h.qty;
    const net = h.qty > 0 ? Math.round(gross * (1 - tax)) : gross;
    flow(c, h.acc, net, 'dividend', t(h.qty > 0 ? 'tx.dividend' : 'tx.shortDividend', { ticker: co.ticker }), co.name, co.id);
    if (h.qty > 0) {
      s.player.year.dividends += gross;
      s.player.year.taxesPaid += gross - net;
      s.stats.dividends = (s.stats.dividends ?? 0) + net;
      s.stats.divCount = (s.stats.divCount ?? 0) + 1;
      if (s.autoRules.reinvestDividends && co.price > 0) {
        const qty = Math.floor(net / (co.price * (1 + FEE)));
        const a = acc(s, h.acc)!;
        if (qty > 0 && a.bal >= qty * co.price) {
          const cost = Math.round(qty * co.price * (1 + FEE));
          flow(c, h.acc, -cost, 'trade', t('tx.reinvest', { ticker: co.ticker }), undefined, co.id);
          h.qty += qty;
          h.cost += cost;
        }
      }
    }
  }
}

export function bondPrice(s: GameState, b: Bond): Money {
  if (b.status !== 'active') return b.price;
  const yearsLeft = Math.max(0, (b.maturity - s.week) / 52);
  const y = bondYield(s, b);
  // купоны 2 раза в год
  const n = Math.max(1, Math.ceil(yearsLeft * 2));
  const cpn = (b.face * b.coupon) / 2;
  let pv = 0;
  for (let i = 1; i <= n; i++) {
    const tt = yearsLeft - (n - i) / 2;
    pv += cpn / Math.pow(1 + y, Math.max(tt, 0.01));
  }
  pv += b.face / Math.pow(1 + y, Math.max(yearsLeft, 0.01));
  return Math.max(1, Math.round(pv));
}

export function bondYield(s: GameState, b: Bond): number {
  const yearsLeft = Math.max(0.05, (b.maturity - s.week) / 52);
  const slope = s.macro.yield10 - s.macro.keyRate;
  const gov = s.macro.keyRate + (slope * Math.min(yearsLeft, 10)) / 10;
  if (b.issuer === 'gov') return Math.max(0.002, gov);
  return Math.max(0.005, gov + RATING_SPREAD[b.rating] * (1 + s.macro.creditTight * 2));
}

/** Дюрация Маколея, годы */
export function duration(s: GameState, b: Bond): number {
  const yearsLeft = Math.max(0, (b.maturity - s.week) / 52);
  const y = bondYield(s, b);
  const n = Math.max(1, Math.ceil(yearsLeft * 2));
  const cpn = (b.face * b.coupon) / 2;
  let pv = 0;
  let w = 0;
  for (let i = 1; i <= n; i++) {
    const tt = yearsLeft - (n - i) / 2;
    const cf = cpn + (i === n ? b.face : 0);
    const d = cf / Math.pow(1 + y, Math.max(tt, 0.01));
    pv += d;
    w += d * Math.max(tt, 0);
  }
  return pv > 0 ? w / pv : 0;
}

function stepBond(c: Ctx, b: Bond, r: Rng) {
  const s = c.s;
  if (b.status !== 'active') return;
  const holders = s.holdings.filter((h) => h.kind === 'bond' && h.ref === b.id);
  // купоны раз в полгода
  if ((b.maturity - s.week) % 26 === 0 && s.week !== b.maturity && s.week > 0) {
    const tax = PROFILE_TAX(s).capGains;
    for (const h of holders) {
      const gross = Math.round((b.face * b.coupon) / 2) * h.qty;
      const net = Math.round(gross * (1 - tax));
      flow(c, h.acc, net, 'coupon', t('tx.coupon', { name: b.name }), b.name, b.id);
      s.player.year.taxesPaid += gross - net;
    }
  }
  // дефолт
  const crisis = s.macro.hidden.phase === 'crisis';
  const def = s.crisis ? CRISIS[s.crisis.templateId] : null;
  let defaulted = false;
  if (b.issuer === 'corp') {
    const pd = (RATING_PD[b.rating] / 52) * (crisis ? 6 : 1) * (1 + s.macro.creditTight);
    if (r.chance(pd)) defaulted = true;
  } else if (def?.govDefault && crisis && s.week === s.crisis!.impact + 2 && (b.maturity - s.week) < 52 * 4) {
    defaulted = true;
  }
  if (defaulted) {
    const recovery = b.issuer === 'gov' ? 0.4 : 0.3;
    b.status = 'defaulted';
    b.price = Math.round(b.face * recovery);
    news(c, 'company', 'news.bondDefault', { name: b.name });
    for (const h of holders) {
      flow(c, h.acc, b.price * h.qty, 'trade', t('tx.bondRecovery', { name: b.name }), b.name, b.id);
      s.stats.bondDefaults = (s.stats.bondDefaults ?? 0) + 1;
    }
    s.holdings = s.holdings.filter((h) => !(h.kind === 'bond' && h.ref === b.id));
    reissue(s, b);
    return;
  }
  if (s.week >= b.maturity) {
    for (const h of holders) {
      const coupon = Math.round((b.face * b.coupon) / 2) * h.qty;
      flow(c, h.acc, b.face * h.qty + coupon, 'coupon', t('tx.bondMaturity', { name: b.name }), b.name, b.id);
    }
    s.holdings = s.holdings.filter((h) => !(h.kind === 'bond' && h.ref === b.id));
    b.status = 'matured';
    reissue(s, b);
    return;
  }
  b.price = bondPrice(s, b);
}

/** Погашенный выпуск заменяется новым с тем же сроком по текущей ставке */
function reissue(s: GameState, old: Bond) {
  const years = Number(old.name.match(/(\d+)/)?.[1] ?? 3);
  const tenor = old.issuer === 'gov' ? years : old.tenor ?? ((s.stats['tenor_' + old.id] as number) || 3);
  // id выпуска зависит только от мира (неделя и место в списке), а не от счётчика игрока:
  // иначе мир «параллельного тебя» расходился бы с настоящим
  const idx = s.market.bonds.findIndex((x) => x.id === old.id);
  const b: Bond = { ...old, id: `g-${s.week.toString(36)}-${idx}`, maturity: s.week + Math.round(tenor * 52), status: 'active', coupon: 0, price: old.face };
  if (old.issuer === 'corp') b.tenor = tenor;
  b.coupon = Math.round(bondYield(s, b) * 1000) / 1000;
  b.price = bondPrice(s, b);
  s.market.bonds = s.market.bonds.map((x) => (x.id === old.id ? b : x));
}

function cryptoHack(c: Ctx) {
  const s = c.s;
  const hs = s.holdings.filter((h) => h.kind === 'crypto');
  news(c, 'company', 'news.cryptoHack');
  for (const h of hs) {
    h.qty = Math.floor(h.qty * 0.6);
    s.stats.hacked = 1;
  }
}

export function holdingPrice(s: GameState, h: Holding): Money {
  switch (h.kind) {
    case 'stock': {
      const co = s.companies.find((x) => x.id === h.ref);
      return co ? co.price : 0;
    }
    case 'bond': {
      const b = s.market.bonds.find((x) => x.id === h.ref);
      return b ? b.price : 0;
    }
    case 'fund':
      return h.ref === 'index' ? s.market.indexFundNav : h.ref === 'bonds' ? s.market.bondFundNav : s.market.goldFundNav;
    case 'gold':
      return s.market.gold;
    case 'crypto': {
      const coin = s.market.coins.find((x) => x.id === h.ref);
      return coin ? coin.price : 0;
    }
    case 'p2p':
      return 1;
    case 'venture':
      return 1;
  }
}

export function holdingValue(s: GameState, h: Holding): Money {
  if (h.kind === 'p2p' || h.kind === 'venture') return h.cost;
  if (h.kind === 'crypto') return Math.round((holdingPrice(s, h) * h.qty) / 1e4);
  return holdingPrice(s, h) * h.qty;
}

/** Состояние брокерского счёта для маржи */
export function brokerState(s: GameState, accId: string) {
  const a = acc(s, accId);
  let long = 0;
  let short = 0;
  for (const h of s.holdings) {
    if (h.acc !== accId) continue;
    const v = holdingValue(s, h);
    if (v >= 0) long += v;
    else short += -v;
  }
  const cash = a ? a.bal : 0;
  const equity = cash + long - short;
  const gross = long + short + Math.max(0, -cash);
  const level = gross > 0 ? equity / (long + short) : 1;
  const buyingPower = Math.max(0, equity * MARGIN_LEVERAGE - (long + short));
  return { cash, long, short, equity, gross, level, buyingPower };
}

function processOrders(c: Ctx) {
  const s = c.s;
  const keep = [];
  for (const o of s.orders) {
    const co = s.companies.find((x) => x.id === o.ref);
    if (!co || co.status !== 'listed') continue;
    const { o: open, h, l } = co.bar;
    let fill: Money | null = null;
    if (o.side === 'buy' && o.type === 'limit' && l <= o.price) fill = Math.min(open, o.price);
    if (o.side === 'sell' && o.type === 'limit' && h >= o.price) fill = Math.max(open, o.price);
    if (o.side === 'sell' && o.type === 'stop' && l <= o.price) fill = Math.min(open, o.price);
    if (o.side === 'buy' && o.type === 'stop' && h >= o.price) fill = Math.max(open, o.price);
    if (fill !== null) {
      execTrade(c, o.acc, co, o.side, o.qty, fill, 'tx.orderFill');
      news(c, 'player', 'news.orderFilled', { ticker: co.ticker }, co.id);
    } else if (s.week - o.created < 13) keep.push(o);
  }
  s.orders = keep;
}

/** Исполнение сделки по акции. qty > 0. Для продажи без позиции открывает шорт. */
export function execTrade(c: Ctx, accId: string, co: Company, side: 'buy' | 'sell', qty: number, price: Money, reasonKey = 'tx.trade') {
  const s = c.s;
  const fee = Math.max(Math.round(price * qty * FEE), 100);
  let h = s.holdings.find((x) => x.acc === accId && x.kind === 'stock' && x.ref === co.id);
  const isIis = acc(s, accId)?.kind === 'iis';
  if (side === 'buy') {
    const cost = price * qty + fee;
    flow(c, accId, -cost, 'trade', t(reasonKey, { side: 'buy', ticker: co.ticker, qty }), 'Биржа', co.id);
    if (!h) {
      h = { id: newId(s, 'h'), acc: accId, kind: 'stock', ref: co.id, qty: 0, cost: 0, opened: s.week };
      s.holdings.push(h);
    }
    if (h.qty < 0) {
      // закрытие шорта
      const closeQty = Math.min(qty, -h.qty);
      const avg = h.cost / -h.qty;
      const pnl = Math.round((avg - price) * closeQty);
      h.cost -= Math.round(avg * closeQty);
      h.qty += closeQty;
      s.player.year.realizedGains += pnl;
      if (qty > closeQty) {
        h.qty += qty - closeQty;
        h.cost += price * (qty - closeQty);
      }
    } else {
      h.qty += qty;
      h.cost += price * qty + fee;
    }
  } else {
    const proceeds = price * qty - fee;
    if (!h) {
      h = { id: newId(s, 'h'), acc: accId, kind: 'stock', ref: co.id, qty: 0, cost: 0, opened: s.week };
      s.holdings.push(h);
    }
    let tax = 0;
    if (h.qty > 0) {
      const sellQty = Math.min(qty, h.qty);
      const avg = h.cost / h.qty;
      const gain = Math.round((price - avg) * sellQty - fee);
      h.cost -= Math.round(avg * sellQty);
      h.qty -= sellQty;
      s.player.year.realizedGains += gain;
      if (gain > 0 && !isIis) tax = Math.round(gain * PROFILE_TAX(s).capGains);
      if (qty > sellQty) {
        h.qty -= qty - sellQty;
        h.cost += price * (qty - sellQty);
      }
    } else {
      h.qty -= qty;
      h.cost += price * qty;
    }
    flow(c, accId, proceeds, 'trade', t(reasonKey, { side: 'sell', ticker: co.ticker, qty }), 'Биржа', co.id);
    if (tax > 0) {
      flow(c, accId, -tax, 'tax', t('tx.capGainsTax', { ticker: co.ticker }), 'Налоговая', co.id);
      s.player.year.taxesPaid += tax;
    }
  }
  s.stats.trades = (s.stats.trades ?? 0) + 1;
  if (h.qty === 0) s.holdings = s.holdings.filter((x) => x !== h);
}

function marginInterest(c: Ctx) {
  const s = c.s;
  for (const a of s.accounts) {
    if (a.kind !== 'broker' || a.closed) continue;
    if (a.bal < 0) {
      const fee = Math.round((-a.bal * (s.macro.keyRate + 0.06)) / 52);
      flow(c, a.id, -fee, 'interest', t('tx.marginInterest'), a.name);
    }
    let shortVal = 0;
    for (const h of s.holdings) if (h.acc === a.id && h.qty < 0) shortVal += -holdingValue(s, h);
    if (shortVal > 0) flow(c, a.id, -Math.round((shortVal * 0.08) / 52), 'fee', t('tx.shortFee'), a.name);
  }
}

/** Маржин-колл: в эту неделю предупреждение, на следующей — принудительное закрытие по худшей цене. */
export function checkMargin(c: Ctx) {
  const s = c.s;
  for (const a of s.accounts) {
    if (a.kind !== 'broker' || a.closed) continue;
    const st = brokerState(s, a.id);
    if (st.gross <= 0 || (st.long + st.short === 0)) continue;
    if (st.level < MARGIN_MAINT) {
      if (s.stats.marginCallWeek === s.week - 1) {
        liquidate(c, a.id);
        s.stats.marginCallWeek = -10;
      } else {
        s.stats.marginCallWeek = s.week;
        s.stats.marginCalls = (s.stats.marginCalls ?? 0) + 1;
        c.stops.add('marginCall');
      }
    } else if (s.stats.marginCallWeek === s.week - 1) {
      s.stats.marginCallWeek = -10;
    }
  }
}

function liquidate(c: Ctx, accId: string) {
  const s = c.s;
  const hs = s.holdings.filter((h) => h.acc === accId && h.kind === 'stock').sort((a, b) => Math.abs(holdingValue(s, b)) - Math.abs(holdingValue(s, a)));
  for (const h of hs) {
    const st = brokerState(s, accId);
    if (st.level >= 0.4 && st.cash >= 0) break;
    const co = s.companies.find((x) => x.id === h.ref)!;
    if (h.qty > 0) execTrade(c, accId, co, 'sell', h.qty, co.bar.l, 'tx.forcedClose');
    else execTrade(c, accId, co, 'buy', -h.qty, co.bar.h, 'tx.forcedClose');
  }
  news(c, 'player', 'news.liquidated');
  s.stats.liquidations = (s.stats.liquidations ?? 0) + 1;
}
