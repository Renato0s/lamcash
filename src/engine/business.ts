import type { Ctx } from './ctx';
import { flow, news, t, acc, newId, card, move } from './ctx';
import { rng, Rng } from './rng';
import type { BizMonth, Business, Employee, GameState, Listing, Money, Channel } from './types';
import { TEMPLATE, TEMPLATES, BizTemplate, FIRST_NAMES, LAST_INITIALS, BIZ_NAMES, MGMT_CO_MONTHLY } from '../config/businesses';
import { PROFILES, loc } from '../config/profiles';
import { isMonthStart, isYearStart, calMonth, monthOf } from './calendar';
import { clamp } from './money';
import { bizTaxRate } from './tax';
import { levelIndex } from './valuation';

/**
 * Бизнес. Главная причина гибели — кассовый разрыв: аренда и зарплата списываются
 * раз в месяц крупными суммами, клиенты B2B платят с отсрочкой, разгон идёт месяцами.
 */

const SMOOTH = (x: number) => x * x * (3 - 2 * x);
export const emptyMonth = (m: number): BizMonth => ({ m, revenue: 0, cogs: 0, rent: 0, payroll: 0, marketing: 0, fees: 0, other: 0, tax: 0, interest: 0, net: 0 });

export function L(s: GameState, rub: number): Money {
  return loc(PROFILES[s.profile], rub);
}
const cityOf = (s: GameState) => PROFILES[s.profile].city[s.player.city];

export function refPrice(s: GameState, T: BizTemplate): Money {
  return Math.round(L(s, T.price) * s.macro.cpi);
}
export function marketSalary(s: GameState, rub: number): Money {
  return Math.round(L(s, rub) * s.macro.cpi * cityOf(s).salary);
}

export function makeEmployee(s: GameState, r: Rng, role: string, baseRub: number, skill?: number): Employee {
  const sk = skill ?? r.int(2, 9);
  return {
    id: newId(s, 'e'), name: r.pick(FIRST_NAMES) + ' ' + r.pick(LAST_INITIALS), role, skill: sk,
    salary: Math.round(marketSalary(s, baseRub) * (0.8 + sk * 0.05)), loyalty: 60, hired: s.week,
  };
}

export function startCost(s: GameState, T: BizTemplate, franchise: boolean): { capex: Money; reserve: Money; fee: Money } {
  const disc = (s.player.background && (BACKGROUNDS_DISC[s.player.background]?.[T.id] ?? 0)) || 0;
  const k = cityOf(s).costs * s.macro.cpi * (1 - disc);
  return {
    capex: Math.round(L(s, T.capex) * k),
    reserve: Math.round(L(s, T.reserve) * k),
    fee: franchise ? Math.round(L(s, T.franchiseFee) * s.macro.cpi) : 0,
  };
}
import { BACKGROUNDS } from '../config/profiles';
const BACKGROUNDS_DISC = Object.fromEntries(Object.values(BACKGROUNDS).map((b) => [b.id, b.bizDiscount])) as Record<string, Record<string, number>>;

