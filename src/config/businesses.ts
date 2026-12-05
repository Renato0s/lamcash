import type { DemandSector, Channel } from '../engine/types';

/**
 * Шаблоны бизнеса. Суммы в рублях миллионника, в месяц, если не сказано иначе.
 * flow: выручка = трафик × конверсия(цена, качество) × цена.
 * base: клиенты копятся (маркетинг, сарафан) и уходят (отток), выручка = клиенты × цена в месяц.
 */
export interface BizTemplate {
  id: string;
  name: string;
  archetype: 'flow' | 'base';
  capex: number; // оборудование, ремонт, запуск
  reserve: number; // рекомендованный резерв на разгон
  rent: number;
  staff: { role: string; salary: number; n: number }[];
  payPct: number; // доля выручки, уходящая персоналу сверх окладов
  price: number; // средний чек (flow) или цена в месяц (base)
  fixedPrice: boolean;
  traffic: number; // flow: посетителей в неделю на плане
  conversion: number;
  elasticity: number;
  capacityPerStaff: number; // flow: продаж в неделю, base: клиентов
  maxCustomers: number; // base: потолок рынка точки
  churn: number; // base: отток в месяц
  cac: Partial<Record<Channel, number>>; // base: стоимость клиента; flow: эффект маркетинга
  organic: number; // base: новых клиентов в неделю на 100 репутации
  cogs: number; // доля от чека в ценах старта
  importShare: number;
  platformFee: number;
  acquiring: number;
  other: number; // прочие постоянные в месяц
  receivableWeeks: number;
  ownerHours: number;
  rampMonths: number;
  demand: DemandSector;
  season: number[]; // 12 месяцев
  franchiseFee: number;
  franchiseRoyalty: number;
  minLevel: number;
  risk: string;
  defaultTax: 'npd' | 'usn6' | 'usn15';
  pmf: [number, number];
}

const FLAT = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];

