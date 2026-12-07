import type { Ctx } from './ctx';
import { flow, news, t, card, acc, newId, move } from './ctx';
import { rng } from './rng';
import type { Account, Bank, GameState, Loan, LoanKind, Money } from './types';
import { PROFILES, loc } from '../config/profiles';
import { CRISIS } from '../config/crises';
import { annuity, clamp } from './money';
import { isMonthStart, isYearStart } from './calendar';
import { PROFILE_TAX } from './tax';

/** Банк: вклады, кредиты, кредитная карта, МФО, кредитный рейтинг, отзыв лицензий. */

export const CARD_BANK = 'bank0';
export const MFO = 'mfo';

export function savingsRate(s: GameState, b: Bank): number {
  return Math.max(0.001, s.macro.keyRate - b.depSpread);
}
export function depositRate(s: GameState, b: Bank, months: number): number {
  const termPrem = months >= 36 ? -0.015 : months >= 12 ? -0.005 : months >= 6 ? 0.002 : 0.005;
  // долгий вклад фиксирует ставку, а рынок ждёт снижения при высокой ставке
  return Math.max(0.002, s.macro.keyRate + termPrem + (b.hidden.reliability < 0.6 ? 0.015 : 0) - b.depSpread * 0.3);
}

export function loanRate(s: GameState, kind: LoanKind, bankId: string): number {
  const score = s.player.credit.score;
  const k = s.macro.keyRate;
  const b = s.banks.find((x) => x.id === bankId);
  const bs = b ? b.loanSpread : 0;
  const risk = clamp((850 - score) / 550, 0, 1);
  switch (kind) {
    case 'consumer': return k + 0.05 + risk * 0.1 + bs;
    case 'card': return 0.25 + risk * 0.15;
    case 'mortgage': return k + 0.01 + risk * 0.02 + bs * 0.5;
    case 'business': return k + 0.03 + risk * 0.05 + bs;
    case 'micro': return 0.008 * 365;
  }
}

export function monthlyIncome(s: GameState): Money {
  const j = s.player.job;
  let inc = j ? Math.round(j.monthly * j.fte * 0.87) : 0;
  for (const p of s.properties) if (p.tenant) inc += p.tenant.rent;
  for (const b of s.businesses) {
    if (b.stage === 'closed') continue;
    const last = b.months.slice(-3);
    if (last.length) inc += Math.max(0, Math.round(last.reduce((a, m) => a + m.net, 0) / last.length) * 0.5);
  }
  return inc;
}

export function monthlyPayments(s: GameState, personalOnly = true): Money {
  let sum = 0;
  for (const l of s.loans) {
    if (l.closed) continue;
    if (personalOnly && !l.personal) continue;
    if (l.kind === 'card') sum += Math.round(l.balance * 0.05);
    else if (l.kind === 'micro') sum += Math.round(l.balance);
    else sum += l.payment;
  }
  return sum;
}

export function dti(s: GameState, extraPayment = 0): number {
  const inc = monthlyIncome(s);
  const pay = monthlyPayments(s) + extraPayment;
  if (inc <= 0) return pay > 0 ? 9.99 : 0;
  return pay / inc;
}

export function creditScore(s: GameState): number {
  const c = s.player.credit;
  if (c.firstCreditWeek === null && c.onTime === 0) {
    if (c.badUntil && s.week < c.badUntil) return 420;
    // без кредитной истории банк смотрит на работу: стабильная зарплата — уже аргумент
    const j = s.player.job;
    if (!j || s.player.background === 'student' && !s.stats.graduated) return 560;
    return s.week - j.hiredWeek >= 26 || j.hiredWeek < 0 ? 650 : 610;
  }
  let sc = 640;
  sc += Math.min(70, ((s.week - (c.firstCreditWeek ?? s.week)) / 52) * 15);
  sc += Math.min(70, c.onTime * 1.2);
  sc -= c.late * 18;
  sc -= c.defaults * 140;
  sc -= Math.max(0, dti(s) - 0.3) * 220;
  sc -= c.apps.filter((w) => s.week - w < 26).length * 10;
  if (c.badUntil && s.week < c.badUntil) sc -= 160;
  for (const l of s.loans) if (!l.closed && l.overdueWeeks > 0) sc -= 30 + l.overdueWeeks * 4;
  return Math.round(clamp(sc, 300, 850));
}

