/**
 * Боты для балансировки. Каждый раз в 4 недели принимает решения через те же действия,
 * что и игрок (applyAction), поэтому проверяют и правила, и экономику.
 */
import { applyAction } from '../src/engine/actions';
import { tick } from '../src/engine/tick';
import { createGame, type NewGameOpts } from '../src/engine/newGame';
import { EVENT } from '../src/config/events';
import { PROFILES, loc } from '../src/config/profiles';
import { realNetWorth, netWorth, liquid } from '../src/engine/valuation';
import { livingCost } from '../src/engine/player';
import { monthlyPayments, depositRate } from '../src/engine/banking';
import { annualEarnings } from '../src/engine/market';
import { launchForecast, startCost, timeUse } from '../src/engine/business';
import { TEMPLATES } from '../src/config/businesses';
import type { Action, GameState, Tx } from '../src/engine/types';

export type BotId = 'cash' | 'depositor' | 'indexer' | 'gambler' | 'entrepreneur' | 'debtor' | 'value';
export const BOTS: BotId[] = ['cash', 'depositor', 'indexer', 'gambler', 'entrepreneur', 'debtor', 'value'];

type S = { s: GameState };
const cardOf = (s: GameState) => s.accounts.find((a) => a.kind === 'card')!;
const broker = (s: GameState) => s.accounts.find((a) => a.kind === 'broker' && !a.closed);
const monthNeed = (s: GameState) => livingCost(s).total + monthlyPayments(s);

function act(x: S, a: Action): boolean {
  const r = applyAction(x.s, a);
  if (r.ok) x.s = r.state;
  return r.ok;
}

/** Деньги сверх подушки в N месяцев */
const spare = (s: GameState, months: number) => cardOf(s).bal - monthNeed(s) * months;

function toBroker(x: S, amt: number): string | null {
  if (!broker(x.s)) act(x, { t: 'openBroker' });
  const b = broker(x.s);
  if (!b) return null;
  if (amt > 0) act(x, { t: 'transfer', from: cardOf(x.s).id, to: b.id, amt });
  return b.id;
}

function buyFund(x: S, ref: 'index' | 'bonds', budget: number) {
  const b = toBroker(x, budget);
  if (!b) return;
  const nav = ref === 'index' ? x.s.market.indexFundNav : x.s.market.bondFundNav;
  const bal = x.s.accounts.find((a) => a.id === b)!.bal;
  const qty = Math.floor((bal * 0.995) / (nav * 1.001));
  if (qty > 0) act(x, { t: 'buy', acc: b, kind: 'fund', ref, qty });
}

function payDebts(x: S) {
  for (const l of x.s.loans.filter((l) => !l.closed && l.kind !== 'mortgage')) {
    const free = spare(x.s, 2);
    if (free <= 0) break;
    const amt = Math.min(free, l.balance);
    if (l.kind === 'card') act(x, { t: 'cardRepay', loanId: l.id, amt });
    else act(x, { t: 'loanPrepay', loanId: l.id, amt, mode: 'term' });
  }
}

const goals = new Map<number, number>();
const nextGoal = (s: GameState) => (s.businesses.filter((b) => b.stage !== 'closed').length < 5 ? goals.get(s.seed) ?? 0 : 0);