export const TEMPLATES: BizTemplate[] = [
  {
    id: 'marketplace', name: 'Перепродажа на маркетплейсе', archetype: 'flow', capex: 40_000, reserve: 80_000, rent: 0,
    staff: [], payPct: 0, price: 2500, fixedPrice: false, traffic: 700, conversion: 0.026, elasticity: 1.6, capacityPerStaff: 0,
    maxCustomers: 0, churn: 0, cac: { search: 1 }, organic: 0, cogs: 0.45, importShare: 0.7, platformFee: 0.2, acquiring: 0,
    other: 5000, receivableWeeks: 2, ownerHours: 15, rampMonths: 2, demand: 'online',
    season: [0.85, 0.85, 0.95, 0.95, 1, 0.95, 0.9, 0.95, 1, 1.05, 1.25, 1.35], franchiseFee: 0, franchiseRoyalty: 0, minLevel: 0,
    risk: 'Комиссии и штрафы площадки, зависший товар', defaultTax: 'npd', pmf: [0.7, 1.2],
  },
  {
    id: 'vending', name: 'Кофейные автоматы (3 шт.)', archetype: 'flow', capex: 600_000, reserve: 40_000, rent: 15_000,
    staff: [], payPct: 0, price: 120, fixedPrice: false, traffic: 1900, conversion: 0.13, elasticity: 1.3, capacityPerStaff: 0,
    maxCustomers: 0, churn: 0, cac: {}, organic: 0, cogs: 0.3, importShare: 0.4, platformFee: 0, acquiring: 0.02,
    other: 10_000, receivableWeeks: 0, ownerHours: 6, rampMonths: 1, demand: 'essentials',
    season: [1.1, 1.1, 1.05, 1, 0.95, 0.85, 0.8, 0.85, 1, 1.05, 1.1, 1.1], franchiseFee: 150_000, franchiseRoyalty: 0.04, minLevel: 0,
    risk: 'Место, поломки, вандализм', defaultTax: 'usn6', pmf: [0.8, 1.1],
  },
  {
    id: 'tutoring', name: 'Репетиторский центр', archetype: 'base', capex: 300_000, reserve: 250_000, rent: 50_000,
    staff: [{ role: 'Преподаватель', salary: 40_000, n: 3 }], payPct: 0, price: 6500, fixedPrice: false, traffic: 0, conversion: 0,
    elasticity: 1.2, capacityPerStaff: 22, maxCustomers: 110, churn: 0.08, cac: { social: 3000, search: 3500, local: 2500 }, organic: 1.1,
    cogs: 0.03, importShare: 0, platformFee: 0, acquiring: 0.02, other: 15_000, receivableWeeks: 0, ownerHours: 20, rampMonths: 4,
    demand: 'services', season: [1, 1, 1, 1, 0.8, 0.4, 0.35, 0.6, 1.2, 1.1, 1, 0.9], franchiseFee: 500_000, franchiseRoyalty: 0.05, minLevel: 0,
    risk: 'Дорогое привлечение, отток учеников, сезонность', defaultTax: 'usn6', pmf: [0.7, 1.2],
  },
  {
    id: 'streetfood', name: 'Стрит-фуд', archetype: 'flow', capex: 450_000, reserve: 150_000, rent: 40_000,
    staff: [{ role: 'Повар', salary: 40_000, n: 2 }], payPct: 0, price: 350, fixedPrice: false, traffic: 2500, conversion: 0.12,
    elasticity: 1.5, capacityPerStaff: 220, maxCustomers: 0, churn: 0, cac: { local: 1, social: 1 }, organic: 0, cogs: 0.35,
    importShare: 0.2, platformFee: 0, acquiring: 0.02, other: 15_000, receivableWeeks: 0, ownerHours: 20, rampMonths: 2,
    demand: 'cafe', season: [0.75, 0.75, 0.85, 1, 1.15, 1.25, 1.3, 1.25, 1.05, 0.95, 0.85, 0.85], franchiseFee: 300_000,
    franchiseRoyalty: 0.05, minLevel: 0, risk: 'Трафик локации, проверки', defaultTax: 'usn6', pmf: [0.75, 1.15],
  },
  {
    id: 'coffee', name: 'Кофейня-островок', archetype: 'flow', capex: 900_000, reserve: 300_000, rent: 45_000,
    staff: [{ role: 'Бариста', salary: 40_000, n: 2 }], payPct: 0, price: 250, fixedPrice: false, traffic: 3200, conversion: 0.135,
    elasticity: 1.4, capacityPerStaff: 260, maxCustomers: 0, churn: 0, cac: { local: 1, social: 1 }, organic: 0, cogs: 0.28,
    importShare: 0.6, platformFee: 0, acquiring: 0.02, other: 20_000, receivableWeeks: 0, ownerHours: 20, rampMonths: 3,
    demand: 'cafe', season: [1.05, 1.05, 1.05, 1, 0.95, 0.85, 0.85, 0.9, 1.05, 1.1, 1.1, 1.1], franchiseFee: 700_000,
    franchiseRoyalty: 0.06, minLevel: 0, risk: 'Аренда, конкуренты рядом', defaultTax: 'usn6', pmf: [0.75, 1.15],
  },
  {
    id: 'pvz', name: 'Пункт выдачи заказов', archetype: 'flow', capex: 600_000, reserve: 200_000, rent: 55_000,
    staff: [{ role: 'Оператор', salary: 38_000, n: 2 }], payPct: 0, price: 35, fixedPrice: true, traffic: 1800, conversion: 1,
    elasticity: 0, capacityPerStaff: 1000, maxCustomers: 0, churn: 0, cac: {}, organic: 0, cogs: 0, importShare: 0,
    platformFee: 0, acquiring: 0, other: 12_000, receivableWeeks: 2, ownerHours: 10, rampMonths: 5, demand: 'online',
    season: [0.9, 0.85, 0.95, 0.95, 0.95, 0.9, 0.9, 0.95, 1, 1.05, 1.3, 1.4], franchiseFee: 0, franchiseRoyalty: 0, minLevel: 0,
    risk: 'Площадка меняет тарифы в одностороннем порядке', defaultTax: 'usn6', pmf: [0.8, 1.1],
  },
  {
    id: 'barber', name: 'Барбершоп', archetype: 'base', capex: 1_300_000, reserve: 400_000, rent: 100_000,
    staff: [{ role: 'Мастер', salary: 15_000, n: 4 }], payPct: 0.35, price: 2000, fixedPrice: false, traffic: 0, conversion: 0,
    elasticity: 1.1, capacityPerStaff: 120, maxCustomers: 520, churn: 0.07, cac: { social: 900, search: 1100, local: 700 }, organic: 4.5,
    cogs: 0.05, importShare: 0.5, platformFee: 0, acquiring: 0.02, other: 50_000, receivableWeeks: 0, ownerHours: 15, rampMonths: 5,
    demand: 'services', season: FLAT, franchiseFee: 900_000, franchiseRoyalty: 0.06, minLevel: 1,
    risk: 'Мастера уходят вместе с клиентами', defaultTax: 'usn6', pmf: [0.75, 1.15],
  },
  {
    id: 'saas', name: 'IT-стартап (SaaS)', archetype: 'base', capex: 1_200_000, reserve: 1_500_000, rent: 0,
    staff: [{ role: 'Разработчик', salary: 150_000, n: 3 }], payPct: 0, price: 3000, fixedPrice: false, traffic: 0, conversion: 0,
    elasticity: 0.9, capacityPerStaff: 400, maxCustomers: 2500, churn: 0.035, cac: { search: 14_000, social: 16_000 }, organic: 2.2,
    cogs: 0.1, importShare: 0.5, platformFee: 0, acquiring: 0.03, other: 60_000, receivableWeeks: 0, ownerHours: 30, rampMonths: 10,
    demand: 'b2b', season: FLAT, franchiseFee: 0, franchiseRoyalty: 0, minLevel: 1,
    risk: 'Большинство не находит рынок: убыток 1–3 года', defaultTax: 'usn15', pmf: [0.25, 1.6],
  },
  {
    id: 'darkkitchen', name: 'Доставка еды (dark kitchen)', archetype: 'flow', capex: 1_600_000, reserve: 500_000, rent: 80_000,
    staff: [{ role: 'Повар', salary: 50_000, n: 3 }], payPct: 0, price: 900, fixedPrice: false, traffic: 4200, conversion: 0.088,
    elasticity: 1.5, capacityPerStaff: 140, maxCustomers: 0, churn: 0, cac: { aggregator: 1, social: 1 }, organic: 0, cogs: 0.33,
    importShare: 0.2, platformFee: 0.3, acquiring: 0, other: 40_000, receivableWeeks: 1, ownerHours: 20, rampMonths: 3,
    demand: 'online', season: [1.1, 1.05, 1, 0.95, 0.9, 0.85, 0.85, 0.9, 1, 1.05, 1.1, 1.2], franchiseFee: 800_000,
    franchiseRoyalty: 0.05, minLevel: 1, risk: 'Комиссии агрегаторов 25–35%', defaultTax: 'usn15', pmf: [0.7, 1.2],
  },
  {
    id: 'carwash', name: 'Автомойка самообслуживания', archetype: 'flow', capex: 5_000_000, reserve: 300_000, rent: 60_000,
    staff: [{ role: 'Оператор', salary: 45_000, n: 1 }], payPct: 0, price: 350, fixedPrice: false, traffic: 1300, conversion: 0.27,
    elasticity: 1.2, capacityPerStaff: 900, maxCustomers: 0, churn: 0, cac: { local: 1, search: 1 }, organic: 0, cogs: 0.2,
    importShare: 0.4, platformFee: 0, acquiring: 0.02, other: 60_000, receivableWeeks: 0, ownerHours: 8, rampMonths: 3,
    demand: 'auto', season: [0.7, 0.75, 1.15, 1.25, 1.1, 1, 0.95, 1, 1.1, 1.2, 1, 0.8], franchiseFee: 1_000_000,
    franchiseRoyalty: 0.05, minLevel: 2, risk: 'Сезонность и погода', defaultTax: 'usn6', pmf: [0.8, 1.1],
  },
  {
    id: 'production', name: 'Мини-производство (пекарня)', archetype: 'flow', capex: 3_000_000, reserve: 2_500_000, rent: 150_000,
    staff: [{ role: 'Пекарь', salary: 55_000, n: 6 }], payPct: 0, price: 50_000, fixedPrice: false, traffic: 40, conversion: 0.18,
    elasticity: 1.8, capacityPerStaff: 2, maxCustomers: 0, churn: 0, cac: { local: 1, search: 1 }, organic: 0, cogs: 0.4,
    importShare: 0.3, platformFee: 0, acquiring: 0, other: 60_000, receivableWeeks: 7, ownerHours: 20, rampMonths: 5,
    demand: 'b2b', season: FLAT, franchiseFee: 0, franchiseRoyalty: 0, minLevel: 2,
    risk: 'Оборотный капитал, отсрочки оплаты от клиентов', defaultTax: 'usn15', pmf: [0.8, 1.15],
  },
];

