import { describe, expect, it } from 'vitest';
import { game, must, card } from './helpers';
import { tick } from '../src/engine/tick';
import { applyAction } from '../src/engine/actions';
import { SHOP } from '../src/config/shop';
import { shopPrice, statusPoints, comfortRelief } from '../src/engine/shop';
import { netWorth } from '../src/engine/valuation';
import { promotionChance } from '../src/engine/player';
import type { GameState } from '../src/engine/types';

const rich = (s: GameState, rub = 2_000_000_000) => must(s, { t: 'dev', cmd: 'money', amt: rub * 100 });
const run = (s: GameState, weeks: number) => {
  for (let i = 0; i < weeks; i++) {
    s.events.active = [];
    s = tick(s).state;
  }
  return s;
};

describe('покупки', () => {
  it('каталог: 10 машин, 8 домов, 2 яхты, цены растут внутри класса', () => {
    const by = (c: string) => SHOP.filter((x) => x.cat === c);
    expect(by('car')).toHaveLength(10);
    expect(by('home')).toHaveLength(8);
    expect(by('yacht')).toHaveLength(2);
    for (const c of ['car', 'home', 'yacht']) {
      const p = by(c).map((x) => x.rub);
      expect([...p].sort((a, b) => a - b)).toEqual(p);
      const u = by(c).map((x) => x.usd);
      expect([...u].sort((a, b) => a - b)).toEqual(u);
    }
  });

  it('каждую вещь можно купить и продать, капитал не теряется на ровном месте', () => {
    let s = rich(game(1));
    for (const x of SHOP) {
      const nw0 = netWorth(s);
      const price = shopPrice(s, x);
      s = must(s, { t: 'shopBuy', id: x.id, living: x.id === 'villa' });
      const lost = nw0 - netWorth(s);
      // при покупке теряется наценка салона и комиссия, но не больше 16% цены
      expect(lost).toBeGreaterThanOrEqual(0);
      expect(lost).toBeLessThanOrEqual(price * 0.16 + 1);
    }
    expect(s.player.items.filter((i) => i.model)).toHaveLength(12);
    expect(s.properties.filter((p) => p.kind === 'home')).toHaveLength(8);
    expect(statusPoints(s)).toBeGreaterThan(26);
    expect(comfortRelief(s)).toBeLessThanOrEqual(1.1);
    const it = s.player.items[0];
    s = must(s, { t: 'sellItem', id: it.id });
    expect(s.player.items.some((x) => x.id === it.id)).toBe(false);
  });

  it('содержание списывается каждый месяц, машины дешевеют, классика дорожает', () => {
    let s = rich(game(2), 200_000_000);
    s = must(s, { t: 'shopBuy', id: 'kaito' });
    s = must(s, { t: 'shopBuy', id: 'zarya' });
    const k0 = s.player.items.find((i) => i.model === 'kaito')!.value;
    const z0 = s.player.items.find((i) => i.model === 'zarya')!.value;
    const cpi0 = s.macro.cpi;
    s = run(s, 52 * 3);
    const kaito = s.player.items.find((i) => i.model === 'kaito')!;
    const zarya = s.player.items.find((i) => i.model === 'zarya')!;
    const infl = s.macro.cpi / cpi0;
    expect(kaito.value / k0 / infl).toBeLessThan(0.7);
    expect(zarya.value / z0 / infl).toBeGreaterThan(1.03);
    expect(s.stats.upkeepPaid).toBeGreaterThan(0);
  });

  it('яхта в чартере приносит доход в сезон, но не окупает содержание', () => {
    let s = rich(game(3), 300_000_000);
    s = must(s, { t: 'shopBuy', id: 'aeolus' });
    const y = s.player.items.find((i) => i.kind === 'yacht')!;
    s = must(s, { t: 'charter', id: y.id, on: true });
    const up0 = s.stats.upkeepPaid ?? 0;
    s = run(s, 52 * 2);
    const income = s.stats.charterIncome ?? 0;
    const upkeep = (s.stats.upkeepPaid ?? 0) - up0;
    expect(income).toBeGreaterThan(0);
    expect(income).toBeLessThan(upkeep);
    expect(income).toBeGreaterThan(upkeep * 0.4);
  });

  it('дом в ипотеку: можно жить, можно сдавать, переезд освобождает старый', () => {
    let s = rich(game(4), 20_000_000);
    s = must(s, { t: 'shopBuy', id: 'cottage', loan: true, down: 4_800_000 * 100, living: true });
    expect(s.loans.some((l) => l.kind === 'mortgage' && !l.closed)).toBe(true);
    expect(s.player.ownsHome).toBe(true);
    s = must(s, { t: 'shopBuy', id: 'bungalow' });
    const bung = s.properties.find((p) => p.homeId === 'bungalow')!;
    s = must(s, { t: 'moveIn', id: bung.id });
    expect(s.properties.find((p) => p.homeId === 'cottage')!.living).toBe(false);
    s = run(s, 26);
    const cot = s.properties.find((p) => p.homeId === 'cottage')!;
    // пустой дом рано или поздно находит арендатора
    expect(cot.tenant).not.toBeNull();
  });

  it('автокредит: банк проверяет нагрузку, при продаже машины кредит гасится', () => {
    let s = game(5);
    const r = applyAction(s, { t: 'shopBuy', id: 'cavallo', loan: true });
    expect(r.ok).toBe(false);
    s = must(s, { t: 'shopBuy', id: 'zarya', loan: true, down: 80_000 * 100 });
    const it = s.player.items[0];
    expect(it.loanId).toBeTruthy();
    s = must(s, { t: 'sellItem', id: it.id });
    expect(s.loans.find((l) => l.id === it.loanId)!.closed).toBe(true);
    expect(card(s).bal).toBeGreaterThan(0);
  });

  it('мечта отмечается и закрывается покупкой', () => {
    let s = rich(game(6), 10_000_000);
    s = must(s, { t: 'dream', id: 'kaito' });
    expect(s.player.dream).toBe('kaito');
    s = must(s, { t: 'shopBuy', id: 'kaito' });
    expect(s.player.dream).toBeNull();
    expect(s.stats.dreamsDone).toBe(1);
  });
});

