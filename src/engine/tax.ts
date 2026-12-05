import type { GameState, Money } from './types';
import { PROFILES } from '../config/profiles';
import { mul } from './money';

/** Налоги физлица и бизнеса «по мотивам» законов. Ставки и лимиты в config/profiles.ts. */
export function PROFILE_TAX(s: GameState) {
  const P = PROFILES[s.profile];
  return {
    income: P.incomeTax.rate,
    income2: P.incomeTax.rate2,
    above: Math.round(P.incomeTax.above * 100),
    capGains: P.capGainsTax,
    dividend: P.dividendTax,
    deposit: P.depositTax,
    depositFree: Math.round(P.depositFree * 100),
    payroll: P.payrollTax,
  };
}

/** Налог с зарплаты с учётом прогрессии: облагаем приращение годовой базы. */
export function incomeTaxFor(s: GameState, gross: Money): Money {
  const T = PROFILE_TAX(s);
  const before = s.player.year.salaryGross;
  const after = before + gross;
  const low = Math.max(0, Math.min(after, T.above) - Math.min(before, T.above));
  const high = gross - low;
  return mul(low, T.income) + mul(high, T.income2);
}

export function bizTaxRate(s: GameState, regime: 'npd' | 'usn6' | 'usn15') {
  const P = PROFILES[s.profile];
  return regime === 'npd' ? P.usn.npd : regime === 'usn6' ? P.usn.six : P.usn.fifteen;
}