export const TEMPLATE = Object.fromEntries(TEMPLATES.map((t) => [t.id, t])) as Record<string, BizTemplate>;

export const CHANNEL_LABEL: Record<Channel, string> = {
  local: 'Наружная и локальная', social: 'Соцсети', search: 'Поиск и контекст', aggregator: 'Агрегаторы',
};

export const MGMT_CO_MONTHLY = 250_000;

export const FIRST_NAMES = ['Алексей', 'Мария', 'Дмитрий', 'Анна', 'Игорь', 'Екатерина', 'Руслан', 'Ольга', 'Сергей', 'Дина', 'Тимур', 'Наталья', 'Арсен', 'Виктория', 'Олег', 'Зарина', 'Павел', 'Алина', 'Максим', 'Юлия'];
export const LAST_INITIALS = ['К.', 'С.', 'М.', 'Б.', 'Р.', 'Д.', 'Л.', 'Н.', 'Т.', 'А.'];
export const BIZ_NAMES: Record<string, string[]> = {
  marketplace: ['Склад на балконе', 'ТоварПро', 'Быстрая полка'],
  vending: ['Кофе на ходу', 'Автокофе', 'Горячий стакан'],
  tutoring: ['Умники', 'Пятёрка', 'Точка знаний'],
  streetfood: ['Шаверма Хаус', 'Горячий лаваш', 'Пышка'],
  coffee: ['Зерно', 'Утро', 'Капля'],
  pvz: ['Пункт у дома', 'Выдача 24'],
  barber: ['Бородач', 'Острый угол', 'Фейд'],
  saas: ['TaskFlow', 'Счётник', 'CRMка'],
  darkkitchen: ['Вок на районе', 'Суп и точка', 'Бургерная №9'],
  carwash: ['Чистый бампер', 'Пена 24'],
  production: ['Тёплый хлеб', 'Пекарня Злака'],
};
