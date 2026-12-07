import type { AssetClass, Cause, GameState, Money, TickResult, Tx, TxKind, WeekReport } from './types';
import { makeCtx, t } from './ctx';
import { stepMacro, crisisDrift } from './macro';
import { stepMarket, checkMargin, holdingPrice } from './market';
import { stepPlayer } from './player';
import { stepShop } from './shop';
import { stepBusinesses, stepListings, bizValuation } from './business';
import { stepBanking } from './banking';
import { stepRealEstate } from './realestate';
import { stepAlt } from './alt';
import { stepEvents } from './events';
import { stepBankruptcy } from './bankruptcy';
import { stepScoring } from './scoring';
import { breakdown, fxRate } from './valuation';

/**
 * Один ход = одна неделя. Чистая функция: на вход состояние, на выход новое состояние,
 * операции журнала и отчёт «почему изменился капитал». Порядок модулей фиксирован,
 * от него зависит воспроизводимость по seed.
 */

const CASH_LABEL: Partial<Record<TxKind, string>> = {
  salary: 'cause.salary', living: 'cause.living', tax: 'cause.tax', interest: 'cause.interest', dividend: 'cause.dividend',
  coupon: 'cause.coupon', fee: 'cause.fee', business: 'cause.business', rent: 'cause.rent', event: 'cause.event',
  fx: 'cause.fx', property: 'cause.property', deal: 'cause.deal',
};
/** Обмен активов и движение основного долга не меняют капитал напрямую */
const NEUTRAL: TxKind[] = ['trade', 'transfer', 'loan'];

interface PriceSnap {
  holdings: Map<string, Money>;
  props: Map<string, Money>;
  biz: Map<string, Money>;
  fx: Record<string, number>;
}

function snapPrices(s: GameState): PriceSnap {
  const holdings = new Map<string, Money>();
  for (const h of s.holdings) holdings.set(h.id, holdingPrice(s, h));
  const props = new Map<string, Money>();
  for (const p of s.properties) props.set(p.id, p.value);
  const biz = new Map<string, Money>();
  for (const b of s.businesses) if (b.stage !== 'closed') biz.set(b.id, bizValuation(s, b));
  return { holdings, props, biz, fx: { ...s.macro.fx } };
}

/** Сумма внутренних проводок операции в валюте профиля */
function txAmount(s: GameState, tx: Tx): Money {
  let v = 0;
  for (const p of tx.postings) {
    if (p.acc.startsWith('ext:')) continue;
    const a = s.accounts.find((x) => x.id === p.acc);
    v += Math.round(p.amt * fxRate(s, a?.cur ?? 'RUB'));
  }
  return v;
}

function revaluation(s: GameState, before: PriceSnap): Partial<Record<AssetClass, Money>> {
  const out: Partial<Record<AssetClass, Money>> = {};
  const add = (k: AssetClass, v: number) => (out[k] = (out[k] ?? 0) + Math.round(v));
  for (const h of s.holdings) {
    const p0 = before.holdings.get(h.id);
    if (p0 === undefined || h.kind === 'p2p' || h.kind === 'venture') continue;
    const dp = holdingPrice(s, h) - p0;
    const qty = h.kind === 'crypto' ? h.qty / 1e4 : h.qty;
    const k: AssetClass = h.kind === 'stock' ? 'stocks' : h.kind === 'bond' ? 'bonds' : h.kind === 'fund' ? 'funds' : h.kind === 'gold' ? 'gold' : 'crypto';
    add(k, dp * qty);
  }
  for (const p of s.properties) {
    const v0 = before.props.get(p.id);
    if (v0 !== undefined) add('realEstate', (p.value - v0) * 0.97);
  }
  for (const b of s.businesses) {
    const v0 = before.biz.get(b.id);
    if (v0 !== undefined && b.stage !== 'closed') add('business', bizValuation(s, b) - v0);
  }
  for (const a of s.accounts) {
    if (a.closed || a.cur === (s.profile === 'RUB' ? 'RUB' : 'USD')) continue;
    add('fx', a.bal * ((s.macro.fx[a.cur] ?? 1) - (before.fx[a.cur] ?? 1)));
  }
  return out;
}

const REVAL_LABEL: Record<AssetClass, string> = {
  cash: 'cause.reval.cash', deposits: 'cause.reval.deposits', stocks: 'cause.reval.stocks', bonds: 'cause.reval.bonds', funds: 'cause.reval.funds',
  fx: 'cause.reval.fx', gold: 'cause.reval.gold', crypto: 'cause.reval.crypto', realEstate: 'cause.reval.realEstate', business: 'cause.reval.business',
  alt: 'cause.reval.alt', items: 'cause.reval.items',
};

