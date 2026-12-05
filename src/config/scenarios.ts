import type { BackgroundId, CityType, GameState, GoalId, ProfileId } from '../engine/types';
import { netWorth, realNetWorth } from '../engine/valuation';
import { PROFILES } from './profiles';

/** Сценарии-челленджи: фиксированный seed, условия и цель. Рекорды хранятся локально. */
export interface Scenario {
  id: string;
  title: string;
  desc: string;
  seed: number;
  profile: ProfileId;
  background: BackgroundId;
  city: CityType;
  goal: GoalId;
  weeks: number;
  rules: GameState['rules'];
  startCapital?: number;
  /** Результат для таблицы рекордов (больше — лучше) и признак победы */
  score: (s: GameState) => { value: number; label: string; win: boolean };
}

const M = (s: GameState, rub: number) => Math.round((rub / PROFILES[s.profile].ppp) * 100);

export const SCENARIOS: Scenario[] = [
  {
    id: 'million3', title: 'Миллион за 3 года', desc: 'Офисный сотрудник, 150 000 ₽. Нужно довести капитал до 1 000 000 ₽ за 156 недель любыми средствами.',
    seed: 1003, profile: 'RUB', background: 'office', city: 'million', goal: 'firstMillion', weeks: 156, rules: {},
    score: (s) => ({ value: netWorth(s), label: 'Капитал', win: netWorth(s) >= M(s, 1_000_000) }),
  },
  {
    id: 'survive98', title: 'Пережить дефолт', desc: 'Через 30 недель случится дефолт с девальвацией. Сохраните реальный капитал к концу второго года.',
    seed: 1998, profile: 'RUB', background: 'seller', city: 'million', goal: 'sandbox', weeks: 104, rules: { forceCrisis: { id: 'default98', week: 30 } }, startCapital: 400_000,
    score: (s) => ({ value: realNetWorth(s), label: 'Реальный капитал', win: realNetWorth(s) >= M(s, 400_000) }),
  },
  {
    id: 'onlyMarket', title: 'Только биржа', desc: 'Бизнес закрыт, кредиты запрещены. Обгоните индекс за 5 лет: важна доходность, а не зарплата.',
    seed: 2024, profile: 'RUB', background: 'programmer', city: 'capital', goal: 'sandbox', weeks: 260, rules: { noBusiness: true, noLoans: true }, startCapital: 500_000,
    score: (s) => ({ value: realNetWorth(s), label: 'Реальный капитал', win: realNetWorth(s) >= M(s, 2_500_000) }),
  },
  {
    id: 'bizNoLoans', title: 'Бизнес без кредитов', desc: 'Продавец, малый город, никаких кредитов. Постройте бизнес с прибылью 100 000 ₽ в месяц за 4 года.',
    seed: 777, profile: 'RUB', background: 'seller', city: 'small', goal: 'sandbox', weeks: 208, rules: { noLoans: true, noMarket: true },
    score: (s) => {
      const p = s.businesses.filter((b) => b.stage !== 'closed').reduce((a, b) => a + (b.months[b.months.length - 1]?.net ?? 0), 0);
      return { value: p, label: 'Прибыль бизнеса в месяц', win: p >= M(s, 100_000) * s.macro.cpi };
    },
  },
  {
    id: 'usdIndex', title: 'Долларовый индексатор', desc: 'Профиль USD. Каждый месяц откладывайте и переиграйте бота-индексатора за 10 лет.',
    seed: 4242, profile: 'USD', background: 'office', city: 'million', goal: 'independence', weeks: 520, rules: {},
    score: (s) => ({ value: realNetWorth(s), label: 'Реальный капитал', win: realNetWorth(s) >= M(s, 6_000_000) }),
  },
];