export interface Approval {
  ok: boolean;
  rate: number;
  reason?: string;
  maxAmount?: Money;
  payment: Money;
  dtiAfter: number;
  mfoOffer?: boolean;
}

export function approve(s: GameState, kind: LoanKind, amt: Money, months: number, bankId: string): Approval {
  const P = PROFILES[s.profile];
  const rate = loanRate(s, kind, bankId);
  const payment = kind === 'micro' ? Math.round(amt * (1 + 0.008 * 30)) : kind === 'card' ? Math.round(amt * 0.05) : annuity(amt, rate, months);
  const dtiAfter = dti(s, payment);
  const score = s.player.credit.score;
  const tight = s.macro.creditTight;
  const res = (ok: boolean, reason?: string, mfoOffer = false): Approval => ({ ok, rate, reason, payment, dtiAfter, mfoOffer });
  if (s.rules.noLoans) return res(false, 'Сценарий без кредитов');
  if (s.bankruptcy) return res(false, 'Идёт процедура реструктуризации долгов');
  if (kind === 'micro') {
    if (amt > loc(P, 100_000)) return res(false, 'МФО выдаёт не больше ' + 100_000 / P.ppp);
    return res(true);
  }
  const bank = s.banks.find((b) => b.id === bankId);
  if (!bank || bank.status !== 'active') return res(false, 'Банк не работает');
  if (s.player.background === 'student' && s.week < 26 && s.player.credit.firstCreditWeek === null) return res(false, 'Нет кредитной истории: банки выдают кредиты студентам через полгода', true);
  const minScore = (kind === 'mortgage' ? 650 : kind === 'business' ? 620 : kind === 'card' ? 580 : 600) + (tight > 0.5 ? 60 : 0);
  if (score < minScore) return res(false, `Кредитный рейтинг ${score} ниже требуемого ${minScore}`, true);
  if (kind !== 'business' && dtiAfter > 0.5) return res(false, `Долговая нагрузка станет ${Math.round(dtiAfter * 100)}%: банки отказывают выше 50%`, true);
  if (kind === 'business') {
    const b = s.businesses.find((x) => x.stage !== 'closed');
    if (!b) return res(false, 'Кредит бизнесу выдают только действующему бизнесу');
  }
  return res(true);
}

export function issueLoan(c: Ctx, kind: LoanKind, bankId: string, amt: Money, months: number, toAcc: string, businessId?: string, collateralId?: string): Loan {
  const s = c.s;
  const rate = loanRate(s, kind, bankId);
  const l: Loan = {
    id: newId(s, 'l'), bankId, kind, businessId, personal: !businessId || s.businesses.find((b) => b.id === businessId)?.legal !== 'llc',
    principal: amt, balance: amt, rate, termMonths: months, payment: kind === 'card' || kind === 'micro' ? 0 : annuity(amt, rate, months),
    graceUntil: null, start: s.week, nextDue: s.week + (kind === 'micro' ? 4 : 4), overdueWeeks: 0, accrued: 0, collateralId,
  };
  if (kind === 'business' && s.businesses.find((b) => b.id === businessId)?.legal === 'llc') l.personal = true; // банки требуют поручительство
  s.loans.push(l);
  if (s.player.credit.firstCreditWeek === null) s.player.credit.firstCreditWeek = s.week;
  s.player.credit.apps.push(s.week);
  if (kind !== 'card') flow(c, toAcc, amt, 'loan', t('tx.loanIssued', { kind }), bankName(s, bankId), l.id);
  s.stats.loansTaken = (s.stats.loansTaken ?? 0) + 1;
  if (kind === 'micro') s.stats.micro = (s.stats.micro ?? 0) + 1;
  return l;
}