/** Плановая экономика точки на выходе на план (для каталога, прогноза и цены объявлений). */
export function planEconomics(s: GameState, T: BizTemplate, franchise = false) {
  const city = cityOf(s);
  const price = refPrice(s, T);
  const demand = city.demand;
  let unitsW: number;
  let revenueM: number;
  let base: { cust: number; churnW: number; ss: number; c0: number } | null = null;
  const staffN = T.staff.reduce((a, x) => a + x.n, 0);
  // честный план: те же ожидаемые множители, что в симуляции — средний product-market fit,
  // один конкурент рядом, качество 3 (конверсия и себестоимость +7,5%), установившаяся репутация
  const pmfMean = (T.pmf[0] + T.pmf[1]) / 2;
  const COMP = 1 / (1 + 0.12 * 2); // в среднем за жизнь точки рядом двое конкурентов
  const expected = pmfMean * COMP * (0.75 + 55 / 200);
  if (T.archetype === 'flow') {
    unitsW = T.traffic * demand * T.conversion * (franchise ? 1.1 : 1) * expected * 1.075;
    if (T.capacityPerStaff && staffN) unitsW = Math.min(unitsW, T.capacityPerStaff * staffN);
    revenueM = Math.round(unitsW * price * (52 / 12));
  } else {
    // установившаяся база: приток от рекламы и сарафана, делённый на недельный отток
    const chs = Object.keys(T.cac) as Channel[];
    const spend = chs.length ? defaultMarketing(s, T) / chs.length : 0;
    let inflow = 0;
    for (const ch of chs) {
      const cac = L(s, T.cac[ch]!) * s.macro.cpi * city.costs;
      inflow += spend / cac / (1 + spend / (cac * 10));
    }
    inflow = (inflow * pmfMean * (0.75 + 55 / 200) + T.organic * 0.55 * pmfMean) * demand * COMP;
    const churnW = ((T.churn * 12) / 52) * (1.6 - 0.12 * 3) / Math.sqrt(Math.max(pmfMean, 0.2));
    const cust = Math.min(T.maxCustomers * demand, (T.capacityPerStaff || 1e9) * staffN, inflow / Math.max(churnW, 1e-6));
    base = { cust, churnW, ss: inflow / Math.max(churnW, 1e-6), c0: Math.min(T.maxCustomers, (T.capacityPerStaff || 1e9) * staffN) * demand * 0.25 * Math.min(1, pmfMean) };
    unitsW = (cust * 12) / 52;
    revenueM = Math.round(cust * price);
  }
  // сезонность в среднем за год
  const seasonAvg = T.season.reduce((a, x) => a + (T.archetype === 'flow' ? x : Math.min(1, x + 0.15)), 0) / 12;
  unitsW *= seasonAvg;
  revenueM = Math.round(revenueM * seasonAvg);
  const cogsM = Math.round(unitsW * (52 / 12) * L(s, T.price) * s.macro.cpi * T.cogs * 1.075);
  const payroll = Math.round(T.staff.reduce((a, x) => a + marketSalary(s, x.salary) * 1.0 * x.n, 0) * (1 + PROFILES[s.profile].payrollTax) + revenueM * T.payPct);
  const rent = Math.round(L(s, T.rent) * city.rent * s.macro.cpi);
  const other = Math.round(L(s, T.other) * city.costs * s.macro.cpi);
  const fees = Math.round(revenueM * (T.platformFee + T.acquiring + (franchise ? T.franchiseRoyalty : 0)));
  const marketing = Math.round(defaultMarketing(s, T) * (52 / 12));
  const pre = revenueM - cogsM - payroll - rent - other - fees - marketing;
  const rate = bizTaxRate(s, T.defaultTax);
  const tax = T.defaultTax === 'usn15' ? Math.max(Math.round(pre * rate), Math.round(revenueM * PROFILES[s.profile].usn.min)) : Math.round(revenueM * rate);
  const profit = pre - Math.max(0, tax);
  return { revenue: revenueM, cogs: cogsM, payroll, rent, other, fees, marketing, tax: Math.max(0, tax), profit, price, base };
}

export function defaultMarketing(s: GameState, T: BizTemplate): Money {
  const chs = Object.keys(T.cac) as Channel[];
  if (!chs.length) return 0;
  const k = cityOf(s).costs * s.macro.cpi;
  return Math.round(L(s, T.archetype === 'base' ? 9_000 : 4_000) * k);
}

/** Прогноз денег на 12 месяцев с учётом разгона: нужен перед запуском */
export function launchForecast(s: GameState, T: BizTemplate, franchise: boolean) {
  const plan = planEconomics(s, T, franchise);
  const { capex, fee } = startCost(s, T, franchise);
  const ramp = T.rampMonths * (franchise ? 0.6 : 1);
  const months: number[] = [];
  let cum = -(capex + fee);
  let minCum = cum;
  for (let m = 1; m <= 18; m++) {
    // потоковый бизнес разгоняется за rampMonths; клиентская база копится с постоянной времени 1/отток
    const b0 = plan.base;
    const p = b0 && b0.cust > 0
      ? clamp((b0.ss - (b0.ss - b0.c0) * Math.exp(-b0.churnW * 4.33 * m)) / b0.cust, 0, 1)
      : SMOOTH(clamp(m / Math.max(ramp, 1), 0, 1)) * 0.6 + 0.4;
    const rev = plan.revenue * p * (T.id === 'saas' ? 0.5 : 1);
    const variable = (plan.cogs + plan.fees) * p;
    const staffN = T.staff.reduce((a, x) => a + x.n, 0);
    const need = b0 && T.capacityPerStaff && staffN ? clamp(Math.ceil((b0.cust * p) / (T.capacityPerStaff * 0.85)), 1, staffN) : staffN;
    const share = staffN ? need / staffN : 1;
    const fixed = plan.payroll * share - plan.revenue * T.payPct * (1 - p) + plan.rent + plan.other + plan.marketing;
    const tax = T.defaultTax === 'usn15' ? Math.max(0, (rev - variable - fixed) * bizTaxRate(s, T.defaultTax)) : rev * bizTaxRate(s, T.defaultTax);
    cum += rev - variable - fixed - tax;
    months.push(Math.round(cum));
    minCum = Math.min(minCum, cum);
  }
  return { months, reserveNeeded: Math.round(Math.max(0, -minCum - capex - fee)), plan, capex, fee };
}

