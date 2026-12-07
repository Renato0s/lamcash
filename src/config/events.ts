import type { Business, Effect, GameState, Money } from '../engine/types';
import { PROFILES, loc } from './profiles';
import type { Rng } from '../engine/rng';

export type Params = Record<string, string | number>;
const L = (s: GameState, rub: number): Money => loc(PROFILES[s.profile], rub);
const salary = (s: GameState): Money => s.player.job?.monthly ?? L(s, 50_000);
const bizOf = (s: GameState, p: Params): Business | undefined => s.businesses.find((b) => b.id === p.biz);
const capexOf = (s: GameState, p: Params, share: number): Money => {
  const b = bizOf(s, p);
  return b ? Math.round(b.equipment * share) : L(s, 30_000);
};
const monthlyRev = (s: GameState, p: Params): Money => {
  const b = bizOf(s, p);
  if (!b) return 0;
  const last = b.months[b.months.length - 1];
  return last ? last.revenue : b.cur.revenue * 4;
};
const cash = (s: GameState) => s.accounts.find((a) => a.kind === 'card')!.bal;

export interface Choice {
  label: string;
  hint?: string;
  fx: (s: GameState, p: Params) => Effect[];
  delayed?: (s: GameState, p: Params) => { in: number; p?: number; fx: Effect[] }[];
}

export interface EventDef {
  id: string;
  scope: 'personal' | 'business' | 'sector' | 'property' | 'fraud';
  severity: 'minor' | 'major';
  p: number;
  cooldown: number;
  title: string;
  text: string;
  bizFilter?: (b: Business) => boolean;
  cond?: (s: GameState) => boolean;
  params?: (r: Rng, s: GameState, p: Params) => Params;
  choices: Choice[];
  cautious: number;
  realCase?: string;
  signs?: string; // признаки мошенничества для разбора после потери
}

const food = (b: Business) => ['streetfood', 'coffee', 'darkkitchen', 'production'].includes(b.templateId);
const withStaff = (b: Business) => b.staff.length > 0;
const offline = (b: Business) => !['marketplace', 'saas'].includes(b.templateId);

