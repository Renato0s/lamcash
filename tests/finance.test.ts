import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/engine/actions';
import { makeCtx } from '../src/engine/ctx';
import { revoke } from '../src/engine/banking';
import { checkMargin, duration, brokerState, MARGIN_MAINT } from '../src/engine/market';
import { PROFILES, loc } from '../src/config/profiles';
import { game, must, card } from './helpers';

describe('банк', () => {
  it('страховка вкладов: до лимита вернут, сверх лимита — нет', () => {
    let s = game(1);
    const P = PROFILES.RUB;
    const limit = loc(P, P.insurance * P.ppp);
    s = must(s, { t: 'dev', cmd: 'money', amt: limit + 50_000_000 });
    const bank = s.banks[1];
    s = must(s, { t: 'openSavings', bankId: bank.id, amt: limit + 40_000_000 });
    const before = card(s).bal;
    const st = structuredClone(s);
    const c = makeCtx(st);
    revoke(c, st.banks[1]);
    expect(card(st).bal - before).toBe(limit);
    expect(st.stats.lostOverInsurance).toBe(40_000_000);
    expect(st.scheduled.some((x) => x.effects.some((e) => e.k === 'money'))).toBe(true);
    expect(st.accounts.filter((a) => a.bankId === bank.id && a.kind === 'savings').every((a) => a.closed)).toBe(true);
  });

  it('вклад меньше минимума отклоняется', () => {
    const s = game(1);
    const r = applyAction(s, { t: 'openDeposit', bankId: s.banks[0].id, amt: 100_000, months: 12 });
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });
});

describe('биржа', () => {
  it('дюрация: длинная облигация чувствительнее короткой, бескупонная ≈ сроку', () => {
    const s = game(1);
    const bonds = s.market.bonds.filter((b) => b.status === 'active').sort((a, b) => a.maturity - b.maturity);
    const short = bonds[0];
    const long = bonds[bonds.length - 1];
    expect(duration(s, long)).toBeGreaterThan(duration(s, short));
    expect(duration(s, long)).toBeLessThanOrEqual((long.maturity - s.week) / 52 + 1e-9);
    const zero = { ...long, coupon: 0 };
    expect(Math.abs(duration(s, zero) - (zero.maturity - s.week) / 52)).toBeLessThan(0.05);
  });

  it('маржин-колл: предупреждение, через неделю — принудительное закрытие', () => {
    let s = game(3);
    s.stats.maxLevel = 1; // открыть плечо
    s = must(s, { t: 'openBroker' });
    const br = s.accounts.find((a) => a.kind === 'broker')!;
    s = must(s, { t: 'transfer', from: card(s).id, to: br.id, amt: 10_000_000 });
    const co = s.companies.find((x) => !x.isPlayer && x.status === 'listed')!;
    const qty = Math.floor((25_000_000 / co.price));
    s = must(s, { t: 'buy', acc: br.id, kind: 'stock', ref: co.id, qty });
    expect(s.accounts.find((a) => a.id === br.id)!.bal).toBeLessThan(0);
    // обвал бумаги на 50%
    const c1 = makeCtx(structuredClone(s));
    const co1 = c1.s.companies.find((x) => x.id === co.id)!;
    co1.price = Math.round(co1.price * 0.5);
    co1.bar = { o: co1.price, h: co1.price, l: co1.price, c: co1.price, path: [co1.price] };
    expect(brokerState(c1.s, br.id).level).toBeLessThan(MARGIN_MAINT);
    checkMargin(c1);
    expect(c1.stops.has('marginCall')).toBe(true);
    expect(c1.s.holdings.some((h) => h.ref === co.id)).toBe(true);
    c1.s.week += 1;
    checkMargin(c1);
    const left = c1.s.holdings.find((h) => h.ref === co.id);
    expect(!left || left.qty < qty).toBe(true);
    expect(c1.txs.some((t) => t.reason.key === 'tx.forcedClose')).toBe(true);
  });

  it('без плеча нельзя купить больше, чем есть денег', () => {
    let s = game(3);
    s = must(s, { t: 'openBroker' });
    const br = s.accounts.find((a) => a.kind === 'broker')!;
    s = must(s, { t: 'transfer', from: card(s).id, to: br.id, amt: 1_000_000 });
    const co = s.companies.find((x) => !x.isPlayer && x.status === 'listed')!;
    const r = applyAction(s, { t: 'buy', acc: br.id, kind: 'stock', ref: co.id, qty: Math.ceil(5_000_000 / co.price) });
    expect(r.ok).toBe(false);
  });
});

describe('отказы действий', () => {
  const s = game(5);
  const cases: [string, Parameters<typeof applyAction>[1]][] = [
    ['перевод больше баланса', { t: 'transfer', from: 'a1', to: 'a1', amt: 999_999_999_999 }],
    ['отрицательная сумма', { t: 'openSavings', bankId: 'bank0', amt: -5 }],
    ['продажа несуществующей бумаги', { t: 'sell', holdingId: 'nope', qty: 1 }],
    ['покупка без брокерского счёта', { t: 'buy', acc: 'a1', kind: 'stock', ref: 'c0', qty: 1 }],
    ['ипотека на чужое предложение', { t: 'propBuy', offerId: 'nope', mortgage: true }],
    ['событие, которого нет', { t: 'eventChoose', iid: 'nope', choice: 0 }],
    ['огромный кредит', { t: 'loanApply', bankId: 'bank0', kind: 'consumer', amt: 100_000_000_000, months: 12 }],
  ];
  for (const [name, a] of cases)
    it(name, () => {
      const r = applyAction(s, a);
      expect(r.ok).toBe(false);
      expect(typeof r.error).toBe('string');
      expect(r.state).toBe(s);
    });
});
