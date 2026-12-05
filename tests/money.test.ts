import { describe, expect, it } from 'vitest';
import { annuity, compound, bankRound, mul } from '../src/engine/money';
import { incomeTaxFor } from '../src/engine/tax';
import { game } from './helpers';

describe('деньги', () => {
  it('банковское округление: половина к чётному', () => {
    expect(bankRound(2.5)).toBe(2);
    expect(bankRound(3.5)).toBe(4);
    expect(bankRound(-2.5)).toBe(-2);
    expect(mul(1001, 0.5)).toBe(500);
    expect(() => bankRound(NaN)).toThrow();
  });

  it('аннуитет совпадает с эталонным расчётом', () => {
    // 1 000 000 ₽ на 12 мес. под 12% → 88 848,79 ₽
    expect(annuity(100_000_000, 0.12, 12)).toBe(8_884_879);
    // 3 млн на 20 лет под 16% → 41 737,68 ₽
    expect(annuity(300_000_000, 0.16, 240)).toBe(4_173_768);
    // нулевая ставка — просто деление
    expect(annuity(120_000, 0, 12)).toBe(10_000);
    // сумма платежей больше тела долга
    const p = annuity(50_000_000, 0.2, 36);
    expect(p * 36).toBeGreaterThan(50_000_000);
  });

  it('сложный процент', () => {
    // 100 000 под 10% с ежемесячной капитализацией на 10 лет = 270 704,15
    expect(compound(10_000_000, 0.1, 10)).toBe(27_070_415);
    // ежегодная капитализация: 1,1^10
    expect(compound(10_000_000, 0.1, 10, 1)).toBe(25_937_425);
  });

  it('НДФЛ прогрессивный: выше порога — повышенная ставка', () => {
    const s = game();
    s.player.year.salaryGross = 0;
    expect(incomeTaxFor(s, 10_000_000)).toBe(1_300_000); // 13% со 100 тыс.
    s.player.year.salaryGross = 500_000_000; // уже 5 млн за год
    const tax = incomeTaxFor(s, 10_000_000);
    expect(tax).toBeGreaterThan(1_300_000); // 15% сверху
    expect(tax).toBe(1_500_000);
  });
});
