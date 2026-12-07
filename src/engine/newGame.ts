import type { Account, Bank, BackgroundId, Bond, CityType, Company, Difficulty, GameState, GoalId, ProfileId, Sector, DemandSector, Cur } from './types';
import { rng, Rng } from './rng';
import { PROFILES, BACKGROUNDS, loc } from '../config/profiles';
import { COMPANIES, COINS, GOV_BONDS, CORP_BONDS } from '../config/market';
import { fairValue, priceOf, bondYield, bondPrice } from './market';
import { phaseLen } from './macro';
import { nextMeeting } from './calendar';
import { salaryFor } from './player';
import { breakdown } from './valuation';
import { creditScore } from './banking';

export const SAVE_VERSION = 3;

export interface NewGameOpts {
  name: string;
  age?: number;
  city: CityType;
  profile: ProfileId;
  background: BackgroundId;
  difficulty: Difficulty;
  goal: GoalId;
  seed?: number;
  scenarioId?: string | null;
  rules?: GameState['rules'];
  startCapital?: number; // в единицах валюты, для сценариев
}

const SECTORS: Sector[] = ['banks', 'oilgas', 'metals', 'retail', 'it', 'telecom', 'development', 'consumer'];
const DEMANDS: DemandSector[] = ['essentials', 'cafe', 'services', 'luxury', 'discount', 'online', 'b2b', 'auto'];

function translit(s: string): string {
  const m: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
  return s
    .split('')
    .map((ch) => {
      const lo = ch.toLowerCase();
      const tr = m[lo];
      if (tr === undefined) return ch;
      return ch === lo ? tr : tr.charAt(0).toUpperCase() + tr.slice(1);
    })
    .join('')
    .toUpperCase();
}

/** История цены назад на 52 недели: случайное блуждание, заканчивающееся текущей ценой. */
function backHistory(r: Rng, price: number, vol: number, drift: number, n = 52): number[] {
  const out: number[] = [price];
  let p = price;
  for (let i = 1; i < n; i++) {
    p = p / Math.exp(drift / 52 + r.t(4) * (vol / Math.sqrt(52)) * 0.8);
    out.push(Math.max(1, Math.round(p)));
  }
  return out.reverse();
}

