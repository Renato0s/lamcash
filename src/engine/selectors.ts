import type { GameState, Money, T } from './types';
import { liquid, breakdown } from './valuation';
import { livingCost } from './player';
import { monthlyPayments, dti } from './banking';
import { brokerState, MARGIN_MAINT } from './market';
import { cashForecast } from './business';
import { t } from './ctx';
import { EVENT } from '../config/events';
import { PROFILES } from '../config/profiles';
import { modelOf, homeOf, upkeepMonthly } from './shop';

/** Подушка: сколько месяцев обязательных расходов и платежей покрывают ликвидные деньги. */
export function cushion(s: GameState): number {
  const need = livingCost(s).total + monthlyPayments(s);
  return liquid(s) / Math.max(1, need);
}

/** Денежный поток за месяц: средние входы и выходы карты за последние ~4 недели по журналу не храним в state, поэтому считаем по модели. */
export function monthlyCashflow(s: GameState): { income: Money; expense: Money; net: Money; parts: { label: string; amt: Money }[] } {
  const parts: { label: string; amt: Money }[] = [];
  const j = s.player.job;
  if (j) parts.push({ label: 'Зарплата после налога', amt: Math.round(j.monthly * j.fte * (1 - PROFILES[s.profile].incomeTax.rate)) });
  if (s.player.retired) parts.push({ label: 'Пенсия', amt: Math.round(PROFILES[s.profile].ppp ? (22_000 / PROFILES[s.profile].ppp) * 100 * s.macro.cpi : 0) });
  let rent = 0;
  for (const p of s.properties) if (p.tenant) rent += Math.round(p.tenant.rent * 0.95);
  if (rent) parts.push({ label: 'Аренда от жильцов', amt: rent });
  let interest = 0;
  for (const a of s.accounts) if (!a.closed && (a.kind === 'savings' || a.kind === 'deposit') && a.rate) interest += Math.round((a.bal * a.rate) / 12);
  if (interest) parts.push({ label: 'Проценты по вкладам', amt: interest });
  const lc = livingCost(s);
  parts.push({ label: s.player.ownsHome ? 'Коммунальные' : 'Аренда жилья', amt: -lc.housing });
  parts.push({ label: 'Еда, транспорт, связь', amt: -lc.other });
  let upkeep = 0;
  for (const it of s.player.items) {
    const m = modelOf(it);
    if (m) upkeep += upkeepMonthly(s, m);
  }
  for (const p of s.properties) {
    const h = homeOf(p);
    if (h) upkeep += upkeepMonthly(s, h);
  }
  if (upkeep) parts.push({ label: 'Содержание машин, домов, яхт', amt: -upkeep });
  const pay = monthlyPayments(s);
  if (pay) parts.push({ label: 'Платежи по кредитам', amt: -pay });
  if (s.bankruptcy) parts.push({ label: 'Реструктуризация', amt: -s.bankruptcy.monthly });
  const income = parts.filter((p) => p.amt > 0).reduce((a, p) => a + p.amt, 0);
  const expense = -parts.filter((p) => p.amt < 0).reduce((a, p) => a + p.amt, 0);
  return { income, expense, net: income - expense, parts };
}

export interface Attention {
  level: 'danger' | 'warn' | 'info';
  text: T;
  to?: string; // куда вести в UI
}

/** «Требует внимания»: всё, что может стоить денег, если игрок не отреагирует. */
export function attention(s: GameState): Attention[] {
  const out: Attention[] = [];
  for (const ev of s.events.active) {
    const def = EVENT[ev.eventId];
    out.push({ level: def.severity === 'major' ? 'danger' : 'warn', text: t('att.event', { title: def.title, weeks: Math.max(0, ev.deadline - s.week) }), to: 'event:' + ev.iid });
  }
  if (s.stats.marginCallWeek === s.week) out.push({ level: 'danger', text: t('att.marginCall'), to: 'invest' });
  for (const a of s.accounts.filter((x) => x.kind === 'broker' && !x.closed)) {
    const st = brokerState(s, a.id);
    if (st.long + st.short > 0 && st.level < MARGIN_MAINT * 1.6 && s.stats.marginCallWeek !== s.week) out.push({ level: 'warn', text: t('att.marginNear', { pct: Math.round(st.level * 100) }), to: 'invest' });
  }
  for (const l of s.loans) if (!l.closed && l.overdueWeeks > 0) out.push({ level: 'danger', text: t('att.overdue', { weeks: l.overdueWeeks }), to: 'bank' });
  if ((s.stats.livingArrears ?? 0) > 0) out.push({ level: 'danger', text: t('att.arrears', { amt: Math.round((s.stats.livingArrears ?? 0) / 100) }), to: 'bank' });
  if (s.stats.bankruptcyOffer) out.push({ level: 'danger', text: t('att.bankruptcy'), to: 'bank' });
  for (const b of s.businesses) {
    if (b.stage === 'closed') continue;
    const f = cashForecast(s, b);
    if (f < 0) out.push({ level: 'danger', text: t('att.cashGap', { name: b.name, amt: Math.round(-f / 100) }), to: 'biz:' + b.id });
    if (b.saleOffer) out.push({ level: 'info', text: t('att.saleOffer', { name: b.name, price: Math.round(b.saleOffer.price / 100) }), to: 'biz:' + b.id });
    if (b.leaseEnd - s.week <= 6 && b.leaseEnd > s.week && !b.propertyId) out.push({ level: 'warn', text: t('att.lease', { name: b.name, weeks: b.leaseEnd - s.week }), to: 'biz:' + b.id });
  }
  const cc = s.loans.find((l) => l.kind === 'card' && !l.closed && l.balance > 0);
  if (cc && cc.graceUntil && cc.graceUntil - s.week <= 2 && cc.graceUntil >= s.week) out.push({ level: 'warn', text: t('att.grace', { weeks: cc.graceUntil - s.week }), to: 'bank' });
  for (const a of s.accounts) if (a.kind === 'deposit' && !a.closed && a.termEnd && a.termEnd - s.week <= 2 && a.termEnd >= s.week) out.push({ level: 'info', text: t('att.depositEnds', { name: a.name }), to: 'bank' });
  const cu = cushion(s);
  if (cu < 1) out.push({ level: 'warn', text: t('att.cushion', { m: cu.toFixed(1) }), to: 'bank' });
  if (dti(s) > 0.5) out.push({ level: 'warn', text: t('att.dti', { pct: Math.round(dti(s) * 100) }), to: 'bank' });
  if (!s.player.job && !s.player.jobSearch && !s.player.retired && s.businesses.every((b) => b.stage === 'closed')) out.push({ level: 'warn', text: t('att.noIncome'), to: 'more' });
  if (s.player.stress > 70) out.push({ level: 'warn', text: t('att.stress', { v: Math.round(s.player.stress) }), to: 'more' });
  if (s.macro.signals.length >= 2) out.push({ level: 'info', text: t('att.signals', { n: s.macro.signals.length }), to: 'economy' });
  return out;
}

export function netWorthParts(s: GameState) {
  return breakdown(s);
}