const policies: Record<BotId, (x: S) => void> = {
  cash: () => {},
  depositor: (x) => {
    let free = spare(x.s, 3);
    if (free < 1_000_000) return;
    // разумный вкладчик: не больше страхового лимита в одном банке, сначала самые доходные
    const P = PROFILES[x.s.profile];
    const limit = loc(P, P.insurance * P.ppp) * 0.9;
    const banks = x.s.banks.filter((b) => b.status === 'active').sort((a, b) => depositRate(x.s, b, 12) - depositRate(x.s, a, 12));
    for (const b of banks) {
      const inBank = x.s.accounts.filter((a) => !a.closed && a.bankId === b.id && (a.kind === 'deposit' || a.kind === 'savings')).reduce((y, a) => y + a.bal, 0);
      const amt = Math.min(free, limit - inBank);
      if (amt >= 1_000_000 && act(x, { t: 'openDeposit', bankId: b.id, amt, months: 12 })) free -= amt;
      if (free < 1_000_000) break;
    }
  },
  indexer: (x) => {
    payDebts(x);
    const free = spare(x.s, 3);
    if (free > 500_000) buyFund(x, 'index', free);
  },
  gambler: (x) => {
    // 30% свободных денег в крипту, остальное в одну «горячую» акцию с плечом
    x.s.stats.maxLevel = Math.max(x.s.stats.maxLevel ?? 0, 0);
    const free = spare(x.s, 1);
    if (free < 300_000) return;
    const coins = x.s.market.coins.filter((c) => c.status === 'active').sort((a, b) => b.hype - a.hype);
    if (coins[0]) {
      const qty = Math.floor(((free * 0.3) / coins[0].price) * 1e4 * 0.97);
      if (qty > 0) act(x, { t: 'buy', acc: cardOf(x.s).id, kind: 'crypto', ref: coins[0].id, qty });
    }
    const b = toBroker(x, Math.round(spare(x.s, 1) * 0.95));
    if (!b) return;
    const cos = x.s.companies.filter((c) => c.status === 'listed' && !c.isPlayer).sort((a, b) => b.price / (b.history[b.history.length - 13] ?? b.price) - a.price / (a.history[a.history.length - 13] ?? a.price));
    const co = cos[0];
    const bal = x.s.accounts.find((a) => a.id === b)!.bal;
    for (const mult of [2, 1.5, 1]) {
      const qty = Math.floor((Math.max(0, bal) * mult) / (co.price * 1.01));
      if (qty > 0 && act(x, { t: 'buy', acc: b, kind: 'stock', ref: co.id, qty })) break;
    }
    // фиксирует прибыль, только если бумага выросла на 50%
    for (const h of x.s.holdings.filter((h) => h.kind === 'stock' && h.qty > 0)) {
      const c = x.s.companies.find((y) => y.id === h.ref)!;
      if (c.price * h.qty > h.cost * 1.5) act(x, { t: 'sell', holdingId: h.id, qty: h.qty });
    }
  },
  entrepreneur: (x) => {
    payDebts(x);
    const s = x.s;
    const active = s.businesses.filter((b) => b.stage !== 'closed');
    for (const b of active) {
      const last = b.months.slice(-6);
      // полгода в минусе после разгона — закрыть
      // клиентская база копится долго: судим не раньше чем через год
      if (b.stage !== 'rampup' && b.months.length >= 12 && last.length === 6 && last.every((m) => m.net < 0)) {
        act(x, { t: 'bizClose', id: b.id });
        continue;
      }
      const ba = x.s.accounts.find((a) => a.id === b.acc);
      if (ba && ba.bal < 0 && cardOf(x.s).bal > -ba.bal) act(x, { t: 'bizTransfer', id: b.id, amt: -ba.bal + 1000, dir: 'in' });
      else if (ba && ba.bal > 0) {
        // на счёте бизнеса — месяц расходов; остальное владельцу (и сразу, если на жизнь не хватает)
        const lm = b.months[b.months.length - 1];
        const keep = lm ? Math.max(0, lm.revenue - lm.net) : ba.bal;
        const short = cardOf(x.s).bal < monthNeed(x.s) * 2;
        const floor = short ? keep * 0.3 : keep + 100_000;
        if ((b.stage === 'operating' || short) && ba.bal > floor) act(x, { t: 'bizTransfer', id: b.id, amt: Math.round(ba.bal - (short ? keep * 0.3 : keep)), dir: 'out' });
      }
      // перегруз: на прибыльную точку ставим управляющего
      const mgrCost = loc(PROFILES[x.s.profile], 90_000) * x.s.macro.cpi * 1.3;
      if (!b.manager && timeUse(x.s).total > 60 && last.length >= 3 && last.slice(-3).reduce((a, m) => a + m.net, 0) / 3 > mgrCost * 1.5) act(x, { t: 'bizHireManager', id: b.id });
    }
    const now = x.s.businesses.filter((b) => b.stage !== 'closed');
    if (!now.length && !x.s.player.job && !x.s.player.jobSearch && !x.s.player.retired) act(x, { t: 'jobSearch', fte: 1 });
    // бизнес приносит больше зарплаты — уходим с работы
    const bizMonthly = now.reduce((a, b) => a + b.months.slice(-3).reduce((y, m) => y + m.net, 0) / 3, 0);
    // бизнес кормит не хуже зарплаты и есть подушка на полгода — уходим с работы, чтобы не выгореть
    const steady = now.length && now.every((b) => b.months.length >= 9 && b.months.slice(-6).every((m) => m.net > 0));
    if (x.s.player.job && steady && bizMonthly > x.s.player.job.monthly * 0.8 && liquid(x.s) > monthNeed(x.s) * 6) act(x, { t: 'jobQuit' });
    // расширяться, когда точки в плюсе за последний год (за 3 мес., если моложе) — летний провал не мешает
    const ok = now.every((b) => b.months.length >= 6 && b.months.slice(b.months.length >= 12 ? -12 : -3).reduce((a, m) => a + m.net, 0) > 0);
    // новая точка — только если хватает часов (иначе выгорание бьёт по всем точкам сразу)
    const hoursFree = 60 - timeUse(x.s).total;
    if (ok && now.length < 5 && hoursFree > 0) {
      // выбор по честному плану: максимум прибыли на рубль вложений, с запасом на разгон
      const cands = TEMPLATES.filter((T) => T.id !== 'marketplace' && T.id !== 'saas').map((T) => { const f = launchForecast(x.s, T, false); return { T, p: f.plan, back: f.months[f.months.length - 1] > 0, c: { capex: f.capex, reserve: Math.max(f.reserveNeeded, startCost(x.s, T, false).reserve) } }; })
        .filter((z) => z.T.ownerHours <= hoursFree && z.p.profit > 0 && z.c.capex / z.p.profit <= 24 && z.p.profit >= (x.s.player.job?.monthly ?? 0) * 0.4 && z.c.capex + z.c.reserve <= Math.max(liquid(x.s) * 3, 300_000_00))
        .filter((z) => z.back)
        // окупается по честному прогнозу за 1,5 года → берём самый прибыльный из доступных
        .sort((a, b) => b.p.profit - a.p.profit);
      // копим на лучший доступный по масштабу вариант, мелочь не открываем
      const target = cands[0];
      goals.set(x.s.seed, target ? target.c.capex + target.c.reserve * 1.5 : 0);
      const ready = target && cardOf(x.s).bal > target.c.capex + target.c.reserve * 1.5 + monthNeed(x.s) * 3;
      for (const z of ready ? [target] : []) if (act(x, { t: 'bizOpen', templateId: z.T.id, legal: z.T.staff.length ? 'ip' : 'self', tax: z.T.staff.length ? z.T.defaultTax === 'npd' ? 'usn6' : z.T.defaultTax : 'npd', franchise: false })) break;
    }
    // сверх подушки и суммы, копящейся на следующую точку, — в индекс (деньги не лежат без дела)
    const goal = nextGoal(x.s);
    const free = spare(x.s, 6) - goal;
    if (free > 500_000) buyFund(x, 'index', Math.round(free));
  },
  debtor: (x) => {
    // живёт на ступень выше и закрывает дыры кредитками и потребкредитами
    if (x.s.player.livingLevel < 4) act(x, { t: 'lifestyle', level: Math.min(5, x.s.player.startLevel + 2) });
    if (cardOf(x.s).bal < monthNeed(x.s)) {
      if (!x.s.loans.some((l) => l.kind === 'card' && !l.closed)) act(x, { t: 'loanApply', bankId: 'bank0', kind: 'card', amt: Math.round(monthNeed(x.s) * 2), months: 12 });
      else act(x, { t: 'loanApply', bankId: 'bank1', kind: 'consumer', amt: Math.round(monthNeed(x.s) * 3), months: 24 });
    }
    if (x.s.week % 26 === 0) act(x, { t: 'buyItem', kind: 'car' });
  },
  value: (x) => {
    payDebts(x);
    const free = spare(x.s, 3);
    if (free > 500_000) {
      const b = toBroker(x, free);
      if (!b) return;
      const cand = x.s.companies
        .filter((c) => c.status === 'listed' && !c.isPlayer && annualEarnings(c) > 0)
        .map((c) => ({ c, pe: (c.price * c.shares) / annualEarnings(c), lev: c.equity > 0 ? c.debt / c.equity : 9 }))
        .filter((z) => z.lev < 1.5)
        .sort((a, b) => a.pe - b.pe)
        .slice(0, 5);
      const bal = x.s.accounts.find((a) => a.id === b)!.bal;
      for (const z of cand) {
        const qty = Math.floor((bal / cand.length) * 0.99 / (z.c.price * 1.01));
        if (qty > 0) act(x, { t: 'buy', acc: b, kind: 'stock', ref: z.c.id, qty });
      }
    }
    // продаёт, когда P/E выше 2× отраслевого — упрощённо: прибыль ×2 и выше
    for (const h of x.s.holdings.filter((h) => h.kind === 'stock' && h.qty > 0)) {
      const c = x.s.companies.find((y) => y.id === h.ref)!;
      if (c.status !== 'listed' || c.price * h.qty > h.cost * 2.5) act(x, { t: 'sell', holdingId: h.id, qty: h.qty });
    }
  },
};