export function bankName(s: GameState, bankId: string) {
  if (bankId === MFO) return PROFILES[s.profile].mfoName;
  return s.banks.find((b) => b.id === bankId)?.name ?? '';
}

/** Сколько можно списать с карты, с учётом кредитки как резерва */
export function payFromCard(c: Ctx, amt: Money, kind: Parameters<typeof flow>[3], reason: ReturnType<typeof t>, cp?: string): Money {
  const s = c.s;
  const cd = card(s);
  const fromCard = Math.min(Math.max(cd.bal, 0), amt);
  if (fromCard > 0) flow(c, cd.id, -fromCard, kind, reason, cp);
  let rest = amt - fromCard;
  if (rest > 0) {
    // автоматически списывается с кредитной карты (покупка, льготный период)
    const cc = s.loans.find((l) => l.kind === 'card' && !l.closed && (l.limit ?? 0) - l.balance > 0);
    if (cc) {
      const take = Math.min(rest, (cc.limit ?? 0) - cc.balance);
      if (cc.balance === 0) cc.graceUntil = s.week + 8;
      cc.balance += take;
      rest -= take;
      c.txs.push({ id: newId(s, 't'), week: s.week, kind, reason: { key: 'tx.viaCredit', p: { what: reason.key } }, cp, postings: [{ acc: 'ext:creditcard', amt: take }, { acc: 'ext:' + kind, amt: -take }] });
      s.stats.cardUsed = 1;
    }
  }
  return rest; // не хватило
}

export function stepBanking(c: Ctx) {
  const s = c.s;
  const r = rng(s.seed, s.week, 'bank');
  // ставки накопительных — плавающие
  for (const a of s.accounts) {
    if (a.closed) continue;
    const b = s.banks.find((x) => x.id === a.bankId);
    if (a.kind === 'savings' && b) a.rate = savingsRate(s, b);
    if ((a.kind === 'savings' || a.kind === 'deposit') && a.rate) a.accrued += (a.bal * a.rate) / 52;
  }
  const monthStart = isMonthStart(s.week);
  if (monthStart) {
    for (const a of s.accounts) {
      if (a.closed || a.kind !== 'savings') continue;
      const amt = Math.floor(a.accrued);
      if (amt > 0) {
        flow(c, a.id, amt, 'interest', t('tx.interest', { name: a.name }), bankName(s, a.bankId ?? ''), a.id);
        s.player.year.depositInterest += amt;
        s.stats.interestEarned = (s.stats.interestEarned ?? 0) + amt;
      }
      a.accrued -= amt;
    }
  }
  // погашение вкладов
  for (const a of s.accounts) {
    if (a.closed || a.kind !== 'deposit' || a.termEnd === undefined || s.week < a.termEnd) continue;
    const extra = Math.floor(a.accrued);
    if (extra > 0) {
      flow(c, a.id, extra, 'interest', t('tx.interest', { name: a.name }), bankName(s, a.bankId ?? ''));
      s.player.year.depositInterest += extra;
    }
    move(c, a.id, card(s).id, a.bal, 'transfer', t('tx.depositMatured', { name: a.name }), a.id);
    a.closed = true;
    news(c, 'bank', 'news.depositMatured', { name: a.name });
  }
  // кредиты
  for (const l of s.loans) {
    if (l.closed) continue;
    stepLoan(c, l, monthStart);
  }
  s.loans = s.loans.filter((l) => !(l.closed && s.week - l.start > 520));
  // налог на проценты по вкладам — раз в год
  if (isYearStart(s.week)) {
    const T = PROFILE_TAX(s);
    const taxable = s.player.year.depositInterest - T.depositFree;
    if (taxable > 0) {
      const tax = Math.round(taxable * T.deposit);
      payFromCard(c, tax, 'tax', t('tx.depositTax'), 'Налоговая');
      s.player.year.taxesPaid += tax;
    }
  }
  // отзыв лицензий
  const def = s.crisis ? CRISIS[s.crisis.templateId] : null;
  if (def && s.crisis && s.week === s.crisis.impact + 1 && def.banksFail > 0) {
    const weak = s.banks.filter((b) => b.status === 'active' && b.id !== CARD_BANK).sort((a, b) => a.hidden.reliability - b.hidden.reliability);
    for (const b of weak.slice(0, def.banksFail)) revoke(c, b);
  }
  for (const b of s.banks) {
    if (b.status !== 'active' || b.id === CARD_BANK) continue;
    if (r.chance((1 - b.hidden.reliability) * 0.0003 * (1 + s.macro.creditTight * 8))) revoke(c, b);
  }
  s.player.credit.score = creditScore(s);
}

