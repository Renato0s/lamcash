import type { DemandSector, Sector } from '../engine/types';

/** Шаблон кризиса. Названия вымышленные, прототип упоминается в справке «Как это было в жизни». */
export interface CrisisDef {
  id: string;
  name: string;
  proto: string;
  story: string;
  winners: string;
  lengthWeeks: [number, number]; // удар → дно
  recoveryWeeks: [number, number];
  market: number; // целевое падение рыночного сентимента (лог)
  sectors: Partial<Record<Sector, number>>;
  demand: Partial<Record<DemandSector, number>>;
  inflation: number;
  fx: number; // множитель курса (девальвация >1)
  rateHike: number;
  housing: number;
  oil: number;
  banksFail: number;
  creditTight: number;
  importCost: number;
  govDefault: boolean;
  bubbleSector?: Sector;
  hardcoreOnly?: boolean;
}

export const CRISES: CrisisDef[] = [
  {
    id: 'default98', name: 'Дефолт и девальвация', proto: 'Россия, 1998',
    story: 'Государство не смогло платить по части краткосрочных облигаций, рубль за несколько недель подешевел втрое, многие банки лопнули, вклады в них пропали.',
    winners: 'Держатели валюты и экспортёры', lengthWeeks: [16, 30], recoveryWeeks: [52, 90], market: -0.75,
    sectors: { banks: -0.5, retail: -0.3, development: -0.4, oilgas: 0.2, metals: 0.15 },
    demand: { luxury: 0.45, cafe: 0.65, services: 0.75, essentials: 0.95, discount: 1.15, auto: 0.6, online: 0.8, b2b: 0.75 },
    inflation: 0.45, fx: 3, rateHike: 0.25, housing: 0.8, oil: 0.7, banksFail: 2, creditTight: 0.9, importCost: 2.2, govDefault: true,
  },
  {
    id: 'mortgage08', name: 'Ипотечный пузырь', proto: 'США, 2008',
    story: 'Банки годами выдавали ипотеку почти всем. Когда заёмщики перестали платить, недвижимость подешевела на треть, акции упали вдвое, банки закрыли кредитные линии бизнесу.',
    winners: 'У кого наличные и нет долгов', lengthWeeks: [26, 40], recoveryWeeks: [70, 120], market: -0.65,
    sectors: { banks: -0.45, development: -0.5, metals: -0.3 },
    demand: { luxury: 0.55, cafe: 0.8, services: 0.85, essentials: 0.97, discount: 1.1, auto: 0.7, online: 0.9, b2b: 0.75 },
    inflation: 0.02, fx: 1.35, rateHike: 0.02, housing: 0.7, oil: 0.5, banksFail: 1, creditTight: 0.85, importCost: 1.2, govDefault: false,
  },
  {
    id: 'commodity14', name: 'Сырьевой шок', proto: 'Россия, 2014',
    story: 'Нефть подешевела вдвое, курс ослаб в два раза, ЦБ за одну ночь резко поднял ставку. Кто успел зафиксировать высокий процент по вкладу, получал его ещё годы.',
    winners: 'Вкладчики, успевшие зафиксировать ставку; держатели валюты', lengthWeeks: [12, 24], recoveryWeeks: [52, 80], market: -0.45,
    sectors: { oilgas: -0.2, banks: -0.3, retail: -0.2, development: -0.3, metals: 0.05 },
    demand: { luxury: 0.6, cafe: 0.85, services: 0.9, essentials: 0.98, discount: 1.08, auto: 0.65, online: 0.9, b2b: 0.85 },
    inflation: 0.1, fx: 2, rateHike: 0.07, housing: 0.92, oil: 0.5, banksFail: 0, creditTight: 0.6, importCost: 1.7, govDefault: false,
  },
  {
    id: 'lockdown', name: 'Локдаун', proto: 'Пандемия, 2020',
    story: 'Офлайн-сервисы на два-три месяца потеряли большую часть выручки, а доставка и онлайн-школы выросли. Биржа упала быстро и так же быстро восстановилась.',
    winners: 'Доставка, онлайн-сервисы, маркетплейсы', lengthWeeks: [8, 14], recoveryWeeks: [26, 52], market: -0.38,
    sectors: { oilgas: -0.3, retail: 0.05, it: 0.15, consumer: 0.05, banks: -0.15 },
    demand: { cafe: 0.25, services: 0.35, luxury: 0.5, essentials: 1.05, discount: 1.1, online: 1.45, auto: 0.6, b2b: 0.8 },
    inflation: 0.02, fx: 1.15, rateHike: -0.02, housing: 1, oil: 0.55, banksFail: 0, creditTight: 0.3, importCost: 1.15, govDefault: false,
  },
  {
    id: 'dotcom', name: 'Пузырь технологий', proto: 'Доткомы, 2000',
    story: 'Несколько лет IT-акции росли в разы на ожиданиях. Потом пузырь лопнул: падение на 75% от пика, многие компании исчезли.',
    winners: 'Кто вовремя зафиксировал прибыль', lengthWeeks: [30, 50], recoveryWeeks: [60, 100], market: -0.3,
    sectors: { it: -1.1, telecom: -0.4 }, demand: { b2b: 0.75, online: 0.85, luxury: 0.8 },
    inflation: 0, fx: 1.05, rateHike: -0.01, housing: 1, oil: 0.9, banksFail: 0, creditTight: 0.3, importCost: 1, govDefault: false,
    bubbleSector: 'it',
  },
  {
    id: 'bankPanic', name: 'Банковская паника', proto: 'Несколько случаев',
    story: 'Один-два банка теряют лицензию. Вклады в пределах страховки возвращаются, всё что выше — частично или никогда.',
    winners: 'Те, у кого вклады в пределах страховки', lengthWeeks: [6, 12], recoveryWeeks: [20, 40], market: -0.15,
    sectors: { banks: -0.35 }, demand: { luxury: 0.85, b2b: 0.9 },
    inflation: 0.01, fx: 1.1, rateHike: 0.01, housing: 0.97, oil: 1, banksFail: 2, creditTight: 0.5, importCost: 1, govDefault: false,
  },
  {
    id: 'supply', name: 'Разрыв поставок', proto: 'Логистические шоки 2021–2022',
    story: 'Импорт дорожает и пропадает на месяцы. Выигрывают местные производители и те, у кого был запас.',
    winners: 'Местные производители, у кого запас', lengthWeeks: [16, 30], recoveryWeeks: [40, 60], market: -0.2,
    sectors: { retail: -0.2, consumer: 0.1, metals: 0.1 }, demand: { luxury: 0.7, auto: 0.7 },
    inflation: 0.06, fx: 1.2, rateHike: 0.03, housing: 1, oil: 1.3, banksFail: 0, creditTight: 0.3, importCost: 1.6, govDefault: false,
  },
  {
    id: 'hyper', name: 'Гиперинфляция', proto: 'Аргентина, Зимбабве',
    story: 'Цены растут на 100% в год и быстрее. Деньги на карте превращаются в бумагу, спасают только реальные активы и валюта.',
    winners: 'Реальные активы и валюта', lengthWeeks: [40, 70], recoveryWeeks: [60, 100], market: -0.4,
    sectors: { banks: -0.5, retail: -0.3 }, demand: { luxury: 0.4, cafe: 0.6, services: 0.6, essentials: 0.9 },
    inflation: 1.2, fx: 4, rateHike: 0.35, housing: 1.6, oil: 1, banksFail: 2, creditTight: 0.9, importCost: 3, govDefault: false,
    hardcoreOnly: true,
  },
];

export const CRISIS = Object.fromEntries(CRISES.map((c) => [c.id, c])) as Record<string, CrisisDef>;