export interface RunResult {
  bot: BotId;
  seed: number;
  bg: string;
  profile: string;
  real10: number;
  real30: number;
  nominal30: number;
  bankrupt: boolean;
  gameOver: boolean;
  weeks: number;
  maxDrawdown: number;
  ms: number;
}

export let lastState: GameState | null = null;

export function runBot(bot: BotId, seed: number, opts: Partial<NewGameOpts> = {}, years = 30, onTick?: (s: GameState, txs: Tx[]) => void): RunResult {
  const x: S = { s: createGame({ name: 'Бот', city: 'million', profile: 'RUB', background: 'office', difficulty: 'realistic', goal: 'million', seed, ...opts } as NewGameOpts) };
  goals.delete(seed);
  const real0 = realNetWorth(x.s);
  let real10 = NaN;
  let peak = real0;
  let mdd = 0;
  let bankrupt = false;
  const t0 = Date.now();
  for (let w = 0; w < years * 52 && !x.s.gameOver; w++) {
    for (const ev of [...x.s.events.active]) act(x, { t: 'eventChoose', iid: ev.iid, choice: EVENT[ev.eventId].cautious });
    if (x.s.week % 4 === 0) policies[bot](x);
    const tr = tick(x.s);
    x.s = tr.state;
    onTick?.(x.s, tr.txs);
    if (x.s.bankruptcy || x.s.reviews.some((r) => r.kind === 'bankruptcy')) bankrupt = true;
    const r = realNetWorth(x.s);
    if (x.s.week >= 156) {
      peak = Math.max(peak, r);
      if (peak > 0) mdd = Math.max(mdd, 1 - r / peak);
    } else peak = r;
    if (x.s.week === 520) real10 = r;
  }
  lastState = x.s;
  return { bot, seed, bg: x.s.player.background, profile: x.s.profile, real10: real10 / 100, real30: realNetWorth(x.s) / 100, nominal30: netWorth(x.s) / 100, bankrupt, gameOver: !!x.s.gameOver, weeks: x.s.week, maxDrawdown: mdd, ms: Date.now() - t0 };
}