export const EVENTS: EventDef[] = [
  // ───────── бизнес ─────────
  {
    id: 'equipBreak', scope: 'business', severity: 'major', p: 0.02, cooldown: 52, bizFilter: (b) => b.equipment > 0,
    title: 'Поломка оборудования', text: 'В «{bizName}» сломалось оборудование. Без ремонта продажи упадут.',
    params: (r, s, p) => ({ cost: capexOf(s, p, r.range(0.05, 0.12)) }),
    choices: [
      { label: 'Срочный ремонт у сервиса', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost), target: 'business' }, { k: 'mod', field: 'traffic', mult: 0.85, weeks: 1 }] },
      { label: 'Дешёвый мастер (треть цены)', hint: 'Может сломаться снова', fx: (s, p) => [{ k: 'money', amt: -Math.round(Number(p.cost) / 3), target: 'business' }],
        delayed: (s, p) => [{ in: 4, p: 0.45, fx: [{ k: 'money', amt: -Number(p.cost), target: 'business' }, { k: 'mod', field: 'traffic', mult: 0.5, weeks: 2 }] }] },
      { label: 'Подождать с ремонтом', fx: () => [{ k: 'mod', field: 'traffic', mult: 0.55, weeks: 4 }, { k: 'reputation', d: -4 }] },
    ], cautious: 0,
  },
  {
    id: 'sanitary', scope: 'business', severity: 'major', p: 0.015, cooldown: 78, bizFilter: food,
    title: 'Проверка санэпидемстанции', text: 'В «{bizName}» пришла проверка и нашла нарушения.',
    params: (r, s) => ({ fix: L(s, r.range(40_000, 90_000)), bribe: L(s, 25_000), fine: L(s, r.range(150_000, 300_000)) }),
    choices: [
      { label: 'Устранить нарушения', fx: (s, p) => [{ k: 'money', amt: -Number(p.fix), target: 'business' }, { k: 'quality', d: 0.2 }] },
      { label: '«Договориться» с проверяющим', hint: 'Незаконно', fx: (s, p) => [{ k: 'money', amt: -Number(p.bribe), target: 'business' }],
        delayed: (s, p) => [{ in: 10, p: 0.4, fx: [{ k: 'money', amt: -Number(p.fine) * 2, target: 'business' }, { k: 'reputation', d: -20 }, { k: 'mod', field: 'traffic', mult: 0, weeks: 3 }, { k: 'stress', d: 15 }] }] },
      { label: 'Ничего не делать', fx: (s, p) => [{ k: 'money', amt: -Number(p.fine), target: 'business' }, { k: 'mod', field: 'traffic', mult: 0, weeks: 2 }] },
    ], cautious: 0, realCase: 'Взятка экономит деньги сегодня и создаёт риск, который растёт с каждым годом: проверяющих меняют, дела поднимают.',
  },
  {
    id: 'rentUp', scope: 'business', severity: 'major', p: 0.012, cooldown: 104, bizFilter: (b) => b.rent > 0 && !b.propertyId,
    title: 'Арендодатель поднимает аренду', text: 'Владелец помещения «{bizName}» хочет поднять аренду на 30% или продать помещение.',
    params: (r, s, p) => ({ move: L(s, r.range(150_000, 350_000)) }),
    choices: [
      { label: 'Согласиться на +30%', fx: () => [{ k: 'rentMult', mult: 1.3 }] },
      { label: 'Торговаться (+12%)', hint: 'Нервы, но дешевле', fx: () => [{ k: 'rentMult', mult: 1.12 }, { k: 'stress', d: 6 }, { k: 'skill', skill: 'negotiation', d: 0.3 }] },
      { label: 'Переехать', hint: 'Клиенты потеряются на время', fx: (s, p) => [{ k: 'money', amt: -Number(p.move), target: 'business' }, { k: 'mod', field: 'traffic', mult: 0.65, weeks: 10 }] },
    ], cautious: 1,
  },
  {
    id: 'theft', scope: 'business', severity: 'major', p: 0.012, cooldown: 78, bizFilter: withStaff,
    title: 'Сотрудник украл кассу', text: 'Из кассы «{bizName}» пропало {amt}. Всё указывает на одного сотрудника.',
    params: (r, s) => ({ amt: L(s, r.range(20_000, 80_000)) }),
    choices: [
      { label: 'Уволить', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt), target: 'business' }, { k: 'loseEmployee' }] },
      { label: 'Заявление в полицию', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt), target: 'business' }, { k: 'loseEmployee' }, { k: 'stress', d: 6 }],
        delayed: (s, p) => [{ in: 12, p: 0.35, fx: [{ k: 'money', amt: Number(p.amt), target: 'business' }] }] },
      { label: 'Простить и поговорить', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt), target: 'business' }], delayed: (s, p) => [{ in: 8, p: 0.5, fx: [{ k: 'money', amt: -Number(p.amt) * 2, target: 'business' }] }] },
    ], cautious: 0,
  },
  {
    id: 'viralGood', scope: 'business', severity: 'minor', p: 0.012, cooldown: 78,
    title: 'Вирусный отзыв', text: 'Пост про «{bizName}» разошёлся по соцсетям. Люди идут посмотреть.',
    params: (r, s) => ({ ad: L(s, 40_000) }),
    choices: [
      { label: 'Подогреть рекламой', fx: (s, p) => [{ k: 'money', amt: -Number(p.ad), target: 'business' }, { k: 'mod', field: 'traffic', mult: 1.5, weeks: 8 }, { k: 'reputation', d: 8 }] },
      { label: 'Просто радоваться', fx: () => [{ k: 'mod', field: 'traffic', mult: 1.25, weeks: 6 }, { k: 'reputation', d: 6 }] },
    ], cautious: 1,
  },
  {
    id: 'viralBad', scope: 'business', severity: 'major', p: 0.012, cooldown: 78,
    title: 'Плохой отзыв разлетелся', text: 'Недовольный клиент написал про «{bizName}» пост, его репостят.',
    params: (r, s) => ({ comp: L(s, 15_000) }),
    choices: [
      { label: 'Публично извиниться и компенсировать', fx: (s, p) => [{ k: 'money', amt: -Number(p.comp), target: 'business' }, { k: 'reputation', d: -3 }] },
      { label: 'Игнорировать', fx: () => [{ k: 'reputation', d: -12 }, { k: 'mod', field: 'conversion', mult: 0.85, weeks: 6 }] },
      { label: 'Спорить в комментариях', fx: () => [{ k: 'reputation', d: -20 }, { k: 'stress', d: 5 }] },
    ], cautious: 0,
  },
  {
    id: 'supplierUp', scope: 'business', severity: 'minor', p: 0.02, cooldown: 52, bizFilter: (b) => b.templateId !== 'pvz',
    title: 'Поставщик поднял цены', text: 'Основной поставщик «{bizName}» поднимает цены на 15%.',
    params: (r, s) => ({ switch: L(s, 30_000) }),
    choices: [
      { label: 'Принять', hint: 'Подумайте о цене для клиентов', fx: () => [{ k: 'mod', field: 'cogs', mult: 1.15, weeks: 52 }] },
      { label: 'Найти нового поставщика', hint: 'Качество может просесть', fx: (s, p) => [{ k: 'money', amt: -Number(p.switch), target: 'business' }, { k: 'mod', field: 'cogs', mult: 1.03, weeks: 52 }],
        delayed: () => [{ in: 6, p: 0.3, fx: [{ k: 'reputation', d: -8 }, { k: 'quality', d: -0.5 }] }] },
    ], cautious: 0,
  },
  {
    id: 'competitorOpen', scope: 'business', severity: 'major', p: 0.012, cooldown: 52, bizFilter: offline,
    title: 'Конкурент открылся через дорогу', text: 'Рядом с «{bizName}» открылся похожий бизнес с акциями на открытие.',
    params: (r, s, p) => ({ invest: L(s, 80_000) }),
    choices: [
      { label: 'Ценовая война: скидки 2 месяца', fx: (s, p) => [{ k: 'competitor', d: 1 }, { k: 'mod', field: 'cogs', mult: 1.12, weeks: 8 }, { k: 'mod', field: 'conversion', mult: 1.15, weeks: 8 }] },
      { label: 'Вложиться в качество', fx: (s, p) => [{ k: 'competitor', d: 1 }, { k: 'money', amt: -Number(p.invest), target: 'business' }, { k: 'reputation', d: 10 }, { k: 'quality', d: 0.3 }] },
      { label: 'Ничего не делать', fx: () => [{ k: 'competitor', d: 1 }] },
    ], cautious: 2,
  },
  {
    id: 'blogger', scope: 'business', severity: 'minor', p: 0.015, cooldown: 39,
    title: 'Блогер предлагает рекламу', text: 'Локальный блогер готов прорекламировать «{bizName}» за {cost}. Охваты не гарантирует.',
    params: (r, s) => ({ cost: L(s, r.range(20_000, 70_000)) }),
    choices: [
      { label: 'Заплатить', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost), target: 'business' }], delayed: () => [{ in: 1, p: 0.55, fx: [{ k: 'mod', field: 'traffic', mult: 1.35, weeks: 6 }, { k: 'reputation', d: 4 }] }] },
      { label: 'Отказаться', fx: () => [] },
    ], cautious: 1,
  },
  {
    id: 'bigOrder', scope: 'business', severity: 'major', p: 0.012, cooldown: 52, bizFilter: (b) => ['production', 'streetfood', 'coffee', 'darkkitchen', 'saas', 'tutoring'].includes(b.templateId),
    title: 'Крупный корпоративный заказ', text: 'Компания хочет заказ на {rev}. Затраты {cost} нужны сейчас, оплата через 90 дней.',
    params: (r, s, p) => { const m = monthlyRev(s, p) || L(s, 300_000); return { rev: Math.round(m * r.range(0.8, 1.5)), cost: Math.round(m * r.range(0.5, 0.75)) }; },
    choices: [
      { label: 'Взять заказ', hint: 'Проверьте, хватит ли денег на 3 месяца', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost), target: 'business' }],
        delayed: (s, p) => [{ in: 13, p: 0.88, fx: [{ k: 'money', amt: Number(p.rev), target: 'business' }] }, { in: 13, p: 0.12, fx: [{ k: 'money', amt: Math.round(Number(p.rev) * 0.3), target: 'business' }, { k: 'stress', d: 10 }] }] },
      { label: 'Отказаться', fx: () => [] },
    ], cautious: 1, realCase: 'Прибыльный на бумаге заказ убивает бизнес, если до оплаты нечем платить зарплату и аренду. Это и есть кассовый разрыв.',
  },
  {
    id: 'keyLeaves', scope: 'business', severity: 'major', p: 0.012, cooldown: 52, bizFilter: (b) => b.staff.some((e) => e.skill >= 6),
    title: 'Лучший сотрудник хочет уйти', text: 'Ваш сильный сотрудник в «{bizName}» получил предложение и может открыть своё дело рядом.',
    params: (r, s) => ({ bonus: L(s, r.range(60_000, 150_000)) }),
    choices: [
      { label: 'Бонус за удержание', fx: (s, p) => [{ k: 'money', amt: -Number(p.bonus), target: 'business' }] },
      { label: 'Отпустить', fx: () => [{ k: 'loseEmployee', best: true }], delayed: () => [{ in: 8, p: 0.45, fx: [{ k: 'competitor', d: 1 }, { k: 'mod', field: 'churn', mult: 1.4, weeks: 12 }] }] },
    ], cautious: 0,
  },
  {
    id: 'taxAudit', scope: 'business', severity: 'major', p: 0.006, cooldown: 156, cond: (s) => s.businesses.some((b) => b.stage !== 'closed' && s.week - b.opened > 104),
    title: 'Налоговая проверка', text: 'Налоговая доначисляет налог по «{bizName}» за 3 года: {amt}.',
    params: (r, s, p) => ({ amt: Math.max(L(s, 50_000), Math.round(monthlyRev(s, p) * r.range(0.2, 0.6))) }),
    choices: [
      { label: 'Заплатить', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt), target: 'business' }] },
      { label: 'Оспорить с юристом', hint: 'Юрист стоит четверть суммы', fx: (s, p) => [{ k: 'money', amt: -Math.round(Number(p.amt) / 4), target: 'business' }, { k: 'stress', d: 8 }],
        delayed: (s, p) => [{ in: 16, p: 0.5, fx: [{ k: 'money', amt: -Math.round(Number(p.amt) * 1.2), target: 'business' }] }] },
    ], cautious: 0,
  },
  {
    id: 'platformFee', scope: 'sector', severity: 'minor', p: 0.01, cooldown: 104, bizFilter: (b) => ['marketplace', 'pvz', 'darkkitchen'].includes(b.templateId),
    title: 'Площадка меняет условия', text: 'Платформа, через которую работает «{bizName}», в одностороннем порядке ухудшила условия.',
    choices: [
      { label: 'Принять новые условия', fx: () => [{ k: 'mod', field: 'cogs', mult: 1.1, weeks: 104 }] },
      { label: 'Уйти на другую площадку', fx: () => [{ k: 'mod', field: 'traffic', mult: 0.6, weeks: 12 }] },
    ], cautious: 0,
  },
  {
    id: 'labeling', scope: 'sector', severity: 'minor', p: 0.008, cooldown: 156, bizFilter: (b) => ['marketplace', 'production'].includes(b.templateId),
    title: 'Новый закон о маркировке', text: 'Товары «{bizName}» теперь нужно маркировать. Оборудование и подключение стоят {cost}.',
    params: (r, s) => ({ cost: L(s, 45_000), fine: L(s, 250_000) }),
    choices: [
      { label: 'Подключиться', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost), target: 'business' }] },
      { label: 'Пока не делать', hint: 'Штрафы', fx: () => [], delayed: (s, p) => [{ in: 10, p: 0.6, fx: [{ k: 'money', amt: -Number(p.fine), target: 'business' }] }] },
    ], cautious: 0,
  },
  {
    id: 'trend', scope: 'sector', severity: 'minor', p: 0.006, cooldown: 260, bizFilter: (b) => ['coffee', 'streetfood', 'barber'].includes(b.templateId),
    title: 'Модный тренд', text: 'В городе бум на заведения как «{bizName}». Спрос растёт, но через пару лет рынок перенасытится.',
    choices: [{ label: 'Понятно', fx: () => [{ k: 'mod', field: 'traffic', mult: 1.3, weeks: 52 }], delayed: () => [{ in: 100, fx: [{ k: 'competitor', d: 2 }] }] }], cautious: 0,
  },
  {
    id: 'weather', scope: 'sector', severity: 'minor', p: 0.015, cooldown: 52, bizFilter: (b) => ['carwash', 'streetfood', 'vending'].includes(b.templateId),
    title: 'Аномальная погода', text: 'Ливни и холод: в «{bizName}» мало клиентов.',
    choices: [{ label: 'Переждать', fx: () => [{ k: 'mod', field: 'traffic', mult: 0.6, weeks: 3 }] }], cautious: 0,
  },
  {
    id: 'fireCheck', scope: 'business', severity: 'minor', p: 0.01, cooldown: 104, bizFilter: (b) => b.rent > 0,
    title: 'Пожарная проверка', text: 'Инспектор нашёл нарушения в «{bizName}».',
    params: (r, s) => ({ fix: L(s, 35_000), fine: L(s, 90_000) }),
    choices: [
      { label: 'Исправить', fx: (s, p) => [{ k: 'money', amt: -Number(p.fix), target: 'business' }] },
      { label: 'Заплатить штраф', fx: (s, p) => [{ k: 'money', amt: -Number(p.fine), target: 'business' }] },
    ], cautious: 0,
  },
  {
    id: 'upgrade', scope: 'business', severity: 'minor', p: 0.01, cooldown: 104, bizFilter: (b) => b.equipment > 0,
    title: 'Предложение обновить оборудование', text: 'Поставщик предлагает новое оборудование для «{bizName}» за {cost}: быстрее и качественнее.',
    params: (r, s, p) => ({ cost: capexOf(s, p, 0.25) }),
    choices: [
      { label: 'Купить', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost), target: 'business' }, { k: 'mod', field: 'conversion', mult: 1.1, weeks: 104 }, { k: 'quality', d: 0.3 }] },
      { label: 'Не сейчас', fx: () => [] },
    ], cautious: 1,
  },
  {
    id: 'rivalBuy', scope: 'business', severity: 'major', p: 0.005, cooldown: 104, cond: (s) => s.businesses.some((b) => b.stage === 'operating'),
    title: 'Соперник хочет купить ваш бизнес', text: '{rival} предлагает купить «{bizName}» дороже рыночной оценки на 20%.',
    params: (r, s) => ({ rival: s.rival.name }),
    choices: [
      { label: 'Продать', fx: () => [{ k: 'sellBiz', mult: 1.2 }] },
      { label: 'Отказаться', fx: () => [] },
    ], cautious: 1,
  },
  {
    id: 'rivalNear', scope: 'business', severity: 'minor', p: 0.004, cooldown: 156, bizFilter: offline,
    title: 'Соперник открылся рядом', text: '{rival} открыл похожий бизнес рядом с «{bizName}».',
    params: (r, s) => ({ rival: s.rival.name }),
    choices: [{ label: 'Учту', fx: () => [{ k: 'competitor', d: 1 }] }], cautious: 0,
  },
  // ───────── личные ─────────
  {
    id: 'relativeLoan', scope: 'personal', severity: 'major', p: 0.008, cooldown: 104, cond: (s) => cash(s) > L(s, 100_000),
    title: 'Родственник просит в долг', text: 'Близкий родственник просит {amt} «на полгода».',
    params: (r, s) => ({ amt: L(s, r.range(50_000, 200_000)) }),
    choices: [
      { label: 'Дать всю сумму', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt) }], delayed: (s, p) => [{ in: 26, p: 0.5, fx: [{ k: 'money', amt: Number(p.amt) }] }] },
      { label: 'Дать половину без возврата', fx: (s, p) => [{ k: 'money', amt: -Math.round(Number(p.amt) / 2) }, { k: 'stress', d: -3 }] },
      { label: 'Отказать', fx: () => [{ k: 'stress', d: 6 }] },
    ], cautious: 1, realCase: 'Давать в долг близким стоит только ту сумму, которую не жалко подарить.',
  },
  {
    id: 'friendPartner', scope: 'personal', severity: 'major', p: 0.006, cooldown: 156, cond: (s) => cash(s) > L(s, 300_000),
    title: 'Друг зовёт в партнёры', text: 'Друг открывает дело и просит вложить {amt} за долю.',
    params: (r, s) => ({ amt: L(s, r.range(200_000, 600_000)) }),
    choices: [
      { label: 'Вложить', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt) }], delayed: (s, p) => [{ in: 78, p: 0.3, fx: [{ k: 'money', amt: Number(p.amt) * 3 }] }, { in: 78, p: 0.25, fx: [{ k: 'money', amt: Number(p.amt) }] }] },
      { label: 'Отказаться', fx: () => [] },
    ], cautious: 1,
  },
  {
    id: 'illness', scope: 'personal', severity: 'major', p: 0.007, cooldown: 78,
    title: 'Болезнь', text: 'Вы заболели. Платная клиника вылечит быстрее за {cost}.',
    params: (r, s) => ({ cost: L(s, r.range(30_000, 120_000)) }),
    choices: [
      { label: 'Платная клиника', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost) }, { k: 'stress', d: -5 }] },
      { label: 'Бесплатная поликлиника', fx: () => [{ k: 'stress', d: 15 }] },
    ], cautious: 0,
  },
  {
    id: 'inheritance', scope: 'personal', severity: 'minor', p: 0.002, cooldown: 520,
    title: 'Наследство', text: 'Дальний родственник оставил вам {amt}.',
    params: (r, s) => ({ amt: L(s, r.range(200_000, 1_500_000)) }),
    choices: [{ label: 'Принять', fx: (s, p) => [{ k: 'money', amt: Number(p.amt) }] }], cautious: 0,
  },
  {
    id: 'carBreak', scope: 'personal', severity: 'minor', p: 0.012, cooldown: 52, cond: (s) => s.player.livingLevel >= 3 || s.player.items.some((i) => i.kind === 'car'),
    title: 'Сломалась машина', text: 'Ремонт обойдётся в {cost}.',
    params: (r, s) => ({ cost: L(s, r.range(25_000, 90_000)) }),
    choices: [{ label: 'Починить', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost) }] }], cautious: 0,
  },
  {
    id: 'phone', scope: 'personal', severity: 'minor', p: 0.012, cooldown: 78,
    title: 'Разбился телефон', text: 'Новый стоит {cost}.',
    params: (r, s) => ({ cost: L(s, r.range(15_000, 60_000)) }),
    choices: [{ label: 'Купить новый', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost) }] }, { label: 'Купить б/у', fx: (s, p) => [{ k: 'money', amt: -Math.round(Number(p.cost) / 3) }, { k: 'stress', d: 2 }] }], cautious: 1,
  },
  {
    id: 'jobOffer', scope: 'personal', severity: 'major', p: 0.006, cooldown: 104, cond: (s) => !!s.player.job && s.macro.hidden.phase !== 'crisis',
    title: 'Предложение о работе', text: 'Вас зовут на позицию с зарплатой на 20% выше. Нагрузка больше.',
    choices: [
      { label: 'Перейти', fx: () => [{ k: 'salaryMult', mult: 1.2 }, { k: 'stress', d: 8 }] },
      { label: 'Остаться', fx: () => [] },
    ], cautious: 0,
  },
  {
    id: 'layoff', scope: 'personal', severity: 'major', p: 0.006, cooldown: 104, cond: (s) => !!s.player.job && (s.macro.hidden.phase === 'crisis' || s.macro.hidden.phase === 'slowdown'),
    title: 'Сокращение', text: 'Компания сокращает штат. Вам выплатят выходное пособие в 2 оклада.',
    choices: [{ label: 'Понятно', fx: (s) => [{ k: 'money', amt: salary(s) * 2 }, { k: 'loseJob' }, { k: 'stress', d: 20 }] }], cautious: 0,
  },
  {
    id: 'bonus', scope: 'personal', severity: 'minor', p: 0.012, cooldown: 52, cond: (s) => !!s.player.job && s.macro.hidden.phase !== 'crisis',
    title: 'Премия', text: 'По итогам работы вам выплатили премию в половину оклада.',
    choices: [{ label: 'Отлично', fx: (s) => [{ k: 'money', amt: Math.round(salary(s) * 0.5 * 0.87) }, { k: 'stress', d: -4 }] }], cautious: 0,
  },
  // ───────── покупки ─────────
  {
    id: 'collector', scope: 'personal', severity: 'major', p: 0.01, cooldown: 78, cond: (s) => s.player.items.some((i) => i.model === 'zarya'),
    title: 'Коллекционер хочет вашу «Зарю»', text: 'Собиратель советских машин предлагает {price} — заметно дороже рынка. Такие предложения бывают нечасто.',
    params: (r, s) => ({ price: Math.round((s.player.items.find((i) => i.model === 'zarya')?.value ?? 0) * r.range(1.4, 1.8)) }),
    choices: [
      { label: 'Продать', fx: (s, p) => [{ k: 'sellModel', model: 'zarya', amt: Number(p.price) }, { k: 'stress', d: -2 }] },
      { label: 'Оставить себе', fx: () => [] },
    ], cautious: 1,
  },
  {
    id: 'yachtStorm', scope: 'personal', severity: 'minor', p: 0.01, cooldown: 52, cond: (s) => s.player.items.some((i) => i.kind === 'yacht'),
    title: 'Шторм в марине', text: 'Яхту побило о причал. Ремонт корпуса обойдётся в {cost}.',
    params: (r, s) => ({ cost: Math.round((s.player.items.find((i) => i.kind === 'yacht')?.value ?? 0) * r.range(0.01, 0.03)) }),
    choices: [{ label: 'Отремонтировать', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost) }, { k: 'stress', d: 4 }] }], cautious: 0,
  },
  {
    id: 'carShoot', scope: 'personal', severity: 'major', p: 0.008, cooldown: 78, cond: (s) => s.player.items.some((i) => ['stahl', 'taurion', 'cavallo', 'ironhorse'].includes(i.model ?? '')),
    title: 'Машину просят для клипа', text: 'Музыкант хочет снять вашу машину в клипе и заплатит {amt}. Водить будет каскадёр.',
    params: (r, s) => ({ amt: L(s, r.range(150_000, 400_000)) }),
    choices: [
      { label: 'Согласиться', hint: 'Каскадёры бывают неаккуратны', fx: (s, p) => [{ k: 'money', amt: Number(p.amt) }],
        delayed: (s, p) => [{ in: 2, p: 0.25, fx: [{ k: 'money', amt: -Math.round(Number(p.amt) * 1.5) }, { k: 'stress', d: 6 }] }] },
      { label: 'Отказаться', fx: () => [] },
    ], cautious: 1,
  },
  {
    id: 'reception', scope: 'personal', severity: 'major', p: 0.01, cooldown: 52,
    cond: (s) => s.properties.some((p) => p.living && p.kind === 'home' && ['terrace', 'villa', 'penthouse', 'mansion', 'palace'].includes(p.homeId ?? '')),
    title: 'Устроить приём дома?', text: 'Знакомые намекают, что пора позвать гостей в новый дом. Ужин с кейтерингом обойдётся в {cost}. Полезные знакомства помогают в переговорах и карьере.',
    params: (r, s) => ({ cost: L(s, r.range(150_000, 350_000)) }),
    choices: [
      { label: 'Устроить приём', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost) }, { k: 'skill', skill: 'negotiation', d: 0.7 }, { k: 'skill', skill: 'management', d: 0.4 }, { k: 'stress', d: -6 }] },
      { label: 'Не сейчас', fx: () => [] },
    ], cautious: 1,
  },
  {
    id: 'burnoutWarn', scope: 'personal', severity: 'major', p: 0.2, cooldown: 26, cond: (s) => s.player.stress > 72,
    title: 'Вы на грани выгорания', text: 'Сон хуже, решения даются тяжелее. Отпуск стоит {cost}.',
    params: (r, s) => ({ cost: L(s, 60_000) }),
    choices: [
      { label: 'Взять отпуск', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost) }, { k: 'stress', d: -35 }] },
      { label: 'Дотерпеть', fx: () => [{ k: 'stress', d: 5 }] },
    ], cautious: 0,
  },
  {
    id: 'wedding', scope: 'personal', severity: 'minor', p: 0.01, cooldown: 52,
    title: 'Свадьба друга', text: 'Подарок и поездка обойдутся в {cost}.',
    params: (r, s) => ({ cost: L(s, r.range(15_000, 40_000)) }),
    choices: [{ label: 'Поехать', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost) }, { k: 'stress', d: -6 }] }, { label: 'Отправить подарок', fx: (s, p) => [{ k: 'money', amt: -Math.round(Number(p.cost) / 3) }] }], cautious: 1,
  },
  {
    id: 'course', scope: 'personal', severity: 'minor', p: 0.01, cooldown: 52,
    title: 'Скидка на курс', text: 'Курс по финансам со скидкой за {cost}.',
    params: (r, s) => ({ cost: L(s, 20_000) }),
    choices: [{ label: 'Купить', fx: (s, p) => [{ k: 'money', amt: -Number(p.cost) }, { k: 'skill', skill: 'finance', d: 1 }] }, { label: 'Пропустить', fx: () => [] }], cautious: 1,
  },
  {
    id: 'promotion', scope: 'personal', severity: 'minor', p: 0.006, cooldown: 104, cond: (s) => !!s.player.job && s.player.skills.management > 3,
    title: 'Повышение', text: 'Вас повышают: оклад +15%.',
    choices: [{ label: 'Принять', fx: () => [{ k: 'salaryMult', mult: 1.15 }, { k: 'stress', d: 3 }] }], cautious: 0,
  },
  // ───────── недвижимость ─────────
  {
    id: 'tenantNoPay', scope: 'property', severity: 'major', p: 0.012, cooldown: 52, cond: (s) => s.properties.some((p) => p.tenant),
    title: 'Арендатор не платит', text: 'Жилец не заплатил за 2 месяца и обещает «вот-вот».',
    params: (r, s) => ({ legal: L(s, 30_000) }),
    choices: [
      { label: 'Выселить', fx: (s, p) => [{ k: 'evict' }, { k: 'money', amt: -Number(p.legal) }] },
      { label: 'Подождать', fx: () => [], delayed: (s) => [{ in: 6, p: 0.5, fx: [{ k: 'evict' }, { k: 'stress', d: 6 }] }] },
    ], cautious: 0,
  },
  {
    id: 'tenantDamage', scope: 'property', severity: 'minor', p: 0.01, cooldown: 78, cond: (s) => s.properties.some((p) => p.tenant),
    title: 'Арендатор испортил ремонт', text: 'После выезда нужен косметический ремонт.',
    params: (r, s) => ({ amt: L(s, r.range(40_000, 150_000)) }),
    choices: [{ label: 'Сделать ремонт', fx: (s, p) => [{ k: 'propDamage', amt: Number(p.amt) }] }], cautious: 0,
  },
  {
    id: 'flood', scope: 'property', severity: 'minor', p: 0.006, cooldown: 156, cond: (s) => s.properties.length > 0,
    title: 'Затопили соседи', text: 'Ремонт после потопа: {amt}. Соседи обещают возместить через суд.',
    params: (r, s) => ({ amt: L(s, r.range(50_000, 200_000)) }),
    choices: [
      { label: 'Ремонт сейчас, судиться', fx: (s, p) => [{ k: 'propDamage', amt: Number(p.amt) }, { k: 'stress', d: 5 }], delayed: (s, p) => [{ in: 26, p: 0.6, fx: [{ k: 'money', amt: Number(p.amt) }] }] },
      { label: 'Договориться пополам', fx: (s, p) => [{ k: 'propDamage', amt: Math.round(Number(p.amt) / 2) }] },
    ], cautious: 1,
  },
  // ───────── мошенничество ─────────
  {
    id: 'pyramid', scope: 'fraud', severity: 'major', p: 0.006, cooldown: 260, cond: (s) => cash(s) > L(s, 100_000),
    title: '«Гарантия 30% в месяц»', text: 'Знакомый уже получил выплаты от фонда «Золотой рассвет»: 30% в месяц, гарантированно. Вход от {amt}.',
    params: (r, s) => ({ amt: Math.min(cash(s), L(s, r.range(100_000, 400_000))) }),
    choices: [
      { label: 'Вложить {amt}', fx: (s, p) => [{ k: 'pyramid', amt: Number(p.amt) }] },
      { label: 'Отказаться', fx: () => [] },
    ], cautious: 1,
    signs: 'Гарантированная высокая доходность, выплаты из денег новых участников, нет лицензии, просят приводить друзей.',
    realCase: 'Так работали МММ и сотни пирамид после неё: первые участники получают выплаты по-настоящему, потом всё рушится.',
  },
  {
    id: 'bankCall', scope: 'fraud', severity: 'major', p: 0.01, cooldown: 104,
    title: 'Звонок «службы безопасности банка»', text: '«По вашей карте подозрительная операция. Назовите код из SMS, чтобы её отменить».',
    choices: [
      { label: 'Назвать код', fx: () => [{ k: 'fraudLoss', pctCash: 0.8 }] },
      { label: 'Положить трубку и перезвонить в банк', fx: () => [{ k: 'skill', skill: 'finance', d: 0.2 }] },
    ], cautious: 1,
    signs: 'Банк никогда не просит код из SMS. Звонящий торопит и пугает. Номер может выглядеть как банковский.',
  },
  {
    id: 'fakeBroker', scope: 'fraud', severity: 'major', p: 0.006, cooldown: 156, cond: (s) => cash(s) > L(s, 150_000),
    title: 'Брокер с бонусом', text: 'Компания «Атлант Инвест» предлагает торговать с бонусом +50% к депозиту и личным аналитиком. Минимум {amt}.',
    params: (r, s) => ({ amt: Math.min(cash(s), L(s, 150_000)) }),
    choices: [
      { label: 'Открыть счёт', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt), reason: 'fraud' }] },
      { label: 'Проверить лицензию', fx: () => [{ k: 'skill', skill: 'finance', d: 0.2 }] },
    ], cautious: 1,
    signs: 'Нет лицензии ЦБ, бонусы к депозиту, «личный аналитик» звонит сам, вывести деньги нельзя.',
  },
  {
    id: 'investProject', scope: 'fraud', severity: 'major', p: 0.006, cooldown: 156, cond: (s) => cash(s) > L(s, 200_000),
    title: '«Инвестпроект» знакомого', text: 'Знакомый собирает деньги в проект с доходностью «не меньше 80% годовых». Нужно {amt}.',
    params: (r, s) => ({ amt: Math.min(cash(s), L(s, r.range(150_000, 500_000))) }),
    choices: [
      { label: 'Вложить', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt) }], delayed: (s, p) => [{ in: 52, p: 0.12, fx: [{ k: 'money', amt: Number(p.amt) * 2 }] }] },
      { label: 'Отказаться', fx: () => [] },
    ], cautious: 1,
    signs: 'Нет документов и отчётности, доходность выше рынка в разы, давят на дружбу.',
  },
  {
    id: 'prize', scope: 'fraud', severity: 'minor', p: 0.012, cooldown: 104,
    title: 'Вы выиграли приз!', text: 'SMS: «Вы выиграли смартфон. Оплатите доставку {amt} по ссылке».',
    params: (r, s) => ({ amt: L(s, 2_990) }),
    choices: [
      { label: 'Оплатить доставку', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt), reason: 'fraud' }, { k: 'fraudLoss', pctCash: 0.3 }] },
      { label: 'Удалить SMS', fx: () => [] },
    ], cautious: 1,
    signs: 'Вы ни в чём не участвовали; просят заплатить, чтобы получить «выигрыш»; ссылка ведёт на чужой сайт.',
  },
  {
    id: 'tokenScam', scope: 'fraud', severity: 'minor', p: 0.006, cooldown: 156, cond: (s) => cash(s) > L(s, 80_000),
    title: 'Новый токен «x100»', text: 'В чате пишут: новый токен вырастет в 100 раз за месяц. Купить можно до завтра.',
    params: (r, s) => ({ amt: Math.min(cash(s), L(s, 80_000)) }),
    choices: [
      { label: 'Купить на {amt}', fx: (s, p) => [{ k: 'money', amt: -Number(p.amt), reason: 'fraud' }], delayed: (s, p) => [{ in: 4, p: 0.08, fx: [{ k: 'money', amt: Number(p.amt) * 5 }] }] },
      { label: 'Пройти мимо', fx: () => [] },
    ], cautious: 1,
    signs: 'Срочность, обещание конкретного «иксa», анонимная команда, чат с ботами.',
  },
];

export const EVENT = Object.fromEntries(EVENTS.map((e) => [e.id, e])) as Record<string, EventDef>;