export function createGame(o: NewGameOpts): GameState {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const P = PROFILES[o.profile];
  const bg = BACKGROUNDS[o.background];
  const r = rng(seed, 0, 'init');
  const city = P.city[o.city];

  const fx = { RUB: 1, USD: 1, EUR: 1 } as Record<Cur, number>;
  for (const [k, v] of Object.entries(P.fxStart)) fx[k as Cur] = v!;
  if (o.profile === 'USD') fx.RUB = 1 / 90;

  const s: GameState = {
    version: SAVE_VERSION,
    seed,
    scenarioId: o.scenarioId ?? null,
    startDate: '2026-01-05',
    week: 0,
    difficulty: o.difficulty,
    profile: o.profile,
    goal: o.goal,
    rules: o.rules ?? {},
    player: {
      name: o.name || 'Игрок',
      nameLatin: translit(o.name || 'Igrok'),
      ageAtStart: o.age ?? bg.age,
      background: o.background,
      city: o.city,
      job: null,
      jobSearch: null,
      retired: false,
      livingLevel: bg.startLevel,
      startLevel: bg.startLevel,
      baseHousing: Math.round(P.expenses[o.background] * P.housingShare[o.background] * city.rent * 100),
      baseOther: Math.round(P.expenses[o.background] * (1 - P.housingShare[o.background]) * city.costs * 100),
      housingCpi: 1,
      ownsHome: false,
      stress: o.background === 'programmer' ? 35 : 20,
      weeksHighStress: 0,
      vacationUntil: -1,
      skills: { finance: 0, sales: 0, management: 0, it: 0, negotiation: 0, ...bg.skills },
      credit: {
        score: 560,
        firstCreditWeek: o.background === 'student' ? null : -150,
        onTime: o.background === 'student' ? 0 : 12,
        late: 0,
        apps: [],
        defaults: 0,
        badUntil: null,
      },
      managementBanUntil: null,
      items: [],
      career: { rank: 0, since: 0, askedWeek: null },
      dream: null,
      iisYearContrib: 0,
      iisOpenedWeek: null,
      deductionPending: 0,
      year: { salaryGross: 0, depositInterest: 0, taxesPaid: 0, realizedGains: 0, dividends: 0 },
    },
    macro: {
      inflationYoY: P.baseInflation,
      cpi: 1,
      keyRate: P.startKeyRate,
      nextMeetingWeek: nextMeeting(0),
      rateForecast: null,
      gdpIndex: 1,
      outputGap: 0.3,
      unemployment: 0.045,
      demand: Object.fromEntries(DEMANDS.map((d) => [d, 1])) as Record<DemandSector, number>,
      fx,
      oil: 75,
      housingIndex: 1,
      yield10: P.startKeyRate + 0.012,
      signals: [],
      hidden: { phase: 'growth', phaseStart: -r.int(10, 70), phaseLen: 0, falseSignalUntil: -1 },
      importCost: 1,
      creditTight: 0,
    },
    crisis: null,
    crisesDone: [],
    companies: [],
    market: {
      sentiment: 0,
      sentimentTarget: 0,
      valueRet: 0,
      sector: Object.fromEntries(SECTORS.map((x) => [x, 0])) as Record<Sector, number>,
      sectorTarget: Object.fromEntries(SECTORS.map((x) => [x, 0])) as Record<Sector, number>,
      index: 1000,
      indexHistory: [],
      indexFundNav: loc(P, 1000),
      bondFundNav: loc(P, 1000),
      goldFundNav: loc(P, 1000),
      gold: 0,
      goldHistory: [],
      coins: [],
      bonds: [],
    },
    banks: [],
    accounts: [],
    loans: [],
    holdings: [],
    orders: [],
    properties: [],
    propertyOffers: [],
    businesses: [],
    listings: [],
    deals: [],
    altOffers: [],
    events: { active: [], last: {}, lastAny: -10, lastMajor: -10, pity: 0, pyramid: null },
    scheduled: [],
    rival: { name: r.pick(P.rivalNames), strategy: r.chance(0.5) ? 'aggressive' : 'cautious', netWorth: 0, businesses: 0, history: [] },
    autoRules: { reinvestDividends: false, salaryToSavingsPct: 0, minCushionMonths: 3, minorPolicy: 'auto' },
    news: [],
    history: [],
    achievements: [],
    stats: {},
    yearReports: [],
    reviews: [],
    mentor: { done: [], skipped: false },
    bankruptcy: null,
    gameOver: null,
    franchisees: 0,
    mgmtCompany: false,
    ipoDone: false,
    nextId: 100,
  };
  s.macro.hidden.phaseLen = Math.max(-s.macro.hidden.phaseStart + 20, phaseLen(s, 'growth', r));

  // ── банки: первый (карта) надёжный, один из остальных слабый
  const weak = r.int(1, 3);
  s.banks = P.bankNames.map((name, i): Bank => ({
    id: 'bank' + i,
    name,
    status: 'active',
    depSpread: i === 0 ? 0.03 : i === weak ? 0.0 : r.range(0.01, 0.025),
    loanSpread: i === 0 ? 0.01 : i === weak ? 0.02 : r.range(0, 0.015),
    hidden: { reliability: i === 0 ? 0.995 : i === weak ? r.range(0.35, 0.6) : r.range(0.85, 0.97) },
  }));

  // ── работа и стартовые деньги
  s.player.job = { title: bg.job, employer: r.pick(P.employers), monthly: salaryFor(s), fte: 1, hiredWeek: -52, lastIndexWeek: 0 };
  s.player.credit.score = creditScore(s);
  const start = Math.round((o.startCapital ?? P.startCapital) * 100);
  const cardAcc: Account = { id: 'a1', kind: 'card', cur: P.cur, bal: start, name: 'Карта ' + P.bankNames[0], bankId: 'bank0', opened: 0, accrued: 0 };
  s.accounts.push(cardAcc);
  s.stats.startCapital = start;

  // ── компании
  let cap0 = 0;
  const backIdx: number[] = new Array(52).fill(0);
  COMPANIES.forEach((d, i) => {
    const cr = rng(seed, 0, 'coinit', d.ticker);
    const revQ = Math.round(loc(P, d.revenue * 1e9) / 4);
    const co: Company = {
      id: 'c' + i,
      ticker: d.ticker,
      name: o.profile === 'USD' ? d.nameEn : d.name,
      sector: d.sector,
      shares: 1,
      beta: d.beta,
      vol: d.vol,
      revenueQ: revQ,
      marginQ: d.margin,
      baseMargin: d.margin,
      growth: d.growth,
      debt: Math.round(revQ * 4 * d.debtRatio),
      equity: Math.round(revQ * 4 * 0.6),
      payout: d.payout,
      divSuspended: false,
      reports: [],
      reportOffset: cr.int(1, 13),
      consensus: null,
      price: 0,
      prevPrice: 0,
      bar: { o: 0, h: 0, l: 0, c: 0, path: [] },
      history: [],
      pl: { fair: 0, market: 0, sector: 0, idio: 0, news: 0, style: 0 },
      plPrev: { fair: 0, market: 0, sector: 0, idio: 0, news: 0, style: 0 },
      lastDiv: 0,
      status: 'listed',
      isPlayer: false,
      hidden: { problem: d.problem ?? 'none', revealWeek: d.problem === 'fraud' ? cr.int(120, 360) : d.problem === 'hiddenDebt' ? cr.int(200, 480) : -1 },
    };
    // 4 прошлых отчёта
    for (let q = 4; q >= 1; q--) {
      const w = co.reportOffset - q * 13;
      const rev = Math.round(revQ * Math.pow(1 + d.growth, -q / 4) * Math.exp(cr.normal() * 0.03));
      const net = Math.round(rev * (d.margin + cr.normal() * 0.015));
      co.reports.push({ week: w, revenue: rev, net, consensus: Math.round(rev * d.margin) });
    }
    const price0 = loc(P, d.price0) * (o.profile === 'USD' ? 1 : 1);
    co.shares = Math.max(1000, Math.round(fairValue(s, co) / price0));
    co.pl.fair = Math.log(fairValue(s, co) / co.shares);
    co.pl.idio = cr.normal() * 0.05;
    co.plPrev = { ...co.pl };
    co.price = priceOf(co);
    co.prevPrice = co.price;
    co.bar = { o: co.price, h: co.price, l: co.price, c: co.price, path: [co.price, co.price, co.price, co.price, co.price] };
    co.history = backHistory(cr, co.price, Math.sqrt(Math.pow(0.18 * d.beta, 2) + d.vol * d.vol), d.growth + 0.04);
    co.history.forEach((p, k) => (backIdx[k] += p * co.shares));
    cap0 += co.price * co.shares;
    s.companies.push(co);
  });
  s.stats.cap0 = cap0;
  s.market.indexHistory = backIdx.map((c) => Math.round((1000 * c) / cap0 * 100) / 100);
  s.market.index = 1000;

  // ── золото
  const fxUsd = o.profile === 'RUB' ? s.macro.fx.USD : 1;
  s.market.gold = Math.round(95 * fxUsd * 100);
  s.market.goldHistory = backHistory(r, s.market.gold, 0.15, 0.06);
  s.stats.goldSent = 0;

  // ── крипта
  s.market.coins = COINS.map((cd, i) => {
    const price = loc(P, cd.price);
    return { id: 'k' + i, ticker: cd.ticker, name: cd.name, price, hype: 0, vol: cd.vol, status: 'active' as const, history: backHistory(r, price, cd.vol, 0.3) };
  });

  // ── облигации
  const face = loc(P, 1000);
  const bonds: Bond[] = [];
  GOV_BONDS.forEach((g, i) => {
    const left = Math.max(26, Math.round(g.years * 52 * r.range(0.6, 1)));
    bonds.push({ id: 'g' + i, name: g.name, issuer: 'gov', rating: 'AAA', face, coupon: 0, maturity: left, price: face, status: 'active' });
  });
  CORP_BONDS.forEach((cb, i) => {
    const left = Math.max(26, Math.round(cb.years * 52 * r.range(0.6, 1)));
    const id = 'cb' + i;
    s.stats['tenor_' + id] = cb.years;
    bonds.push({ id, name: cb.name, issuer: 'corp', rating: cb.rating, face, coupon: 0, maturity: left, price: face, status: 'active' });
  });
  for (const b of bonds) {
    b.coupon = Math.round(bondYield(s, b) * 1000) / 1000;
    b.price = bondPrice(s, b);
  }
  s.market.bonds = bonds;
  s.stats.bondY = (s.macro.keyRate + s.macro.yield10) / 2;

  // ── соперник стартует с тем же капиталом
  s.rival.netWorth = start;
  s.rival.history = [start];
  const b = breakdown(s);
  s.history.push({ w: 0, nw: b.nw, real: b.nw, debt: b.debt, cls: b.cls, rival: start, cpi: 1, idx: 1000, rate: s.macro.keyRate, infl: s.macro.inflationYoY, fx: s.macro.fx[P.foreign[0]] ?? 1 });

  return s;
}
