import type { Action, Business, GameState, Holding, Money, Preview, StatusItem, T, Tx, Property } from './types';
import type { Ctx } from './ctx';
import { makeCtx, flow, move, t, card, acc, newId, news } from './ctx';
import { rng } from './rng';
import { PROFILES, loc } from '../config/profiles';
import { TEMPLATE, MGMT_CO_MONTHLY } from '../config/businesses';
import { EVENT } from '../config/events';
import { CRISIS } from '../config/crises';
import { approve, issueLoan, savingsRate, depositRate, CARD_BANK, MFO, accountName, bankName, monthlyPayments, dti, closeLoan } from './banking';
import { execTrade, spread, FEE, brokerState, MARGIN_LEVERAGE, holdingPrice, holdingValue } from './market';
import { openBusiness, startCost, makeEmployee, closeBusiness, applyListingIssues, bizValuation, cashForecast, L } from './business';
import { fire, resolve } from './events';
import { fileBankruptcy } from './bankruptcy';
import { propName, propValue } from './realestate';
import { livingCost, askChance, promote, nextCareerStep } from './player';
import { SHOP_ITEM, shopTitle } from '../config/shop';
import { shopPrice, upkeepMonthly } from './shop';
import { unlocked, levelIndex, liquid } from './valuation';
import { PROFILE_TAX } from './tax';
import { annuity } from './money';
import { cushion } from './selectors';

/**
 * Действия игрока. Каждое действие — чистая функция над копией состояния.
 * Ошибка не меняет состояние. Сообщения об ошибках — готовый русский текст для UI.
 */

export interface ActionResult {
  ok: boolean;
  state: GameState;
  txs: Tx[];
  error?: string;
  info?: T;
}

class Refuse extends Error {}
const no = (msg: string): never => {
  throw new Refuse(msg);
};

const R = (s: GameState, rub: number) => Math.round(loc(PROFILES[s.profile], rub) * s.macro.cpi);

function need(c: Ctx, accId: string, amt: Money, what = 'денег') {
  const a = acc(c.s, accId);
  if (!a || a.closed) no('Счёт не найден');
  if (a!.bal < amt) no(`Не хватает ${what}: нужно ${fmt(c.s, amt)}, на счёте ${fmt(c.s, a!.bal)}`);
}

export function fmt(s: GameState, m: Money): string {
  const cur = PROFILES[s.profile].cur;
  const v = Math.round(m / 100);
  return new Intl.NumberFormat('ru-RU').format(v) + (cur === 'RUB' ? ' ₽' : ' $');
}

function ensureAcc(c: Ctx, kind: 'broker' | 'iis' | 'fx', cur?: 'USD' | 'EUR' | 'RUB'): string {
  const s = c.s;
  const P = PROFILES[s.profile];
  let a = s.accounts.find((x) => x.kind === kind && !x.closed && (!cur || x.cur === cur));
  if (!a) {
    a = {
      id: newId(s, 'a'), kind, cur: cur ?? P.cur, bal: 0, bankId: CARD_BANK, opened: s.week, accrued: 0,
      name: kind === 'broker' ? 'Брокерский счёт' : kind === 'iis' ? P.iis.name : 'Валютный счёт ' + cur,
    };
    s.accounts.push(a);
    if (kind === 'iis') s.player.iisOpenedWeek = s.week;
  }
  return a.id;
}

export function applyAction(prev: GameState, a: Action): ActionResult {
  // общая проверка чисел до копирования состояния: суммы — целые неотрицательные, количества конечные
  const nums = a as unknown as Record<string, unknown>;
  for (const k of ['amt', 'price', 'down'] as const) {
    const v = nums[k];
    if (v !== undefined && (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0)) return { ok: false, state: prev, txs: [], error: 'Сумма должна быть целым неотрицательным числом' };
  }
  for (const k of ['qty', 'months', 'years', 'choice', 'level', 'pct'] as const) {
    const v = nums[k];
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) return { ok: false, state: prev, txs: [], error: 'Некорректное число' };
  }
  const s = structuredClone(prev);
  const c = makeCtx(s);
  try {
    const info = run(c, a);
    return { ok: true, state: s, txs: c.txs, info: info ?? undefined };
  } catch (e) {
    if (e instanceof Refuse) return { ok: false, state: prev, txs: [], error: e.message };
    throw e;
  }
}

/** Предпросмотр последствий: применяем к копии и сравниваем ключевые показатели. */
export function previewAction(s: GameState, a: Action): Preview & { error?: string } {
  const r = applyAction(s, a);
  if (!r.ok) return { cashDelta: 0, paymentDelta: 0, dti: dti(s), cushion: cushion(s), warnings: [], error: r.error };
  const n = r.state;
  const warnings: T[] = [];
  const cu = cushion(n);
  if (cu < 1 && cushion(s) >= 1) warnings.push(t('warn.cushionGone'));
  else if (cu < 3 && cushion(s) >= 3) warnings.push(t('warn.cushionLow', { m: cu.toFixed(1) }));
  const d = dti(n);
  if (d > 0.4) warnings.push(t('warn.dti', { pct: Math.round(d * 100) }));
  for (const acc of n.accounts.filter((x) => x.kind === 'broker' && !x.closed)) {
    const st = brokerState(n, acc.id);
    if (st.long + st.short > 0 && st.level < 0.45) warnings.push(t('warn.margin', { pct: Math.round(st.level * 100) }));
  }
  if (n.loans.some((l) => !l.closed && l.kind === 'micro') && !s.loans.some((l) => !l.closed && l.kind === 'micro')) warnings.push(t('warn.micro'));
  return {
    cashDelta: card(n).bal - card(s).bal,
    paymentDelta: monthlyPayments(n) - monthlyPayments(s),
    dti: d,
    cushion: cu,
    warnings,
  };
}