function stepLoan(c: Ctx, l: Loan, monthStart: boolean) {
  const s = c.s;
  const payAcc = l.businessId ? s.businesses.find((b) => b.id === l.businessId)?.acc : undefined;
  const reason = t('tx.loanPayment', { kind: l.kind });
  const bn = bankName(s, l.bankId);
  if (l.kind === 'micro') {
    // 0,8% в день, но не больше 130% переплаты (по мотивам закона)
    const cap = Math.round(l.principal * 2.3);
    l.balance = Math.min(cap, Math.round(l.balance * Math.pow(1.008, 7)));
    if (s.week >= l.nextDue) {
      const short = payFromCard(c, l.balance, 'loan', reason, bn);
      if (short === 0) {
        closeLoan(c, l);
      } else {
        const paid = l.balance - short;
        l.balance = short;
        void paid;
        overdue(c, l);
      }
    }
    return;
  }
  if (l.kind === 'card') {
    if (!monthStart) return;
    if (l.balance <= 0) return;
    if (!(l.graceUntil && s.week <= l.graceUntil)) {
      const interest = Math.round((l.balance * l.rate) / 12);
      l.balance += interest;
      s.stats.cardInterest = (s.stats.cardInterest ?? 0) + interest;
    }
    const min = Math.max(Math.round(l.balance * 0.05), Math.min(l.balance, loc(PROFILES[s.profile], 500)));
    const cd = card(s);
    const pay = Math.min(cd.bal, min);
    if (pay > 0) {
      flow(c, cd.id, -pay, 'loan', t('tx.cardMinPayment'), bn, l.id);
      l.balance -= pay;
    }
    if (pay < min) overdue(c, l);
    else {
      s.player.credit.onTime++;
      l.overdueWeeks = 0;
    }
    return;
  }
  // аннуитет
  if (l.accrued > 0) {
    // просроченный платёж: пытаемся погасить каждую неделю
    const short = tryPay(c, l, l.accrued, payAcc, reason, bn);
    if (short === 0) {
      l.accrued = 0;
      l.overdueWeeks = 0;
      news(c, 'bank', 'news.overdueCleared');
    } else {
      l.accrued = short + Math.round(short * 0.005);
      overdue(c, l);
    }
  }
  if (!monthStart || s.week < l.nextDue) return;
  const interest = Math.round((l.balance * l.rate) / 12);
  const principalPart = Math.min(l.balance, l.payment - interest);
  const shortI = tryPay(c, l, interest, payAcc, t('tx.loanInterest', { kind: l.kind }), bn, 'interest');
  const shortP = tryPay(c, l, principalPart, payAcc, reason, bn, 'loan');
  const short = shortI + shortP;
  l.balance -= principalPart;
  l.termMonths = Math.max(0, l.termMonths - 1);
  s.stats.interestPaid = (s.stats.interestPaid ?? 0) + interest;
  if (short > 0) {
    l.accrued += short;
    overdue(c, l);
  } else {
    s.player.credit.onTime++;
  }
  if (l.balance <= 0 && l.accrued === 0) closeLoan(c, l);
}