export function openBusiness(c: Ctx, T: BizTemplate, legal: Business['legal'], tax: Business['tax'], franchise: boolean, name?: string, fromListing?: Listing): Business {
  const s = c.s;
  const r = rng(s.seed, s.week, 'bizopen', s.nextId);
  const id = newId(s, 'b');
  const accId = newId(s, 'a');
  s.accounts.push({ id: accId, kind: 'business', cur: PROFILES[s.profile].cur, bal: 0, name: '', businessId: id, opened: s.week, accrued: 0 });
  const nm = name || r.pick(BIZ_NAMES[T.id] ?? [T.name]);
  acc(s, accId)!.name = 'Счёт «' + nm + '»';
  const staff: Employee[] = [];
  const k = cityOf(s);
  const pmf = fromListing ? fromListing.hidden.trueFactor : r.range(T.pmf[0], T.pmf[1]);
  // клиентский бизнес стартует с минимальным штатом под первых клиентов и нанимает по мере роста базы
  const c0 = T.archetype === 'base' ? Math.min(T.maxCustomers, (T.capacityPerStaff || 1e9) * T.staff.reduce((a, x) => a + x.n, 0)) * k.demand * 0.25 * Math.min(1, pmf) : 0;
  for (const st of T.staff) {
    const n = T.archetype === 'base' && !fromListing && T.capacityPerStaff ? clamp(Math.ceil(c0 / (T.capacityPerStaff * 0.85)), 1, st.n) : st.n;
    for (let i = 0; i < n; i++) staff.push(makeEmployee(s, r, st.role, st.salary, r.int(3, 6)));
  }
  const b: Business = {
    id, templateId: T.id, name: nm, opened: s.week, stage: fromListing ? 'operating' : 'rampup', ramp: fromListing ? 1 : 0,
    legal, tax, acc: accId, franchise, price: refPrice(s, T), quality: 3, reputation: franchise ? 55 : fromListing ? 50 : 30,
    customers: 0, marketing: { local: 0, social: 0, search: 0, aggregator: 0 }, staff, manager: null, inventory: 0, receivables: [],
    equipment: startCost(s, T, false).capex, rent: Math.round(L(s, T.rent) * k.rent * s.macro.cpi), rentIndexWeek: s.week + 52,
    leaseEnd: s.week + 52 * 3, competitors: r.int(0, 2), highMarginWeeks: 0, mods: [], cur: emptyMonth(monthOf(s.week)), months: [],
    firstSale: false, weeksNegative: 0, withdrewWhileIndebted: false, cpiAtOpen: s.macro.cpi, saleOffer: null, saleSearchUntil: null,
    candidates: [], lastNet4: [], pmf,
  };
  const chs = Object.keys(T.cac) as Channel[];
  const mk = defaultMarketing(s, T);
  for (const ch of chs) b.marketing[ch] = Math.round(mk / chs.length);
  // открытие: знакомые, соседи, первые клиенты по акции — четверть базы
  if (T.archetype === 'base' && !fromListing) b.customers = Math.round(c0);
  if (T.archetype === 'base' && fromListing) b.customers = Math.round(Math.min(T.maxCustomers, (T.capacityPerStaff || 1e9) * staff.length) * k.demand * 0.7 * pmf);
  s.businesses.push(b);
  s.stats.bizOpened = (s.stats.bizOpened ?? 0) + 1;
  return b;
}

function modMult(b: Business, field: Business['mods'][number]['field'], week: number) {
  let m = 1;
  for (const x of b.mods) if (x.field === field && x.until >= week) m *= x.mult;
  return m;
}

export function ownerHours(s: GameState, b: Business): number {
  const T = TEMPLATE[b.templateId];
  let h = b.manager ? 3 : T.ownerHours;
  if (s.mgmtCompany) h *= 0.3;
  return h;
}

export function timeUse(s: GameState) {
  const job = s.player.job ? 40 * s.player.job.fte : 0;
  const biz = s.businesses.filter((b) => b.stage !== 'closed').reduce((a, b) => a + ownerHours(s, b), 0);
  const total = job + biz;
  return { job, biz, total, overload: Math.max(0, total - 60) };
}

