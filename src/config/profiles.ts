import type { BackgroundId, CityType, Cur, Money, ProfileId, Difficulty } from '../engine/types';

/**
 * Макропрофиль страны. Все суммы шаблонов (бизнесы, недвижимость, события) заданы
 * в рублях миллионника и делятся на ppp для профиля USD. Это упрощение: цены в двух
 * экономиках отличаются не одним коэффициентом, но для MVP разница структуры несущественна.
 */
export interface Profile {
  id: ProfileId;
  cur: Cur;
  foreign: Cur[];
  ppp: number;
  startCapital: number; // в единицах валюты
  baseInflation: number;
  targetInflation: number;
  neutralReal: number;
  startKeyRate: number;
  fxStart: Partial<Record<Cur, number>>;
  fxVol: number;
  fxOilBeta: number;
  foreignRate: number;
  salaries: Record<BackgroundId, number>; // в месяц, до налога
  expenses: Record<BackgroundId, number>; // обязательные в месяц
  housingShare: Record<BackgroundId, number>;
  incomeTax: { rate: number; above: number; rate2: number };
  capGainsTax: number;
  dividendTax: number;
  depositTax: number;
  depositFree: number; // необлагаемый доход по вкладам в год
  iis: { name: string; limit: number; deduction: number; lockYears: number };
  payrollTax: number;
  usn: { six: number; fifteen: number; min: number; npd: number; npdLimit: number; label6: string; label15: string; labelNpd: string };
  insurance: number;
  crisisPool: string[];
  bankNames: string[];
  mfoName: string;
  employers: string[];
  rivalNames: string[];
  city: Record<CityType, { label: string; salary: number; rent: number; demand: number; costs: number }>;
}

export const PROFILES: Record<ProfileId, Profile> = {
  RUB: {
    id: 'RUB',
    cur: 'RUB',
    foreign: ['USD', 'EUR'],
    ppp: 1,
    startCapital: 150_000,
    baseInflation: 0.065,
    targetInflation: 0.04,
    neutralReal: 0.025,
    startKeyRate: 0.12,
    fxStart: { RUB: 1, USD: 90, EUR: 98 },
    fxVol: 0.13,
    fxOilBeta: -0.35,
    foreignRate: 0.035,
    salaries: { student: 25_000, seller: 55_000, office: 80_000, programmer: 150_000 },
    expenses: { student: 13_000, seller: 33_000, office: 50_000, programmer: 116_000 },
    housingShare: { student: 0, seller: 0.42, office: 0.43, programmer: 0.45 },
    incomeTax: { rate: 0.13, above: 2_400_000, rate2: 0.15 },
    capGainsTax: 0.13,
    dividendTax: 0.13,
    depositTax: 0.13,
    depositFree: 210_000,
    iis: { name: 'ИИС', limit: 400_000, deduction: 0.13, lockYears: 3 },
    payrollTax: 0.3,
    usn: { six: 0.06, fifteen: 0.15, min: 0.01, npd: 0.05, npdLimit: 2_400_000, label6: 'УСН 6% «доходы»', label15: 'УСН 15% «доходы минус расходы»', labelNpd: 'Самозанятый (НПД)' },
    insurance: 1_400_000,
    crisisPool: ['default98', 'mortgage08', 'commodity14', 'lockdown', 'dotcom', 'bankPanic', 'supply', 'hyper'],
    bankNames: ['Nova Bank', 'Банк Полярис', 'Ладья Банк', 'Мерид Банк'],
    mfoName: 'Финвспышка',
    employers: ['ООО «Северный ветер»', 'АО «Техносфера»', 'ООО «Ромашка Ритейл»', 'ООО «Гранит Софт»'],
    rivalNames: ['Артём Волков', 'Ксения Лебедева', 'Тимур Аскаров'],
    city: {
      capital: { label: 'Столица', salary: 1.35, rent: 1.7, demand: 1.3, costs: 1.45 },
      million: { label: 'Миллионник', salary: 1, rent: 1, demand: 1, costs: 1 },
      small: { label: 'Малый город', salary: 0.75, rent: 0.6, demand: 0.65, costs: 0.72 },
    },
  },
  USD: {
    id: 'USD',
    cur: 'USD',
    foreign: ['EUR'],
    ppp: 15,
    startCapital: 10_000,
    baseInflation: 0.025,
    targetInflation: 0.02,
    neutralReal: 0.008,
    startKeyRate: 0.035,
    fxStart: { USD: 1, EUR: 1.08 },
    fxVol: 0.08,
    fxOilBeta: 0,
    foreignRate: 0.025,
    salaries: { student: 1_500, seller: 3_000, office: 5_000, programmer: 10_000 },
    expenses: { student: 700, seller: 1_650, office: 3_050, programmer: 7_800 },
    housingShare: { student: 0, seller: 0.45, office: 0.45, programmer: 0.48 },
    incomeTax: { rate: 0.12, above: 48_000, rate2: 0.22 },
    capGainsTax: 0.15,
    dividendTax: 0.15,
    depositTax: 0.12,
    depositFree: 0,
    iis: { name: 'Пенсионный счёт (аналог IRA)', limit: 7_000, deduction: 0.12, lockYears: 3 },
    payrollTax: 0.0765,
    usn: { six: 0.08, fifteen: 0.21, min: 0.0, npd: 0.153, npdLimit: 160_000, label6: 'Sole proprietor: налог с выручки', label15: 'LLC: налог с прибыли', labelNpd: 'Фриланс (self-employment tax)' },
    insurance: 250_000,
    crisisPool: ['mortgage08', 'lockdown', 'dotcom', 'bankPanic', 'supply'],
    bankNames: ['Nova Bank', 'Harbor Trust', 'Pinewell Bank', 'Ridgeline Savings'],
    mfoName: 'QuickCash Loans',
    employers: ['Northwind LLC', 'Brightline Inc.', 'Maple Retail Co.', 'Granite Soft'],
    rivalNames: ['Jake Turner', 'Olivia Hart', 'Ryan Brooks'],
    city: {
      capital: { label: 'Мегаполис', salary: 1.3, rent: 1.8, demand: 1.3, costs: 1.45 },
      million: { label: 'Крупный город', salary: 1, rent: 1, demand: 1, costs: 1 },
      small: { label: 'Малый город', salary: 0.8, rent: 0.6, demand: 0.65, costs: 0.75 },
    },
  },
};