function tryPay(c: Ctx, l: Loan, amt: Money, payAcc: string | undefined, reason: ReturnType<typeof t>, bn: string, kind: 'loan' | 'interest' = 'loan'): Money {
  const s = c.s;
  if (amt <= 0) return 0;
  if (payAcc) {
    const a = acc(s, payAcc)!;
    const take = Math.min(Math.max(a.bal, 0), amt);
    if (take > 0) flow(c, a.id, -take, kind, reason, bn, l.id);
    amt -= take;
    if (amt > 0 && l.personal) amt = payFromCard(c, amt, kind, reason, bn);
    return amt;
  }
  return payFromCard(c, amt, kind, reason, bn);
}

function overdue(c: Ctx, l: Loan) {
  const s = c.s;
  l.overdueWeeks += 1;
  if (l.overdueWeeks === 1) {
    s.player.credit.late++;
    news(c, 'bank', 'news.overdue', { bank: bankName(s, l.bankId) });
    c.stops.add('overdue');
  }
  if (l.overdueWeeks === 5) {
    news(c, 'bank', 'news.collectors');
    s.player.stress = Math.min(100, s.player.stress + 10);
    c.stops.add('overdue');
  }
  if (l.overdueWeeks === 13) {
    s.player.credit.defaults++;
    news(c, 'bank', 'news.default', { bank: bankName(s, l.bankId) });
    c.stops.add('overdue');
    s.stats.defaults = (s.stats.defaults ?? 0) + 1;
  }
}

export function closeLoan(c: Ctx, l: Loan) {
  l.closed = true;
  l.balance = 0;
  l.accrued = 0;
  c.s.stats.loansRepaid = (c.s.stats.loansRepaid ?? 0) + 1;
  news(c, 'bank', 'news.loanClosed', { bank: bankName(c.s, l.bankId) });
}

export function revoke(c: Ctx, b: Bank) {
  const s = c.s;
  b.status = 'revoked';
  const P = PROFILES[s.profile];
  const limit = loc(P, P.insurance * P.ppp);
  const accs = s.accounts.filter((a) => !a.closed && a.bankId === b.id && (a.kind === 'savings' || a.kind === 'deposit'));
  const total = accs.reduce((x, a) => x + a.bal + Math.floor(a.accrued), 0);
  news(c, 'bank', 'news.licenseRevoked', { bank: b.name });
  if (total === 0) return;
  const insured = Math.min(total, limit);
  const lost = total - insured;
  for (const a of accs) {
    flow(c, a.id, -a.bal, 'transfer', t('tx.bankFailed', { bank: b.name }), b.name);
    a.closed = true;
  }
  flow(c, card(s).id, insured, 'transfer', t('tx.insurancePayout'), 'Агентство страхования вкладов');
  if (lost > 0) {
    s.scheduled.push({ at: s.week + 26, effects: [{ k: 'money', amt: Math.round(lost * 0.25), reason: 'bankRecovery' }], src: t('tx.bankRecovery', { bank: b.name }) });
    s.stats.lostOverInsurance = (s.stats.lostOverInsurance ?? 0) + lost;
  } else {
    s.stats.insuredSaved = 1;
  }
  c.stops.add('majorEvent');
}

export function accountName(kind: Account['kind'], bank: string, extra = ''): string {
  const n: Record<string, string> = { savings: 'Накопительный', deposit: 'Вклад', broker: 'Брокерский счёт', iis: 'ИИС', crypto: 'Криптобиржа', alt: 'Альтернативные', fx: 'Валютный' };
  return (n[kind] ?? kind) + (extra ? ' ' + extra : '') + (bank ? ' · ' + bank : '');
}