describe('события вокруг покупок', () => {
  it('коллекционер выкупает «Зарю» дороже рынка', () => {
    let s = rich(game(9), 1_000_000);
    s = must(s, { t: 'shopBuy', id: 'zarya' });
    const value = s.player.items[0].value;
    s = must(s, { t: 'dev', cmd: 'event', id: 'collector' });
    const ev = s.events.active.find((e) => e.eventId === 'collector')!;
    expect(Number(ev.params.price)).toBeGreaterThan(value * 1.3);
    const before = card(s).bal;
    s = must(s, { t: 'eventChoose', iid: ev.iid, choice: 0 });
    expect(s.player.items).toHaveLength(0);
    expect(card(s).bal - before).toBe(Number(ev.params.price));
  });
});

describe('карьера', () => {
  it('офисный сотрудник за 10 лет получает хотя бы одно повышение, курсы ускоряют', () => {
    let lazy = 0;
    let learner = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let a = game(seed);
      let b = game(seed);
      b = rich(b, 1_000_000);
      for (let i = 0; i < 4; i++) b = must(b, { t: 'course', skill: 'management' });
      a = run(a, 520);
      b = run(b, 520);
      lazy += a.player.career.rank;
      learner += b.player.career.rank;
      expect(a.player.career.rank).toBeGreaterThanOrEqual(1);
    }
    expect(learner).toBeGreaterThan(lazy);
  }, 120_000);

  it('студент до диплома не растёт, после диплома может', () => {
    const s = game(7, { background: 'student' });
    const s2 = { ...s, week: 13 * 8, player: { ...s.player, career: { rank: 0, since: 0, askedWeek: null } } };
    expect(promotionChance(s2)).toBe(0);
  });

  it('попросить повышение раньше срока нельзя, после отказа — только через полгода', () => {
    let s = game(8);
    expect(applyAction(s, { t: 'askPromotion' }).ok).toBe(false);
    s = { ...s, week: 60, player: { ...s.player, career: { rank: 0, since: 0, askedWeek: null }, skills: { ...s.player.skills, management: 0 } } };
    const r = applyAction(s, { t: 'askPromotion' });
    expect(r.ok).toBe(true);
    if (r.state.player.career.rank === 0) expect(applyAction(r.state, { t: 'askPromotion' }).ok).toBe(false);
  });
});