export interface BackgroundDef {
  id: BackgroundId;
  label: string;
  job: string;
  strength: string;
  limit: string;
  age: number;
  startLevel: number;
  skills: Partial<Record<'finance' | 'sales' | 'management' | 'it' | 'negotiation', number>>;
  skillGrowth: number;
  stressMult: number;
  creditDelayWeeks: number;
  bizDiscount: Partial<Record<string, number>>;
}

export const BACKGROUNDS: Record<BackgroundId, BackgroundDef> = {
  student: {
    id: 'student', label: 'Студент', job: 'Подработка', age: 19, startLevel: 1,
    strength: 'Навыки растут на 20% быстрее, нет аренды, самый длинный горизонт',
    limit: 'Нет кредитной истории: кредиты только через полгода',
    skills: { finance: 1, sales: 1, it: 1 }, skillGrowth: 1.2, stressMult: 0.9, creditDelayWeeks: 26, bizDiscount: {},
  },
  seller: {
    id: 'seller', label: 'Продавец', job: 'Продавец-консультант', age: 26, startLevel: 2,
    strength: 'Торговля и услуги стартуют на 10% дешевле, навык продаж',
    limit: 'Финансовая грамотность на нуле',
    skills: { sales: 3, negotiation: 2, finance: 0 }, skillGrowth: 1, stressMult: 1, creditDelayWeeks: 0,
    bizDiscount: { marketplace: 0.1, streetfood: 0.1, coffee: 0.1, pvz: 0.1, barber: 0.1, vending: 0.1 },
  },
  office: {
    id: 'office', label: 'Офисный сотрудник', job: 'Менеджер', age: 30, startLevel: 2,
    strength: 'Стабильный доход, кредиты доступны сразу',
    limit: 'Мало свободного времени',
    skills: { finance: 2, management: 2, negotiation: 1 }, skillGrowth: 1, stressMult: 1, creditDelayWeeks: 0, bizDiscount: {},
  },
  programmer: {
    id: 'programmer', label: 'Программист', job: 'Разработчик', age: 27, startLevel: 3,
    strength: 'Высокий доход, IT-бизнес и фриланс дешевле',
    limit: 'Выгорание наступает быстрее, дорогая жизнь: аренда на год вперёд',
    skills: { it: 6, finance: 1 }, skillGrowth: 1, stressMult: 1.4, creditDelayWeeks: 0, bizDiscount: { saas: 0.25 },
  },
};

export interface DifficultyDef {
  crisisMult: number;
  eventMult: number;
  hintFreq: number;
  allowRestart: boolean;
}
export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  easy: { crisisMult: 0.6, eventMult: 0.7, hintFreq: 1, allowRestart: true },
  realistic: { crisisMult: 1, eventMult: 1, hintFreq: 0.5, allowRestart: true },
  hardcore: { crisisMult: 1.25, eventMult: 1.15, hintFreq: 0.2, allowRestart: false },
};

/** Перевод «рублей миллионника» в минорные единицы профиля. */
export function loc(profile: Profile, rub: number): Money {
  return Math.round((rub / profile.ppp) * 100);
}
export function unit(profile: Profile, x: number): Money {
  return Math.round(x * 100);
}

/** Уровни: пороги в рублях, для USD делятся на ppp */
export const LEVELS = [
  { id: 'novice', label: 'Новичок', min: 0 },
  { id: 'entrepreneur', label: 'Предприниматель', min: 500_000 },
  { id: 'investor', label: 'Инвестор', min: 5_000_000 },
  { id: 'magnate', label: 'Магнат', min: 50_000_000 },
  { id: 'legend', label: 'Легенда', min: 500_000_000 },
] as const;