export function stepBusinesses(c: Ctx) {
  const s = c.s;
  const city = cityOf(s);
  const monthStart = isMonthStart(s.week);
  const time = timeUse(s);
  const overloadEff = time.total > 60 ? clamp(1 - (time.total - 60) / 60, 0.4, 1) : 1;
  const vacation = s.week < s.player.vacationUntil;
  const P = PROFILES[s.profile];

  for (const b of s.businesses) {
    if (b.stage === 'closed') continue;
    const T = TEMPLATE[b.templateId];
    const r = rng(s.seed, s.week, 'biz', b.id);
    const a = acc(s, b.acc)!;
    if (monthStart && s.week !== b.opened) {
      b.cur.net = b.cur.revenue - b.cur.cogs - b.cur.rent - b.cur.payroll - b.cur.marketing - b.cur.fees - b.cur.other - b.cur.tax - b.cur.interest;
      b.months.push(b.cur);
      if (b.months.length > 36) b.months.shift();
      b.cur = emptyMonth(monthOf(s.week));
    }
    // разгон
    const rampSpeed = 1 / (T.rampMonths * 4.33 * (b.franchise ? 0.6 : 1));
    b.ramp = Math.min(1, b.ramp + rampSpeed);
    if (b.stage === 'rampup' && b.ramp >= 1) {
      b.stage = 'operating';
      news(c, 'player', 'news.bizOnPlan', { name: b.name }, b.id);
    }
    const rampF = 0.4 + 0.6 * SMOOTH(b.ramp);
    const season = T.season[calMonth(s.week)];
    const demand = s.macro.demand[T.demand] * city.demand;
    const comp = 1 / (1 + 0.12 * b.competitors);
    const rep = 0.75 + b.reputation / 200;
    let eff = overloadEff * (vacation && !b.manager ? 0.6 : 1);
    if (b.manager) eff *= s.mgmtCompany ? 0.97 : 1 - (0.05 + (10 - b.manager.skill) * 0.01);
    const staffN = b.staff.length;
    const needN = T.staff.reduce((x, y) => x + y.n, 0);
    const skillAvg = staffN ? b.staff.reduce((x, e) => x + e.skill, 0) / staffN : 5;
    const qConv = 0.85 + 0.075 * b.quality;
    const qCost = 0.85 + 0.075 * b.quality;
    const ref = refPrice(s, T);
    const pf = T.fixedPrice ? 1 : Math.pow(b.price / ref, -T.elasticity);
    const mkTotal = Object.values(b.marketing).reduce((x, y) => x + y, 0);
    const capacity = T.capacityPerStaff ? T.capacityPerStaff * Math.max(staffN, needN === 0 ? 1 : 0) : Infinity;
    let units: number;
    let revenue: Money;
    if (T.archetype === 'flow') {
      const mkRef = L(s, 4_000) * city.costs * s.macro.cpi;
      const mkBoost = Object.keys(T.cac).length ? 0.75 + 0.25 * Math.log(1 + (mkTotal / mkRef) * 1.72) : 1;
      const visitors = T.traffic * rampF * season * demand * comp * rep * modMult(b, 'traffic', s.week) * mkBoost * eff;
      units = visitors * T.conversion * pf * qConv * (0.9 + skillAvg * 0.02) * modMult(b, 'conversion', s.week) * b.pmf;
      units = Math.max(0, Math.min(units, capacity));
      if (T.fixedPrice) b.price = ref;
      revenue = Math.round(units * b.price);
    } else {
      let newC = 0;
      for (const [ch, cacRub] of Object.entries(T.cac) as [Channel, number][]) {
        const spend = b.marketing[ch] ?? 0;
        const cac = L(s, cacRub) * s.macro.cpi * city.costs;
        newC += (spend / cac) / (1 + spend / (cac * 10));
      }
      newC *= demand * comp * Math.pow(pf, 0.6) * b.pmf * rep * eff * (season < 0.7 ? 0.5 : 1);
      const organic = T.organic * (b.reputation / 100) * demand * comp * b.pmf * rampF;
      const cap = Math.min(T.maxCustomers * demand, capacity);
      const over = b.customers > capacity ? 1.6 : 1;
      const churnW = ((T.churn * 12) / 52) * Math.pow(Math.max(pf, 0.01), -0.5) * (1.6 - 0.12 * b.quality) * modMult(b, 'churn', s.week) * over / Math.sqrt(Math.max(b.pmf, 0.2)) * (season < 0.7 ? 1.6 : 1);
      const lost = b.customers * clamp(churnW, 0, 0.5);
      b.customers = Math.max(0, Math.min(cap, b.customers - lost + newC + organic));
      b.cur.customers = Math.round(b.customers);
      b.cur.newCustomers = (b.cur.newCustomers ?? 0) + newC + organic;
      b.cur.lostCustomers = (b.cur.lostCustomers ?? 0) + lost;
      units = (b.customers * 12) / 52;
      revenue = Math.round(units * b.price * Math.min(1, season + 0.15) * modMult(b, 'conversion', s.week));
    }
    revenue = Math.max(0, revenue);
    // себестоимость: индексируется инфляцией и курсом для импортной доли
    let importAdj = 1;
    if (P.foreign.length) {
      const f = P.foreign[0];
      const fxReal = s.macro.fx[f] / (P.fxStart[f]! * s.macro.cpi);
      importAdj = 1 + T.importShare * (s.macro.importCost * fxReal - 1);
    }
    const cogs = Math.round(units * L(s, T.price) * s.macro.cpi * T.cogs * qCost * importAdj * modMult(b, 'cogs', s.week));
    const fees = Math.round(revenue * (T.platformFee + T.acquiring + (b.franchise ? T.franchiseRoyalty : 0)));
    const payPct = Math.round(revenue * T.payPct);
    const taxNow = b.tax === 'usn15' ? 0 : Math.round(revenue * bizTaxRate(s, b.tax));
    // выручка: часть с отсрочкой
    if (T.receivableWeeks > 0) {
      b.receivables.push({ week: s.week + T.receivableWeeks, amt: revenue });
    } else if (revenue > 0) flow(c, b.acc, revenue, 'business', t('tx.bizRevenue', { name: b.name }), 'Клиенты', b.id);
    const due = b.receivables.filter((x) => x.week <= s.week);
    if (due.length) {
      const amt = due.reduce((x, y) => x + y.amt, 0);
      if (amt > 0) flow(c, b.acc, amt, 'business', t('tx.bizReceivable', { name: b.name }), T.id === 'production' ? 'Оптовые клиенты' : 'Площадка', b.id);
      b.receivables = b.receivables.filter((x) => x.week > s.week);
    }
    if (revenue > 0 && !b.firstSale) {
      b.firstSale = true;
      c.milestones.push(t('ms.firstSale', { name: b.name, amt: Math.round(b.price) }));
      news(c, 'player', 'news.firstSale', { name: b.name }, b.id);
    }
    flow(c, b.acc, -(cogs + fees), 'business', t('tx.bizVariable', { name: b.name }), 'Поставщики', b.id);
    if (mkTotal > 0) flow(c, b.acc, -mkTotal, 'business', t('tx.bizMarketing', { name: b.name }), 'Реклама', b.id);
    if (payPct > 0) flow(c, b.acc, -payPct, 'business', t('tx.bizPayPct', { name: b.name }), 'Персонал', b.id);
    if (taxNow > 0) flow(c, b.acc, -taxNow, 'tax', t('tx.bizTax', { name: b.name }), 'Налоговая', b.id);
    b.cur.revenue += revenue;
    b.cur.cogs += cogs;
    b.cur.fees += fees;
    b.cur.marketing += mkTotal;
    b.cur.payroll += payPct;
    b.cur.tax += taxNow;
    let weekNet = revenue - cogs - fees - mkTotal - payPct - taxNow;
    // месячные платежи
    if (monthStart && s.week !== b.opened) {
      // индексация аренды раз в год
      if (s.week >= b.rentIndexWeek && !b.propertyId) {
        b.rent = Math.round(b.rent * (1 + s.macro.inflationYoY));
        b.rentIndexWeek = s.week + 52;
      }
      const rent = b.propertyId ? 0 : b.rent;
      const payroll = Math.round((b.staff.reduce((x, e) => x + e.salary, 0) + (b.manager?.salary ?? 0)) * (1 + P.payrollTax));
      const other = Math.round(L(s, T.other) * city.costs * s.macro.cpi);
      const prev = b.months[b.months.length - 1];
      let usnTax = 0;
      if (b.tax === 'usn15' && prev) {
        const base = prev.revenue - prev.cogs - prev.fees - prev.marketing - prev.payroll - prev.rent - prev.other;
        usnTax = Math.max(Math.round(base * bizTaxRate(s, 'usn15')), Math.round(prev.revenue * P.usn.min));
      }
      if (rent > 0) flow(c, b.acc, -rent, 'rent', t('tx.bizRent', { name: b.name }), 'Арендодатель', b.id);
      if (payroll > 0) flow(c, b.acc, -payroll, 'business', t('tx.bizPayroll', { name: b.name }), 'Сотрудники', b.id);
      flow(c, b.acc, -other, 'business', t('tx.bizOther', { name: b.name }), 'Коммунальные и сервисы', b.id);
      if (usnTax > 0) flow(c, b.acc, -usnTax, 'tax', t('tx.bizTax', { name: b.name }), 'Налоговая', b.id);
      b.cur.rent += rent;
      b.cur.payroll += payroll;
      b.cur.other += other;
      b.cur.tax += usnTax;
      weekNet -= rent + payroll + other + usnTax;
      // амортизация оборудования: 5 лет
      b.equipment = Math.round(b.equipment * (1 - 1 / 60));
      // аренда помещения — конец договора
      if (s.week >= b.leaseEnd && !b.propertyId) {
        // новый договор — по рыночной ставке района с наценкой арендодателя, а не бесконечный рост
        b.rent = Math.round(L(s, T.rent) * city.rent * s.macro.cpi * r.range(1.0, 1.15));
        b.leaseEnd = s.week + 52 * 3;
        news(c, 'player', 'news.leaseRenewed', { name: b.name }, b.id);
      }
    }
    b.lastNet4.push(weekNet);
    if (b.lastNet4.length > 8) b.lastNet4.shift();

    // сотрудники: лояльность, уходы
    for (const e of [...b.staff]) {
      const tmplSal = T.staff.find((x) => x.role === e.role)?.salary ?? 40_000;
      const market = marketSalary(s, tmplSal) * (0.8 + e.skill * 0.05);
      const target = clamp(55 + (e.salary / market - 1) * 220 - (b.stage === 'distress' ? 25 : 0) - (a.bal < 0 ? 15 : 0), 0, 100);
      e.loyalty += 0.08 * (target - e.loyalty);
      if (e.loyalty < 25 && r.chance(0.04)) {
        b.staff = b.staff.filter((x) => x !== e);
        news(c, 'player', 'news.employeeQuit', { name: e.name, biz: b.name }, b.id);
        if (e.skill >= 7 && r.chance(0.4)) {
          b.competitors += 1;
          b.mods.push({ field: 'churn', mult: 1.3, until: s.week + 12 });
          news(c, 'player', 'news.employeeCompetitor', { name: e.name }, b.id);
        }
      }
    }
    // годовая индексация окладов: так делает большинство работодателей, иначе люди уходят
    if (isYearStart(s.week)) {
      const k = 1 + Math.max(0, s.macro.inflationYoY);
      // цены вслед за инфляцией (автоправило, по умолчанию включено)
      if (!T.fixedPrice && s.autoRules.autoPrice !== false) b.price = Math.round(b.price * k);
      for (const e of b.staff) e.salary = Math.round(e.salary * k);
      if (s.autoRules.autoPrice !== false) for (const ch of Object.keys(b.marketing) as Channel[]) b.marketing[ch] = Math.round(b.marketing[ch] * k);
      if (b.manager) b.manager.salary = Math.round(b.manager.salary * k);
    }
    // автозамена: агентство подбирает человека за половину оклада
    if (monthStart && s.week !== b.opened && s.autoRules.autoHire !== false) {
      for (const st of T.staff) {
        const have = b.staff.filter((e) => e.role === st.role).length;
        // клиентскому бизнесу — столько людей, сколько нужно под текущую базу (с запасом 15%)
        const want = T.archetype === 'base' && T.capacityPerStaff ? clamp(Math.ceil(b.customers / (T.capacityPerStaff * 0.85)), 1, st.n) : st.n;
        if (have >= want) continue;
        const e = makeEmployee(s, r, st.role, st.salary, r.int(3, 6));
        b.staff.push(e);
        flow(c, b.acc, -Math.round(e.salary * 0.5), 'business', t('tx.agency', { name: b.name }), 'Кадровое агентство', b.id);
        news(c, 'player', 'news.autoHired', { name: e.name, biz: b.name }, b.id);
        break;
      }
    }
    if (b.manager) {
      const market = marketSalary(s, 90_000);
      b.manager.loyalty += 0.08 * (clamp(55 + (b.manager.salary / market - 1) * 220, 0, 100) - b.manager.loyalty);
    }
    // кандидаты
    if (b.candidates.length < 3 && r.chance(0.5)) {
      const st = T.staff[0];
      if (st) b.candidates.push(makeEmployee(s, r, st.role, st.salary));
    }
    if (r.chance(0.08) && b.candidates.length) b.candidates.shift();

    // конкуренция: высокая маржа привлекает конкурентов
    const lastM = b.months[b.months.length - 1];
    if (lastM && lastM.revenue > 0 && lastM.net / lastM.revenue > 0.18) b.highMarginWeeks++;
    else b.highMarginWeeks = Math.max(0, b.highMarginWeeks - 1);
    // конкуренты тоже считают деньги: при низкой марже часть закрывается
    if (lastM && lastM.revenue > 0 && lastM.net / lastM.revenue < 0.05 && b.competitors > 0 && r.chance(0.012)) b.competitors--;
    if (b.highMarginWeeks > 13 && r.chance(0.015) && T.id !== 'saas' && b.competitors < 4) {
      b.competitors++;
      b.highMarginWeeks = 0;
      news(c, 'player', 'news.newCompetitor', { name: b.name }, b.id);
    }
    if (s.macro.hidden.phase === 'crisis' && b.competitors > 0 && r.chance(0.02)) b.competitors--;
    // репутация
    const repTarget = 25 + b.quality * 12 + (skillAvg - 5) * 3 - (staffN < needN ? 15 : 0) - (overloadEff < 1 ? 10 : 0);
    b.reputation = clamp(b.reputation + 0.03 * (repTarget - b.reputation), 0, 100);
    b.mods = b.mods.filter((m) => m.until >= s.week);
    // продажа бизнеса: поиск покупателя
    if (b.saleSearchUntil !== null && s.week >= b.saleSearchUntil) {
      b.saleOffer = { price: Math.round(bizValuation(s, b) * r.range(0.85, 1.1)), until: s.week + 4 };
      b.saleSearchUntil = null;
      news(c, 'player', 'news.buyerFound', { name: b.name }, b.id);
      c.stops.add('majorEvent');
    }
    if (b.saleOffer && s.week > b.saleOffer.until) b.saleOffer = null;
  }

  // управляющая компания
  if (s.mgmtCompany && monthStart) {
    const cost = Math.round(L(s, MGMT_CO_MONTHLY) * s.macro.cpi);
    flow(c, card(s).id, -cost, 'business', t('tx.mgmtCo'), 'Управляющая компания');
  }
  // франчайзи платят роялти
  if (s.franchisees > 0 && monthStart) {
    const royalty = Math.round(L(s, 25_000) * s.macro.cpi * s.franchisees);
    flow(c, card(s).id, royalty, 'business', t('tx.royalty', { n: s.franchisees }), 'Франчайзи');
    const r = rng(s.seed, s.week, 'franch');
    if (r.chance(0.03)) s.franchisees += 1;
  }
}