/** Статусные вещи: машина дешевеет ~15% в год, часы держат цену, искусство случайно. */
function depreciateItems(s: GameState) {
  if (s.week % 4 !== 0) return;
  for (const it of s.player.items) {
    if (it.model) continue; // вещи из каталога переоценивает stepShop
    const k = it.kind === 'car' ? Math.pow(0.85, 4 / 52) : it.kind === 'watch' ? Math.pow(1 + s.macro.inflationYoY * 0.8, 4 / 52) : Math.pow(1.02, 4 / 52) * (1 + (((s.week * 7919 + it.boughtWeek) % 13) - 6) / 200);
    it.value = Math.round(it.value * k);
  }
}

export interface TickOpts {
  checkInvariants?: boolean;
}

export function tick(prev: GameState, opts: TickOpts = {}): TickResult {
  const s: GameState = structuredClone(prev);
  const empty: WeekReport = { week: s.week, nwStart: 0, nwEnd: 0, causes: [], stops: ['gameOver'], milestones: [], newAchievements: [], txCount: 0 };
  if (s.gameOver) return { state: s, txs: [], report: empty };

  const bStart = breakdown(s);
  const prices = snapPrices(s);
  const balStart = new Map(s.accounts.map((a) => [a.id, a.bal]));

  s.week += 1;
  const c = makeCtx(s);
  const newAch: string[] = [];

  stepMacro(c);
  crisisDrift(c);
  stepMarket(c);
  checkMargin(c);
  stepPlayer(c);
  depreciateItems(s);
  stepShop(c);
  if (!s.gameOver) {
    stepBusinesses(c);
    stepListings(c);
    stepBanking(c);
    stepRealEstate(c);
    stepAlt(c);
    stepEvents(c);
    stepBankruptcy(c);
  }
  stepScoring(c, newAch);

  // ── отчёт недели
  const bEnd = breakdown(s);
  const byKind = new Map<string, Money>();
  for (const tx of c.txs) {
    if (NEUTRAL.includes(tx.kind)) {
      // у сделок с бумагами в сумме сидит комиссия; её видно через переоценку и «прочее»
      continue;
    }
    const v = txAmount(s, tx);
    if (v === 0) continue;
    const label = CASH_LABEL[tx.kind] ?? 'cause.other';
    byKind.set(label, (byKind.get(label) ?? 0) + v);
  }
  const causes: Cause[] = [];
  for (const [k, v] of byKind) causes.push({ label: t(k), amt: v, src: 'cash' });
  const rv = revaluation(s, prices);
  for (const [k, v] of Object.entries(rv)) if (v) causes.push({ label: t(REVAL_LABEL[k as AssetClass]), amt: v, src: 'reval' });
  const explained = causes.reduce((a, x) => a + x.amt, 0);
  const rest = bEnd.nw - bStart.nw - explained;
  if (Math.abs(rest) >= 100) causes.push({ label: t('cause.other'), amt: rest, src: 'reval' });
  causes.sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt));

  const report: WeekReport = {
    week: s.week,
    nwStart: bStart.nw,
    nwEnd: bEnd.nw,
    causes,
    stops: [...c.stops],
    milestones: c.milestones,
    newAchievements: newAch,
    txCount: c.txs.length,
  };

  if (opts.checkInvariants) checkInvariants(s, balStart, c.txs);
  return { state: s, txs: c.txs, report };
}

/** Инварианты: журнал объясняет каждый рубль, нет NaN, все суммы целые. */
export function checkInvariants(s: GameState, balStart: Map<string, Money>, txs: Tx[]) {
  const delta = new Map<string, Money>();
  for (const tx of txs) {
    let sum = 0;
    for (const p of tx.postings) {
      if (!Number.isSafeInteger(p.amt)) throw new Error(`invariant: non-integer posting in ${tx.reason.key}`);
      sum += p.amt;
      if (!p.acc.startsWith('ext:')) delta.set(p.acc, (delta.get(p.acc) ?? 0) + p.amt);
    }
    if (sum !== 0) throw new Error(`invariant: unbalanced tx ${tx.reason.key} sum=${sum}`);
  }
  for (const a of s.accounts) {
    const d = a.bal - (balStart.get(a.id) ?? 0);
    if (d !== (delta.get(a.id) ?? 0)) throw new Error(`invariant: account ${a.id} (${a.kind}) changed by ${d}, ledger says ${delta.get(a.id) ?? 0}`);
    if (!Number.isSafeInteger(a.bal)) throw new Error(`invariant: account ${a.id} balance ${a.bal}`);
  }
  const bad = findNaN(s, 'state', 0);
  if (bad) throw new Error('invariant: NaN at ' + bad);
}

function findNaN(x: unknown, path: string, depth: number): string | null {
  if (depth > 6) return null;
  if (typeof x === 'number') return Number.isFinite(x) ? null : path;
  if (Array.isArray(x)) {
    for (let i = 0; i < x.length; i++) {
      const r = findNaN(x[i], path + '[' + i + ']', depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      const r = findNaN(v, path + '.' + k, depth + 1);
      if (r) return r;
    }
  }
  return null;
}