function run(c: Ctx, a: Action): T | null {
  const s = c.s;
  const P = PROFILES[s.profile];
  if (s.gameOver && a.t !== 'dev') no('Игра окончена');
  const cd = card(s);
  switch (a.t) {
    // ───────── счета ─────────
    case 'transfer': {
      const from = acc(s, a.from);
      const to = acc(s, a.to);
      if (!from || !to || from.closed || to.closed) no('Счёт не найден');
      if (a.amt <= 0) no('Сумма должна быть больше нуля');
      if (from!.cur !== to!.cur) no('Счета в разных валютах: используйте обмен валюты');
      if (to!.kind === 'deposit') no('Вклад нельзя пополнить: откройте новый');
      if (from!.kind === 'deposit') no('Деньги со вклада выводятся только закрытием вклада');
      if (from!.kind === 'business' || to!.kind === 'business') no('Для бизнеса используйте вывод и пополнение в карточке бизнеса');
      need(c, from!.id, a.amt);
      if (from!.kind === 'iis') {
        const lock = (s.player.iisOpenedWeek ?? 0) + P.iis.lockYears * 52;
        if (s.week < lock) {
          // досрочный вывод: возврат полученных вычетов
          const back = s.stats.deductions ?? 0;
          if (back > 0) {
            flow(c, from!.id, -Math.min(back, from!.bal - a.amt), 'tax', t('tx.iisPenalty'), 'Налоговая');
            s.stats.deductions = 0;
          }
          s.stats.iisBroken = 1;
        }
      }
      if (to!.kind === 'iis') {
        const left = P.iis.limit * 100 * s.macro.cpi * 3 - s.player.iisYearContrib;
        s.player.iisYearContrib += a.amt;
        void left;
      }
      move(c, from!.id, to!.id, a.amt, 'transfer', t('tx.transfer', { from: from!.name, to: to!.name }));
      return null;
    }
    case 'openSavings': {
      const b = s.banks.find((x) => x.id === a.bankId && x.status === 'active');
      if (!b) no('Банк не работает');
      need(c, cd.id, a.amt);
      const id = newId(s, 'a');
      s.accounts.push({ id, kind: 'savings', cur: P.cur, bal: 0, name: accountName('savings', b!.name), bankId: b!.id, rate: savingsRate(s, b!), opened: s.week, accrued: 0 });
      if (a.amt > 0) move(c, cd.id, id, a.amt, 'transfer', t('tx.toSavings', { bank: b!.name }));
      return t('ok.savings', { rate: +(savingsRate(s, b!) * 100).toFixed(1) });
    }
    case 'openDeposit': {
      const b = s.banks.find((x) => x.id === a.bankId && x.status === 'active');
      if (!b) no('Банк не работает');
      if (a.amt < R(s, 10_000)) no('Минимальный вклад ' + fmt(s, R(s, 10_000)));
      need(c, cd.id, a.amt);
      const rate = depositRate(s, b!, a.months);
      const id = newId(s, 'a');
      s.accounts.push({ id, kind: 'deposit', cur: P.cur, bal: 0, name: accountName('deposit', b!.name, a.months + ' мес'), bankId: b!.id, rate, termEnd: s.week + Math.round((a.months * 52) / 12), opened: s.week, accrued: 0 });
      move(c, cd.id, id, a.amt, 'transfer', t('tx.toDeposit', { bank: b!.name }));
      s.stats.depositsOpened = (s.stats.depositsOpened ?? 0) + 1;
      return t('ok.deposit', { rate: +(rate * 100).toFixed(2), months: a.months });
    }
    case 'closeAccount': {
      const x = acc(s, a.acc);
      if (!x || x.closed) no('Счёт не найден');
      if (x!.kind === 'card' || x!.kind === 'business') no('Этот счёт нельзя закрыть');
      if (s.holdings.some((h) => h.acc === x!.id)) no('Сначала продайте бумаги на этом счёте');
      if (x!.bal < 0) no('На счёте долг');
      if (x!.kind === 'savings' && x!.accrued >= 1) {
        flow(c, x!.id, Math.floor(x!.accrued), 'interest', t('tx.savingsInterest'), bankName(s, x!.bankId ?? ''));
      }
      let msg: T | null = null;
      if (x!.kind === 'deposit' && x!.termEnd && s.week < x!.termEnd) {
        msg = t('ok.depositEarly', { lost: Math.round(x!.accrued / 100) });
        s.stats.depositBroken = (s.stats.depositBroken ?? 0) + 1;
      }
      x!.accrued = 0;
      if (x!.kind === 'fx') {
        if (x!.bal > 0) no('Сначала продайте валюту');
      } else if (x!.bal > 0) move(c, x!.id, cd.id, x!.bal, 'transfer', t('tx.accountClosed', { name: x!.name }));
      x!.closed = true;
      return msg;
    }
    case 'openBroker': {
      if (s.rules.noMarket) no('В этом сценарии биржа закрыта');
      const id = ensureAcc(c, a.iis ? 'iis' : 'broker');
      return t(a.iis ? 'ok.iis' : 'ok.broker', { id });
    }

    // ───────── кредиты ─────────
    case 'loanApply': {
      if (a.amt <= 0) no('Укажите сумму');
      if (a.kind === 'mortgage') no('Ипотека оформляется при покупке недвижимости');
      if (a.kind === 'card' && s.loans.some((l) => l.kind === 'card' && !l.closed)) no('Кредитная карта уже есть');
      const bankId = a.kind === 'micro' ? MFO : a.bankId;
      const ap = approve(s, a.kind, a.amt, a.months, bankId);
      s.player.credit.apps.push(s.week);
      if (!ap.ok) {
        s.stats.loanRefused = (s.stats.loanRefused ?? 0) + 1;
        no('Отказ: ' + ap.reason + (ap.mfoOffer ? '. Микрозаймы выдают без проверки, но под 0,8% в день' : ''));
      }
      let to = cd.id;
      if (a.kind === 'business') {
        const b = s.businesses.find((x) => x.id === a.businessId && x.stage !== 'closed');
        if (!b) no('Выберите действующий бизнес');
        to = b!.acc;
      }
      const l = issueLoan(c, a.kind, bankId, a.amt, a.kind === 'micro' ? 1 : a.months, to, a.businessId);
      if (a.kind === 'card') l.limit = a.amt;
      return t('ok.loan', { rate: +(l.rate * 100).toFixed(1), payment: Math.round(l.payment / 100) });
    }
    case 'loanPrepay': {
      const l = s.loans.find((x) => x.id === a.loanId && !x.closed);
      if (!l) no('Кредит не найден');
      if (l!.kind === 'card' || l!.kind === 'micro') no('Для карты и микрозайма используйте погашение');
      const amt = Math.min(a.amt, l!.balance + Math.round(l!.accrued));
      need(c, cd.id, amt);
      flow(c, cd.id, -amt, 'loan', t('tx.prepay'), bankName(s, l!.bankId), l!.id);
      const fromAccrued = Math.min(Math.round(l!.accrued), amt);
      l!.accrued -= fromAccrued;
      l!.balance -= amt - fromAccrued;
      if (l!.balance <= 0) {
        closeLoan(c, l!);
        return t('ok.loanClosed');
      }
      const monthsLeft = Math.max(1, l!.termMonths - Math.floor((s.week - l!.start) / (52 / 12)));
      if (a.mode === 'payment') l!.payment = annuity(l!.balance, l!.rate, monthsLeft);
      s.stats.prepaid = (s.stats.prepaid ?? 0) + amt;
      return t(a.mode === 'payment' ? 'ok.prepayPayment' : 'ok.prepayTerm', { payment: Math.round(l!.payment / 100) });
    }
    case 'cardRepay': {
      const l = s.loans.find((x) => x.id === a.loanId && !x.closed && (x.kind === 'card' || x.kind === 'micro'));
      if (!l) no('Долг не найден');
      const amt = Math.min(a.amt, l!.balance);
      need(c, cd.id, amt);
      flow(c, cd.id, -amt, 'loan', t('tx.cardRepay'), bankName(s, l!.bankId), l!.id);
      l!.balance -= amt;
      if (l!.balance <= 0) {
        l!.balance = 0;
        l!.overdueWeeks = 0;
        l!.graceUntil = null;
        if (l!.kind === 'micro') closeLoan(c, l!);
      }
      return null;
    }

    // ───────── биржа ─────────
    case 'buy': {
      if (s.rules.noMarket && a.kind !== 'crypto') no('В этом сценарии биржа закрыта');
      if (a.qty <= 0 || !Number.isFinite(a.qty)) no('Количество должно быть больше нуля');
      if (a.kind === 'stock') {
        const co = s.companies.find((x) => x.id === a.ref && x.status === 'listed');
        if (!co) no('Бумага не торгуется');
        const x = acc(s, a.acc);
        if (!x || (x.kind !== 'broker' && x.kind !== 'iis')) no('Нужен брокерский счёт или ИИС');
        const price = Math.round(co!.price * (1 + spread(s, co!) / 2));
        const cost = price * a.qty + Math.max(Math.round(price * a.qty * FEE), 100);
        if (x!.bal < cost) {
          if (x!.kind === 'iis' || !unlocked(s, 'margin')) need(c, x!.id, cost);
          const st = brokerState(s, x!.id);
          if (cost - Math.max(0, x!.bal) > st.buyingPower) no(`Не хватает покупательной способности: доступно ${fmt(s, st.buyingPower + Math.max(0, x!.bal))} с плечом 1:${MARGIN_LEVERAGE}`);
          s.stats.usedMargin = 1;
        }
        execTrade(c, x!.id, co!, 'buy', a.qty, price);
        return null;
      }
      if (a.kind === 'crypto') {
        const coin = s.market.coins.find((x) => x.id === a.ref && x.status === 'active');
        if (!coin) no('Монета не торгуется');
        // qty в десятитысячных долях монеты
        const val = Math.round((coin!.price * a.qty) / 1e4);
        const fee = Math.max(Math.round(val * 0.015), 100);
        need(c, cd.id, val + fee);
        flow(c, cd.id, -val, 'trade', t('tx.cryptoBuy', { ticker: coin!.ticker }), 'Криптобиржа', coin!.id);
        flow(c, cd.id, -fee, 'fee', t('tx.cryptoFee'), 'Криптобиржа', coin!.id);
        addHolding(s, cd.id, 'crypto', coin!.id, a.qty, val + fee);
        s.stats.cryptoBought = 1;
        return null;
      }
      if (a.kind === 'fund' || a.kind === 'bond' || a.kind === 'gold') {
        const x = acc(s, a.acc);
        if (!x || (x.kind !== 'broker' && x.kind !== 'iis')) no('Нужен брокерский счёт или ИИС');
        const h0: Holding = { id: '', acc: x!.id, kind: a.kind, ref: a.ref, qty: a.qty, cost: 0, opened: s.week };
        if (a.kind === 'bond') {
          const b = s.market.bonds.find((y) => y.id === a.ref && y.status === 'active');
          if (!b) no('Выпуск не торгуется');
        }
        const price = Math.round(holdingPrice(s, h0) * (a.kind === 'bond' ? 1.002 : a.kind === 'gold' ? 1.01 : 1.001));
        const val = price * a.qty;
        const fee = Math.max(Math.round(val * FEE), 100);
        need(c, x!.id, val + fee);
        flow(c, x!.id, -val, 'trade', t('tx.buyAsset', { kind: a.kind }), 'Биржа', a.ref);
        flow(c, x!.id, -fee, 'fee', t('tx.brokerFee'), 'Брокер', a.ref);
        addHolding(s, x!.id, a.kind, a.ref, a.qty, val + fee);
        return null;
      }
      no('Этот актив покупается в разделе «Альтернативы»');
      return null;
    }
    case 'sell': {
      const h = s.holdings.find((x) => x.id === a.holdingId);
      if (!h) no('Позиция не найдена');
      if (a.qty <= 0) no('Количество должно быть больше нуля');
      if (h!.kind === 'stock') {
        const co = s.companies.find((x) => x.id === h!.ref)!;
        if (h!.qty < 0) {
          const price = Math.round(co.price * (1 + spread(s, co) / 2));
          execTrade(c, h!.acc, co, 'buy', Math.min(a.qty, -h!.qty), price);
        } else {
          const price = Math.round(co.price * (1 - spread(s, co) / 2));
          execTrade(c, h!.acc, co, 'sell', Math.min(a.qty, h!.qty), price);
        }
        return null;
      }
      if (h!.kind === 'venture') no('Доля в стартапе не продаётся до выхода');
      const qty = Math.min(a.qty, h!.qty);
      const share = qty / h!.qty;
      let proceeds: Money;
      if (h!.kind === 'p2p') {
        proceeds = Math.round(h!.cost * share * 0.9);
        flow(c, cd.id, proceeds, 'trade', t('tx.p2pExit'), 'P2P-платформа', h!.id);
      } else {
        const px = holdingPrice(s, h!);
        const gross = h!.kind === 'crypto' ? Math.round((px * qty) / 1e4) : px * qty;
        const feeRate = h!.kind === 'crypto' ? 0.015 : h!.kind === 'gold' ? 0.01 : FEE;
        const fee = Math.max(Math.round(gross * feeRate), 100);
        flow(c, h!.acc, gross, 'trade', t('tx.sellAsset', { kind: h!.kind }), 'Биржа', h!.ref);
        flow(c, h!.acc, -fee, 'fee', t('tx.brokerFee'), 'Брокер', h!.ref);
        proceeds = gross - fee;
        const gain = proceeds - Math.round(h!.cost * share);
        s.player.year.realizedGains += gain;
        const isIis = acc(s, h!.acc)?.kind === 'iis';
        if (gain > 0 && !isIis) {
          const tax = Math.round(gain * PROFILE_TAX(s).capGains);
          flow(c, h!.acc, -tax, 'tax', t('tx.capGainsTaxAsset'), 'Налоговая', h!.ref);
          s.player.year.taxesPaid += tax;
        }
      }
      h!.cost -= Math.round(h!.cost * share);
      h!.qty -= qty;
      if (h!.qty <= 0) s.holdings = s.holdings.filter((x) => x !== h);
      return null;
    }
    case 'short': {
      if (!unlocked(s, 'margin')) no('Шорты открываются с уровня «Предприниматель»');
      const x = acc(s, a.acc);
      if (!x || x.kind !== 'broker') no('Шорт возможен только на брокерском счёте (не ИИС)');
      const co = s.companies.find((y) => y.id === a.ref && y.status === 'listed');
      if (!co) no('Бумага не торгуется');
      const price = Math.round(co!.price * (1 - spread(s, co!) / 2));
      const st = brokerState(s, x!.id);
      if (price * a.qty > st.buyingPower) no(`Шорт больше доступного обеспечения: максимум ${fmt(s, st.buyingPower)}`);
      execTrade(c, x!.id, co!, 'sell', a.qty, price);
      s.stats.shorts = (s.stats.shorts ?? 0) + 1;
      return null;
    }
    case 'order': {
      const co = s.companies.find((y) => y.id === a.ref && y.status === 'listed');
      if (!co) no('Бумага не торгуется');
      if (a.qty <= 0 || a.price <= 0) no('Укажите цену и количество');
      if (s.orders.length >= 20) no('Не больше 20 заявок');
      s.orders.push({ id: newId(s, 'o'), acc: a.acc, kind: 'stock', ref: a.ref, side: a.side, type: a.type, qty: a.qty, price: a.price, created: s.week });
      s.stats.orders = (s.stats.orders ?? 0) + 1;
      return t('ok.order');
    }
    case 'cancelOrder':
      s.orders = s.orders.filter((o) => o.id !== a.id);
      return null;

    // ───────── валюта ─────────
    case 'fxBuy': {
      if (!P.foreign.includes(a.cur)) no('Валюта недоступна');
      if (a.amt <= 0) no('Укажите сумму');
      const mid = s.macro.fx[a.cur];
      const local = Math.round(a.amt * mid);
      const fee = Math.round(local * 0.015);
      need(c, cd.id, local + fee);
      const fxAcc = ensureAcc(c, 'fx', a.cur as 'USD' | 'EUR');
      flow(c, cd.id, -local, 'trade', t('tx.fxBuy', { cur: a.cur }), 'Обменник', fxAcc);
      flow(c, fxAcc, a.amt, 'trade', t('tx.fxBuy', { cur: a.cur }), 'Обменник', fxAcc);
      flow(c, cd.id, -fee, 'fee', t('tx.fxSpread'), 'Банк');
      s.stats.fxBought = 1;
      return null;
    }
    case 'fxSell': {
      const fxAcc = s.accounts.find((x) => x.kind === 'fx' && x.cur === a.cur && !x.closed);
      if (!fxAcc) no('Нет валютного счёта');
      need(c, fxAcc!.id, a.amt, 'валюты');
      const local = Math.round(a.amt * s.macro.fx[a.cur]);
      const fee = Math.round(local * 0.015);
      flow(c, fxAcc!.id, -a.amt, 'trade', t('tx.fxSell', { cur: a.cur }), 'Обменник');
      flow(c, cd.id, local, 'trade', t('tx.fxSell', { cur: a.cur }), 'Обменник');
      flow(c, cd.id, -fee, 'fee', t('tx.fxSpread'), 'Банк');
      return null;
    }

    // ───────── альтернативы ─────────
    case 'dealBuy': {
      const d = s.deals.find((x) => x.id === a.id && x.bought === null && x.expires > s.week);
      if (!d) no('Предложение уже неактуально');
      need(c, cd.id, d!.cost);
      flow(c, cd.id, -d!.cost, 'trade', t('tx.dealBuy', { name: d!.name }), 'Поставщик', d!.id);
      d!.bought = s.week;
      s.stats.dealsBought = (s.stats.dealsBought ?? 0) + 1;
      return null;
    }
    case 'altInvest': {
      const o = s.altOffers.find((x) => x.id === a.id && x.expires > s.week);
      if (!o) no('Предложение неактуально');
      if (a.amt < o!.min) no('Минимум ' + fmt(s, o!.min));
      need(c, cd.id, a.amt);
      flow(c, cd.id, -a.amt, 'trade', t(o!.kind === 'venture' ? 'tx.ventureIn' : 'tx.p2pIn', { name: o!.name }), o!.name, o!.id);
      const h = addHolding(s, cd.id, o!.kind, o!.id, 1, a.amt, true);
      if (o!.kind === 'p2p') {
        s.stats['p2p_rate_' + h.id] = o!.rate ?? 0.2;
        s.stats['p2p_def_' + h.id] = o!.hidden.defaultRate;
      } else {
        s.stats['vexit_' + h.id] = s.week + o!.hidden.exitWeeks;
        s.stats['vmult_' + h.id] = o!.hidden.multiple;
        s.altOffers = s.altOffers.filter((x) => x !== o);
        s.stats.ventures = (s.stats.ventures ?? 0) + 1;
      }
      return null;
    }

    // ───────── бизнес ─────────
    case 'bizOpen': {
      if (s.rules.noBusiness) no('В этом сценарии бизнес недоступен');
      const T = TEMPLATE[a.templateId];
      if (!T) no('Нет такого шаблона');
      if (T!.minLevel > levelIndex(s) && T!.minLevel > (s.stats.maxLevel ?? 0)) no('Шаблон откроется на следующем уровне');
      if (a.franchise && !T!.franchiseFee) no('У этого бизнеса нет франшизы');
      if (a.legal === 'llc' && s.player.managementBanUntil && s.week < s.player.managementBanUntil) no('После банкротства 3 года нельзя руководить ООО');
      if (a.tax === 'npd' && (T!.staff.length > 0 || a.legal !== 'self')) no('Самозанятый не может нанимать сотрудников и работает без ИП');
      if (s.businesses.filter((b) => b.stage !== 'closed').length >= 8) no('Не больше 8 бизнесов одновременно');
      const sc = startCost(s, T!, a.franchise);
      const regFee = a.legal === 'llc' ? R(s, 10_000) : a.legal === 'ip' ? R(s, 1_000) : 0;
      const total = sc.capex + sc.fee + regFee;
      need(c, cd.id, total);
      const b = openBusiness(c, T!, a.legal, a.tax, a.franchise, a.name);
      flow(c, cd.id, -sc.capex, 'trade', t('tx.bizCapex', { name: b.name }), 'Поставщики оборудования', b.id);
      if (sc.fee) flow(c, cd.id, -sc.fee, 'business', t('tx.franchiseFee', { name: b.name }), 'Франчайзер', b.id);
      if (regFee) flow(c, cd.id, -regFee, 'fee', t('tx.registration'), 'Налоговая', b.id);
      const reserve = Math.min(sc.reserve, Math.max(0, card(s).bal));
      if (reserve > 0) move(c, cd.id, b.acc, reserve, 'transfer', t('tx.bizIn', { name: b.name }), b.id);
      news(c, 'player', 'news.bizOpened', { name: b.name }, b.id);
      return t('ok.bizOpened', { name: b.name, reserve: Math.round(reserve / 100) });
    }
    case 'bizSet': {
      const b = biz(s, a.id);
      if (a.price !== undefined) {
        if (a.price <= 0) no('Цена должна быть больше нуля');
        if (TEMPLATE[b.templateId].fixedPrice) no('Цену задаёт площадка');
        b.price = Math.round(a.price);
      }
      if (a.quality !== undefined) b.quality = Math.max(1, Math.min(5, Math.round(a.quality)));
      if (a.marketing) for (const [k, v] of Object.entries(a.marketing)) b.marketing[k as keyof Business['marketing']] = Math.max(0, Math.round(v ?? 0));
      return null;
    }
    case 'bizHire': {
      const b = biz(s, a.id);
      if (b.tax === 'npd') no('Самозанятый не может нанимать сотрудников');
      const e = b.candidates.find((x) => x.id === a.candidateId);
      if (!e) no('Кандидат уже нашёл другую работу');
      b.candidates = b.candidates.filter((x) => x !== e);
      e!.hired = s.week;
      e!.loyalty = 60;
      b.staff.push(e!);
      return null;
    }
    case 'bizHireManager': {
      const b = biz(s, a.id);
      if (b.manager) no('Управляющий уже есть');
      const r = rng(s.seed, s.week, 'manager', b.id);
      b.manager = makeEmployee(s, r, 'Управляющий', 90_000, r.int(4, 9));
      return t('ok.manager', { salary: Math.round(b.manager.salary / 100), skill: b.manager.skill });
    }
    case 'bizFire': {
      const b = biz(s, a.id);
      if (b.manager && b.manager.id === a.employeeId) {
        flow(c, b.acc, -b.manager.salary, 'business', t('tx.severance', { name: b.manager.name }), b.manager.name, b.id);
        b.manager = null;
        return null;
      }
      const e = b.staff.find((x) => x.id === a.employeeId);
      if (!e) no('Сотрудник не найден');
      flow(c, b.acc, -e!.salary, 'business', t('tx.severance', { name: e!.name }), e!.name, b.id);
      b.staff = b.staff.filter((x) => x !== e);
      for (const x of b.staff) x.loyalty -= 5;
      return null;
    }
    case 'bizRaise': {
      const b = biz(s, a.id);
      const e = b.manager?.id === a.employeeId ? b.manager : b.staff.find((x) => x.id === a.employeeId);
      if (!e) no('Сотрудник не найден');
      e!.salary = Math.round(e!.salary * (1 + a.pct));
      e!.loyalty = Math.min(100, e!.loyalty + a.pct * 150);
      return null;
    }
    case 'bizTransfer': {
      const b = biz(s, a.id);
      if (a.amt <= 0) no('Укажите сумму');
      if (a.dir === 'in') {
        need(c, cd.id, a.amt);
        move(c, cd.id, b.acc, a.amt, 'transfer', t('tx.bizIn', { name: b.name }), b.id);
      } else {
        need(c, b.acc, a.amt);
        const hasDebt = s.loans.some((l) => !l.closed && l.businessId === b.id) || cashForecast(s, b) - a.amt < 0;
        if (hasDebt && b.legal === 'llc') {
          b.withdrewWhileIndebted = true;
          s.stats.withdrewIndebted = 1;
        }
        move(c, b.acc, cd.id, a.amt, 'transfer', t('tx.bizOut', { name: b.name }), b.id);
        if (hasDebt && b.legal === 'llc') return t('warn.subsidiary');
      }
      return null;
    }
    case 'bizSell': {
      const b = biz(s, a.id);
      if (b.stage === 'rampup') no('Бизнес в разгоне никто не купит дороже оборудования: дождитесь выхода на план');
      b.saleSearchUntil = s.week + 4 + rng(s.seed, s.week, 'sale', b.id).int(0, 6);
      return t('ok.saleSearch');
    }
    case 'bizAcceptSale': {
      const b = biz(s, a.id);
      if (!b.saleOffer) no('Предложения нет');
      const price = b.saleOffer!.price;
      closeBusiness(c, b, price, 'tx.bizSold');
      s.stats.bizSold = (s.stats.bizSold ?? 0) + 1;
      if (price > (s.stats.bestBizSale ?? 0)) s.stats.bestBizSale = price;
      return t('ok.bizSold', { price: Math.round(price / 100) });
    }
    case 'bizClose': {
      const b = biz(s, a.id);
      closeBusiness(c, b, Math.round(b.equipment * 0.25), 'tx.bizLiquidation');
      return null;
    }
    case 'listingDD': {
      const l = s.listings.find((x) => x.id === a.id);
      if (!l) no('Объявление снято');
      if (l!.dd) return null;
      const cost = R(s, 15_000);
      need(c, cd.id, cost);
      flow(c, cd.id, -cost, 'fee', t('tx.dd', { name: l!.name }), 'Аудитор', l!.id);
      l!.dd = true;
      l!.revealed = [...l!.hidden.issues];
      s.stats.ddDone = (s.stats.ddDone ?? 0) + 1;
      return null;
    }
    case 'listingOffer': {
      const l = s.listings.find((x) => x.id === a.id);
      if (!l) no('Объявление снято');
      if (a.price <= 0) no('Укажите цену');
      l!.rounds++;
      const skill = s.player.skills.negotiation;
      const floor = Math.round(l!.hidden.minPrice * (1 - skill * 0.008));
      if (a.price >= floor) {
        l!.lastCounter = a.price;
        return t('neg.accept', { price: Math.round(a.price / 100) });
      }
      if (l!.rounds > l!.hidden.patience) {
        s.listings = s.listings.filter((x) => x !== l);
        return t('neg.walk');
      }
      const prevAsk = l!.lastCounter ?? l!.ask;
      const counter = Math.max(floor, Math.round((prevAsk + a.price) / 2 + (prevAsk - a.price) * 0.15));
      l!.lastCounter = counter;
      return t('neg.counter', { price: Math.round(counter / 100) });
    }
    case 'listingAccept': {
      if (s.rules.noBusiness) no('В этом сценарии бизнес недоступен');
      const l = s.listings.find((x) => x.id === a.id);
      if (!l) no('Объявление снято');
      const price = l!.lastCounter ?? l!.ask;
      const T = TEMPLATE[l!.templateId];
      need(c, cd.id, price);
      const b = openBusiness(c, T, 'ip', T.defaultTax === 'npd' ? 'usn6' : T.defaultTax, false, l!.name, l!);
      flow(c, cd.id, -price, 'trade', t('tx.bizBought', { name: b.name }), 'Продавец', b.id);
      // разница между ценой и оценкой — сразу видна в капитале
      applyListingIssues(c, b, l!);
      s.listings = s.listings.filter((x) => x !== l);
      s.stats.bizBought = (s.stats.bizBought ?? 0) + 1;
      if (!l!.dd && l!.hidden.issues.length) s.stats.boughtBlind = (s.stats.boughtBlind ?? 0) + 1;
      return t('ok.bizBought', { name: b.name });
    }

    // ───────── недвижимость ─────────
    case 'propBuy': {
      if (!unlocked(s, 'realEstate') && !a.living) no('Инвестиционная недвижимость открывается с уровня «Предприниматель»');
      const o = s.propertyOffers.find((x) => x.id === a.offerId && x.expires > s.week);
      if (!o) no('Объект уже продан');
      const fees = Math.round(o!.price * 0.01);
      const id = newId(s, 'p');
      let mortgageId: string | null = null;
      if (a.mortgage) {
        const down = a.down ?? Math.round(o!.price * 0.2);
        if (down < o!.price * 0.2) no('Первый взнос не меньше 20%');
        const principal = o!.price - down;
        const bankId = a.bankId ?? CARD_BANK;
        const months = (a.years ?? 20) * 12;
        const ap = approve(s, 'mortgage', principal, months, bankId);
        if (!ap.ok) no('Отказ в ипотеке: ' + ap.reason);
        need(c, cd.id, down + fees);
        const l = issueLoan(c, 'mortgage', bankId, principal, months, cd.id, undefined, id);
        mortgageId = l.id;
      } else need(c, cd.id, o!.price + fees);
      flow(c, cd.id, -o!.price, 'trade', t('tx.propBought', { name: propName(o!) }), 'Продавец', id);
      flow(c, cd.id, -fees, 'fee', t('tx.propFees'), 'Росреестр и нотариус', id);
      const p: Property = {
        id, kind: o!.kind, district: o!.district, name: propName(o!), area: o!.area, bought: o!.price, value: propValue(s, o!),
        living: !!a.living, tenant: null, vacantSince: s.week, mortgageId, businessId: null, sale: null,
      };
      s.properties.push(p);
      s.stats['propBought_' + id] = s.week;
      s.propertyOffers = s.propertyOffers.filter((x) => x !== o);
      if (a.living) {
        for (const q of s.properties) if (q.living && q !== p) { q.living = false; q.vacantSince = s.week; }
        s.player.ownsHome = true;
      }
      s.stats.propsBought = (s.stats.propsBought ?? 0) + 1;
      return null;
    }
    case 'propSell': {
      const p = s.properties.find((x) => x.id === a.id);
      if (!p) no('Объект не найден');
      if (p!.sale) {
        p!.sale = null;
        return t('ok.saleCancelled');
      }
      p!.sale = { ask: Math.round(p!.value * (a.urgent ? 0.85 : 1)), listed: s.week, urgent: a.urgent, until: s.week + 26 };
      return t(a.urgent ? 'ok.saleUrgent' : 'ok.saleListed');
    }
    case 'propToBusiness': {
      const p = s.properties.find((x) => x.id === a.id);
      if (!p) no('Объект не найден');
      const old = p!.businessId ? s.businesses.find((b) => b.id === p!.businessId) : undefined;
      if (old) {
        old.propertyId = undefined;
        old.rent = Math.round(L(s, TEMPLATE[old.templateId].rent) * PROFILES[s.profile].city[s.player.city].rent * s.macro.cpi);
      }
      p!.businessId = null;
      if (a.businessId) {
        const b = biz(s, a.businessId);
        if (p!.tenant) no('В помещении арендатор: дождитесь конца договора');
        if (!['retail', 'warehouse'].includes(p!.kind)) no('Для бизнеса нужно коммерческое помещение');
        p!.businessId = b.id;
        b.propertyId = p!.id;
        b.rent = 0;
      }
      return null;
    }

    // ───────── жизнь ─────────
    case 'jobQuit': {
      if (!s.player.job) no('Вы не работаете');
      s.player.job = null;
      s.stats.quitJob = 1;
      return null;
    }
    case 'jobSearch': {
      if (s.player.retired) no('Вы на пенсии');
      if (s.player.job && s.player.job.fte === a.fte) no('У вас уже такая работа');
      const r = rng(s.seed, s.week, 'jobsearch');
      s.player.jobSearch = { untilWeek: s.week + r.int(3, 10), fte: a.fte };
      if (s.player.job) s.player.job = null;
      return t('ok.jobSearch');
    }
    case 'lifestyle': {
      if (a.level < 1 || a.level > 5) no('Уровень 1–5');
      s.player.livingLevel = a.level;
      if (a.level > s.player.startLevel + 1) s.stats.lifestyleUp = 1;
      return null;
    }
    case 'vacation': {
      const cost = Math.round(livingCost(s).other * 0.6);
      need(c, cd.id, cost);
      flow(c, cd.id, -cost, 'living', t('tx.vacation'), 'Турагентство');
      s.player.vacationUntil = s.week + 1;
      s.player.stress = Math.max(0, s.player.stress - 30);
      s.stats.vacations = (s.stats.vacations ?? 0) + 1;
      return null;
    }
    case 'course': {
      const cost = R(s, 25_000);
      need(c, cd.id, cost);
      if (s.player.skills[a.skill] >= 10) no('Навык уже максимальный');
      flow(c, cd.id, -cost, 'living', t('tx.course'), 'Онлайн-школа');
      s.player.skills[a.skill] = Math.min(10, s.player.skills[a.skill] + 1);
      s.player.stress = Math.min(100, s.player.stress + 5);
      s.stats.courses = (s.stats.courses ?? 0) + 1;
      return null;
    }
    case 'buyItem': {
      const price = R(s, a.kind === 'car' ? 2_500_000 : a.kind === 'watch' ? 600_000 : 1_500_000);
      need(c, cd.id, price);
      const it: StatusItem = { id: newId(s, 'i'), kind: a.kind, name: a.kind === 'car' ? 'Автомобиль бизнес-класса' : a.kind === 'watch' ? 'Часы' : 'Картина молодого художника', value: Math.round(price * (a.kind === 'car' ? 0.85 : a.kind === 'watch' ? 0.75 : 0.6)), boughtWeek: s.week };
      flow(c, cd.id, -price, 'living', t('tx.item', { name: it.name }), 'Салон', it.id);
      s.player.items.push(it);
      s.stats.items = (s.stats.items ?? 0) + 1;
      return t('ok.item', { value: Math.round(it.value / 100) });
    }
    case 'sellItem': {
      const it = s.player.items.find((x) => x.id === a.id);
      if (!it) no('Вещь не найдена');
      const price = Math.round(it!.value * (it!.model ? 0.97 : 0.9));
      flow(c, cd.id, price, 'trade', t('tx.itemSold', { name: it!.name }), it!.model ? 'Покупатель через салон' : 'Покупатель', it!.id);
      const l = it!.loanId ? s.loans.find((x) => x.id === it!.loanId && !x.closed) : undefined;
      if (l) {
        const pay = l.balance + Math.round(l.accrued);
        flow(c, cd.id, -pay, 'loan', t('tx.carLoanPayoff', { name: it!.name }), bankName(s, l.bankId), l.id);
        closeLoan(c, l);
      }
      s.player.items = s.player.items.filter((x) => x !== it);
      if (s.player.dream === it!.model) s.player.dream = null;
      return null;
    }

    // ───────── покупки из каталога ─────────
    case 'shopBuy': {
      const x = SHOP_ITEM[a.id];
      if (!x) no('Нет такой модели');
      const price = shopPrice(s, x!);
      if (x!.cat === 'home') {
        const fees = Math.round(price * 0.01);
        const id = newId(s, 'p');
        let mortgageId: string | null = null;
        if (a.loan) {
          const down = a.down ?? Math.round(price * 0.2);
          if (down < price * 0.2) no('Первый взнос не меньше 20%');
          const principal = price - down;
          const bankId = a.bankId ?? CARD_BANK;
          const months = a.months ?? 240;
          if (months < 12 || months > 360) no('Срок ипотеки от 1 до 30 лет');
          const ap = approve(s, 'mortgage', principal, months, bankId);
          if (!ap.ok) no('Отказ в ипотеке: ' + ap.reason);
          need(c, cd.id, down + fees);
          mortgageId = issueLoan(c, 'mortgage', bankId, principal, months, cd.id, undefined, id).id;
        } else need(c, cd.id, price + fees);
        const name = shopTitle(x!);
        flow(c, cd.id, -price, 'trade', t('tx.propBought', { name }), 'Продавец', id);
        flow(c, cd.id, -fees, 'fee', t('tx.propFees'), 'Росреестр и нотариус', id);
        if (a.living) for (const q of s.properties) if (q.living) { q.living = false; q.vacantSince = s.week; }
        const area = Number((x!.specs[0].match(/\d+/) ?? ['100'])[0]);
        const p: Property = {
          id, kind: 'home', homeId: x!.id, district: 'midtown', name, area, bought: price, value: price,
          living: !!a.living, tenant: null, vacantSince: s.week, mortgageId, businessId: null, sale: null,
        };
        s.properties.push(p);
        s.stats['propBought_' + id] = s.week;
        s.stats.propsBought = (s.stats.propsBought ?? 0) + 1;
        s.stats.homesBought = (s.stats.homesBought ?? 0) + 1;
        if (a.living) s.player.ownsHome = true;
        if (s.player.dream === x!.id) { s.player.dream = null; s.stats.dreamsDone = (s.stats.dreamsDone ?? 0) + 1; }
        news(c, 'player', 'news.bought', { name }, id);
        return t('ok.homeBought', { name, monthly: Math.round(upkeepMonthly(s, x!) / 100) });
      }
      // машина или яхта
      const id = newId(s, 'i');
      let loanId: string | undefined;
      if (a.loan) {
        if (x!.cat !== 'car') no('Яхты в кредит банки не финансируют');
        const down = a.down ?? Math.round(price * 0.2);
        if (down < price * 0.2) no('Первый взнос не меньше 20%');
        const months = a.months ?? 60;
        if (months < 12 || months > 84) no('Автокредит от 1 года до 7 лет');
        const bankId = a.bankId ?? CARD_BANK;
        const ap = approve(s, 'consumer', price - down, months, bankId);
        if (!ap.ok) no('Отказ в автокредите: ' + ap.reason);
        need(c, cd.id, down);
        loanId = issueLoan(c, 'consumer', bankId, price - down, months, cd.id, undefined, id).id;
      } else need(c, cd.id, price);
      const name = shopTitle(x!);
      flow(c, cd.id, -price, 'living', t('tx.item', { name }), x!.cat === 'yacht' ? 'Верфь' : 'Автосалон', id);
      const it: StatusItem = { id, kind: x!.cat === 'yacht' ? 'yacht' : 'car', name, value: Math.round(price * (1 - x!.hit)), boughtWeek: s.week, model: x!.id, paid: price, loanId };
      s.player.items.push(it);
      s.stats.items = (s.stats.items ?? 0) + 1;
      if (x!.cat === 'car') s.stats.carsBought = (s.stats.carsBought ?? 0) + 1;
      else s.stats.yachtsBought = (s.stats.yachtsBought ?? 0) + 1;
      if (s.player.dream === x!.id) { s.player.dream = null; s.stats.dreamsDone = (s.stats.dreamsDone ?? 0) + 1; }
      news(c, 'player', 'news.bought', { name }, id);
      return t('ok.shopBought', { name, value: Math.round(it.value / 100), monthly: Math.round(upkeepMonthly(s, x!) / 100) });
    }
    case 'charter': {
      const it = s.player.items.find((x) => x.id === a.id);
      if (!it || it.kind !== 'yacht') no('Яхта не найдена');
      it!.charter = a.on;
      return t(a.on ? 'ok.charterOn' : 'ok.charterOff');
    }
    case 'moveIn': {
      const p = s.properties.find((x) => x.id === a.id);
      if (!p) no('Объект не найден');
      if (['retail', 'warehouse'].includes(p!.kind)) no('В коммерческом помещении жить нельзя');
      if (p!.tenant) no('Сейчас там живёт арендатор: договор до ' + Math.ceil((p!.tenant!.until - s.week) / 4) + ' мес.');
      if (p!.sale) no('Объект выставлен на продажу');
      for (const q of s.properties) if (q.living && q !== p) { q.living = false; q.vacantSince = s.week; }
      p!.living = true;
      p!.vacantSince = null;
      s.player.ownsHome = true;
      return t('ok.movedIn', { name: p!.name });
    }
    case 'dream': {
      if (a.id !== null && !SHOP_ITEM[a.id]) no('Нет такой модели');
      s.player.dream = a.id;
      return null;
    }
    case 'askPromotion': {
      const next = nextCareerStep(s);
      if (!next) no('Вы уже на вершине карьерной лестницы');
      const ch = askChance(s);
      if (ch <= 0) no(s.player.career.askedWeek !== null && s.week - s.player.career.askedWeek < 26 ? 'Просить повышение можно раз в полгода' : 'Пока рано: руководство ждёт больше опыта на текущей должности');
      s.player.career.askedWeek = s.week;
      const r = rng(s.seed, s.week, 'askpromo');
      if (r.chance(ch)) {
        promote(c);
        return t('ok.promoted', { title: next!.title });
      }
      s.player.stress = Math.min(100, s.player.stress + 8);
      return t('ok.promoRefused');
    }

    // ───────── прочее ─────────
    case 'eventChoose': {
      const ev = s.events.active.find((x) => x.iid === a.iid);
      if (!ev) no('Событие уже решено');
      const def = EVENT[ev!.eventId];
      if (!def.choices[a.choice]) no('Нет такого варианта');
      resolve(c, ev!, a.choice);
      return null;
    }
    case 'autoRules':
      s.autoRules = { ...a.rules };
      return null;
    case 'bankruptcyFile':
      if (!s.stats.bankruptcyOffer && a.mode === 'liquidation' && !s.loans.some((l) => !l.closed && l.overdueWeeks > 0)) no('Банкротство возможно только при просрочке');
      fileBankruptcy(c, a.mode);
      return null;
    case 'franchiseSell': {
      if (!unlocked(s, 'franchise')) no('Франшиза откроется на уровне «Предприниматель»');
      const b = s.businesses.find((x) => x.stage === 'operating' && s.week - x.opened >= 52 && x.months.slice(-6).reduce((q, m) => q + m.net, 0) > 0 && x.reputation >= 60);
      if (!b) no('Нужен бизнес старше года с прибылью и репутацией от 60');
      const fee = R(s, 400_000);
      flow(c, cd.id, fee, 'business', t('tx.franchiseSold', { name: b!.name }), 'Новый франчайзи', b!.id);
      s.franchisees += 1;
      return t('ok.franchise', { fee: Math.round(fee / 100) });
    }
    case 'ipo': {
      if (!unlocked(s, 'ipo') || s.ipoDone) no('IPO доступно с уровня «Магнат», один раз');
      const profit12 = s.businesses.filter((b) => b.stage !== 'closed').reduce((q, b) => q + b.months.slice(-12).reduce((x, m) => x + m.net, 0), 0);
      if (profit12 < R(s, 30_000_000)) no('Для IPO нужна годовая прибыль группы от ' + fmt(s, R(s, 30_000_000)));
      const value = profit12 * 12;
      const cash = Math.round(value * 0.25 * 0.93);
      flow(c, cd.id, cash, 'trade', t('tx.ipo'), 'Инвесторы', undefined);
      s.ipoDone = true;
      s.stats.ipo = s.week;
      return t('ok.ipo', { cash: Math.round(cash / 100) });
    }
    case 'mgmtCo': {
      if (a.on && !unlocked(s, 'mgmtCo')) no('Управляющая компания откроется на уровне «Инвестор»');
      s.mgmtCompany = a.on;
      return a.on ? t('ok.mgmtCo', { cost: Math.round(R(s, MGMT_CO_MONTHLY) / 100) }) : null;
    }
    case 'advisor': {
      const fee = R(s, 3_000);
      need(c, cd.id, fee);
      flow(c, cd.id, -fee, 'fee', t('tx.advisor'), 'Финансовый советник');
      s.stats.advisorWeek = s.week;
      s.stats.advisorAsked = (s.stats.advisorAsked ?? 0) + 1;
      return null;
    }
    case 'viewReport':
      s.stats.viewedReport = (s.stats.viewedReport ?? 0) + 1;
      return null;
    case 'mentorSkip':
      s.mentor.skipped = true;
      return null;
    case 'dev': {
      if (a.cmd === 'money') flow(c, cd.id, a.amt, 'event', t('tx.dev'), 'Dev');
      else if (a.cmd === 'event') {
        const def = EVENT[a.id];
        if (!def) no('Нет события');
        s.events.last[def.id] = -9999;
        const ev = fire(c, def, 0.5);
        if (!ev) no('Событие не подошло к текущему состоянию (нет бизнеса или условия)');
      } else if (a.cmd === 'crisis') {
        if (!CRISIS[a.id]) no('Нет кризиса');
        if (s.crisis && !s.crisis.resolved) no('Кризис уже идёт или запланирован');
        s.crisis = null;
        s.rules = { ...s.rules, forceCrisis: { id: a.id, week: s.week + 9 } };
      }
      s.stats.devUsed = 1;
      return null;
    }
  }
  void liquid;
  void holdingValue;
  return null;
}

function biz(s: GameState, id: string): Business {
  const b = s.businesses.find((x) => x.id === id && x.stage !== 'closed');
  if (!b) no('Бизнес не найден');
  return b!;
}

function addHolding(s: GameState, accId: string, kind: Holding['kind'], ref: string, qty: number, cost: Money, separate = false): Holding {
  let h = separate ? undefined : s.holdings.find((x) => x.acc === accId && x.kind === kind && x.ref === ref);
  if (!h) {
    h = { id: newId(s, 'h'), acc: accId, kind, ref, qty: 0, cost: 0, opened: s.week };
    s.holdings.push(h);
  }
  h.qty += qty;
  h.cost += cost;
  return h;
}

export { bizValuation };