/** Оценка бизнеса: max(чистые активы, мультипликатор × прибыль за 12 мес) с дисконтом неликвидности */
export function bizValuation(s: GameState, b: Business): Money {
  const last = b.months.slice(-12);
  const profit12 = last.reduce((x, m) => x + m.net, 0) * (12 / Math.max(1, last.length));
  const assets = Math.round(b.equipment * 0.5 + b.receivables.reduce((x, y) => x + y.amt, 0));
  // после IPO бизнес оценивает рынок: 12 прибылей × 75% оставшейся доли
  const mult = b.stage === 'rampup' ? 0 : s.ipoDone ? 9 : 2.5;
  const v = Math.max(assets, Math.round(profit12 * mult));
  return Math.round(v * 0.85);
}

/** Прогноз кассы на 4 недели: среднее недельное сальдо × 4 */
export function cashForecast(s: GameState, b: Business): Money {
  const a = acc(s, b.acc)!;
  const avg = b.lastNet4.length ? b.lastNet4.reduce((x, y) => x + y, 0) / b.lastNet4.length : 0;
  return Math.round(a.bal + avg * 4);
}

// ───────── доска объявлений ─────────
export function stepListings(c: Ctx) {
  const s = c.s;
  if (s.rules.noBusiness) return;
  s.listings = s.listings.filter((l) => l.expires > s.week);
  if (s.week % 2 !== 0) return;
  const r = rng(s.seed, s.week, 'listings');
  const lvl = levelIndex(s);
  while (s.listings.length < 6) {
    const pool = TEMPLATES.filter((T) => T.minLevel <= lvl + 1 && T.id !== 'saas');
    const T = r.pick(pool);
    const plan = planEconomics(s, T);
    const trueFactor = r.range(0.6, 1.15);
    const issues: string[] = [];
    if (r.chance(0.35)) issues.push('inflatedRevenue');
    if (r.chance(0.2)) issues.push('debts');
    if (r.chance(0.25)) issues.push('leaseEnding');
    if (r.chance(0.25)) issues.push('wornEquipment');
    const claimedProfit = Math.max(plan.profit, L(s, 20_000)) * (issues.includes('inflatedRevenue') ? r.range(1.3, 1.6) : 1) * trueFactor;
    const ask = Math.round(claimedProfit * 12 * r.range(1.5, 3));
    const l: Listing = {
      id: newId(s, 'x'), templateId: T.id, name: r.pick(BIZ_NAMES[T.id] ?? [T.name]), ask,
      claimedMonthly: Math.round(plan.revenue * trueFactor * (issues.includes('inflatedRevenue') ? 1.35 : 1)),
      expires: s.week + r.int(6, 14), dd: false, revealed: [], rounds: 0, lastCounter: null,
      hidden: { trueFactor, issues, minPrice: Math.round(ask * r.range(0.78, 0.92)), patience: r.int(2, 4) },
    };
    s.listings.push(l);
  }
}

export function applyListingIssues(c: Ctx, b: Business, l: Listing) {
  const s = c.s;
  const r = rng(s.seed, s.week, 'issues', b.id);
  for (const is of l.hidden.issues) {
    if (is === 'debts') {
      const debt = Math.round(l.ask * r.range(0.1, 0.25));
      flow(c, b.acc, -debt, 'business', t('tx.hiddenDebt', { name: b.name }), 'Старые кредиторы', b.id);
      news(c, 'player', 'news.issue.debts', { name: b.name }, b.id);
    }
    if (is === 'leaseEnding') {
      b.leaseEnd = s.week + 6;
      news(c, 'player', 'news.issue.lease', { name: b.name }, b.id);
    }
    if (is === 'wornEquipment') {
      b.equipment = Math.round(b.equipment * 0.3);
      b.mods.push({ field: 'traffic', mult: 0.85, until: s.week + 26 });
      news(c, 'player', 'news.issue.equipment', { name: b.name }, b.id);
    }
    if (is === 'inflatedRevenue') news(c, 'player', 'news.issue.revenue', { name: b.name }, b.id);
  }
}

export function closeBusiness(c: Ctx, b: Business, saleProceeds: Money, reasonKey: string) {
  const s = c.s;
  const a = acc(s, b.acc)!;
  const T = TEMPLATE[b.templateId];
  if (saleProceeds > 0) flow(c, b.acc, saleProceeds, 'trade', t(reasonKey, { name: b.name }), 'Покупатель', b.id);
  // бизнес-кредиты гасятся из денег бизнеса
  for (const l of s.loans) {
    if (l.closed || l.businessId !== b.id) continue;
    const pay = Math.min(Math.max(0, a.bal), l.balance + l.accrued);
    if (pay > 0) flow(c, b.acc, -pay, 'loan', t('tx.loanPayoff'), '', l.id);
    l.balance -= pay;
    if (l.balance <= 0) {
      l.closed = true;
      l.balance = 0;
    } else {
      // остаток долга: ООО не отвечает, если нет поручительства
      if (!l.personal) {
        l.closed = true;
        l.balance = 0;
        news(c, 'player', 'news.llcDebtWritten', { name: b.name }, b.id);
      } else l.businessId = undefined;
    }
  }
  if (a.bal > 0) move(c, b.acc, card(s).id, a.bal, 'business', t('tx.bizCashOut', { name: b.name }), b.id);
  else if (a.bal < 0) {
    // долги перед поставщиками и персоналом
    const personal = b.legal !== 'llc' || b.withdrewWhileIndebted;
    const debt = -a.bal;
    flow(c, b.acc, debt, 'business', t('tx.bizDebtSettled', { name: b.name }), 'Кредиторы', b.id);
    if (personal) {
      s.stats.livingArrears = (s.stats.livingArrears ?? 0) + debt;
      news(c, 'player', b.legal === 'llc' ? 'news.subsidiary' : 'news.ipDebt', { name: b.name }, b.id);
    } else {
      news(c, 'player', 'news.llcDebtWritten', { name: b.name }, b.id);
    }
  }
  if (b.propertyId) {
    const p = s.properties.find((x) => x.id === b.propertyId);
    if (p) p.businessId = null;
  }
  b.stage = 'closed';
  a.closed = true;
  s.stats.bizClosed = (s.stats.bizClosed ?? 0) + 1;
  if (s.week - b.opened < 52) s.stats.bizClosedFirstYear = (s.stats.bizClosedFirstYear ?? 0) + 1;
  void T;
}
