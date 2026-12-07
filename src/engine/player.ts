import type { Ctx } from './ctx';
import { flow, news, t, card, move } from './ctx';
import { rng } from './rng';
import type { GameState, Money, SkillId } from './types';
import { PROFILES, BACKGROUNDS, loc } from '../config/profiles';
import { isMonthStart, isYearStart } from './calendar';
import { clamp } from './money';
import { incomeTaxFor } from './tax';
import { payFromCard } from './banking';
import { timeUse } from './business';
import { LADDERS } from '../config/career';
import { comfortRelief } from './shop';

/** Личные финансы: зарплата, обязательные расходы, налоги, стресс, навыки, работа, возраст. */

export const HOUSING_MULT = [0, 0.75, 1, 1.45, 2.1, 3.2];
export const OTHER_MULT = [0, 0.8, 1, 1.35, 1.85, 2.7];

export function age(s: GameState): number {
  return s.player.ageAtStart + s.week / 52;
}

export function livingCost(s: GameState, level = s.player.livingLevel) {
  const p = s.player;
  const hm = HOUSING_MULT[level] / HOUSING_MULT[p.startLevel];
  const om = OTHER_MULT[level] / OTHER_MULT[p.startLevel];
  const housing = p.ownsHome ? Math.round(p.baseHousing * 0.18 * s.macro.cpi * hm) : Math.round(p.baseHousing * p.housingCpi * hm);
  const other = Math.round(p.baseOther * s.macro.cpi * om);
  return { housing, other, total: housing + other };
}

export function salaryFor(s: GameState, bg = s.player.background): Money {
  const P = PROFILES[s.profile];
  return Math.round(P.salaries[bg] * 100 * P.city[s.player.city].salary * s.macro.cpi);
}

export function stepPlayer(c: Ctx) {
  const s = c.s;
  const p = s.player;
  const P = PROFILES[s.profile];
  const r = rng(s.seed, s.week, 'player');
  const bg = BACKGROUNDS[p.background];

  // возраст: пенсия и финал
  const a = age(s);
  if (!p.retired && a >= 65) {
    p.retired = true;
    p.job = null;
    p.jobSearch = null;
    news(c, 'player', 'news.retired');
    c.stops.add('milestone');
  }
  if (a >= 85 && !s.gameOver) {
    s.gameOver = { reason: t('over.finale'), week: s.week };
    c.stops.add('gameOver');
    return;
  }

  // выпуск: студент получает диплом и первую нормальную работу, но съезжает от родителей
  if (p.background === 'student' && !s.stats.graduated && a >= 22.5 && !p.retired) {
    s.stats.graduated = s.week;
    const city = P.city[p.city];
    p.baseHousing = Math.round(P.expenses.office * P.housingShare.office * city.rent * 100 * 0.85);
    p.baseOther = Math.round(P.expenses.office * (1 - P.housingShare.office) * city.costs * 100 * 0.85);
    p.housingCpi = s.macro.cpi;
    p.career = { rank: 0, since: s.week, askedWeek: null };
    if (p.job) {
      p.job = { ...p.job, title: 'Младший специалист', monthly: Math.max(p.job.monthly, salaryFor(s, 'office')), hiredWeek: s.week, lastIndexWeek: s.week };
    }
    news(c, 'player', 'news.graduated');
    c.milestones.push(t('ms.graduated'));
    c.stops.add('milestone');
  }

  // поиск работы
  if (p.jobSearch && s.week >= p.jobSearch.untilWeek) {
    // выпускник студенческой предыстории ищет работу уже как младший специалист
    // опыт не пропадает: новая работа на той же ступени карьеры
    const grad = p.background === 'student' && s.stats.graduated;
    const step = careerStep(s);
    const base = grad ? salaryFor(s, 'office') : salaryFor(s);
    const sal = Math.round(base * (step?.mult ?? 1) * (1 + Math.max(0, avgSkill(s) - 3) * 0.03));
    p.job = { title: step && (grad || p.background !== 'student') ? step.title : bg.job, employer: r.pick(P.employers), monthly: sal, fte: p.jobSearch.fte, hiredWeek: s.week, lastIndexWeek: s.week };
    p.jobSearch = null;
    news(c, 'player', 'news.jobFound', { employer: p.job.employer });
    c.stops.add('milestone');
  }

  if (isYearStart(s.week)) {
    // индексация зарплаты
    if (p.job) {
      // в среднем чуть выше инфляции: реальные зарплаты в долгую растут на 0,5–1% в год
      const idx = s.macro.inflationYoY + r.range(-0.01, 0.02) + (avgSkill(s) > 5 ? 0.01 : 0);
      p.job.monthly = Math.round(p.job.monthly * (1 + Math.max(0, idx)));
      p.job.lastIndexWeek = s.week;
    }
    // аренда жилья индексируется раз в год по договору
    p.housingCpi = s.macro.cpi;
    // вычет по ИИС за прошлый год
    if (p.iisYearContrib > 0) {
      p.deductionPending = Math.round(Math.min(p.iisYearContrib, P.iis.limit * 100) * P.iis.deduction);
      p.iisYearContrib = 0;
    }
  }
  // вычет приходит в апреле (≈ 14-я неделя года)
  if (p.deductionPending > 0 && (s.week % 52) === 14) {
    flow(c, card(s).id, p.deductionPending, 'tax', t('tx.iisDeduction'), 'Налоговая');
    s.stats.deductions = (s.stats.deductions ?? 0) + p.deductionPending;
    p.deductionPending = 0;
  }

  if (isMonthStart(s.week)) {
    // зарплата или пенсия
    if (p.job) {
      const gross = Math.round(p.job.monthly * p.job.fte);
      const tax = incomeTaxFor(s, gross);
      p.year.salaryGross += gross;
      p.year.taxesPaid += tax;
      flow(c, card(s).id, gross - tax, 'salary', t('tx.salary'), p.job.employer);
      s.stats.salaries = (s.stats.salaries ?? 0) + 1;
      // автоправило: часть зарплаты на накопительный
      if (s.autoRules.salaryToSavingsPct > 0) {
        const sv = s.accounts.find((x) => x.kind === 'savings' && !x.closed);
        if (sv) move(c, card(s).id, sv.id, Math.round((gross - tax) * s.autoRules.salaryToSavingsPct), 'transfer', t('tx.autoSave'));
      }
    } else if (p.retired) {
      const pension = Math.round(loc(P, 22_000) * s.macro.cpi);
      flow(c, card(s).id, pension, 'salary', t('tx.pension'), 'Пенсионный фонд');
    }
    // обязательные расходы
    const cost = livingCost(s);
    const arrears = s.stats.livingArrears ?? 0;
    let short = payFromCard(c, cost.housing, 'living', t(p.ownsHome ? 'tx.utilities' : 'tx.housing'), p.ownsHome ? 'УК «Комфорт»' : 'Арендодатель');
    short += payFromCard(c, cost.other, 'living', t('tx.living'), 'Еда, транспорт, связь');
    if (arrears > 0 && short === 0) {
      const pay = Math.min(arrears, Math.max(0, card(s).bal));
      if (pay > 0) {
        flow(c, card(s).id, -pay, 'living', t('tx.arrearsPaid'), 'Кредиторы');
        s.stats.livingArrears = arrears - pay;
      }
    }
    if (short > 0) {
      s.stats.livingArrears = (s.stats.livingArrears ?? 0) + short;
      p.stress = Math.min(100, p.stress + 10);
      news(c, 'player', 'news.cantPay');
      c.stops.add('cashShortfall');
    }
    // реструктуризация долгов: ежемесячный платёж
    if (s.bankruptcy) {
      const sh = payFromCard(c, s.bankruptcy.monthly, 'loan', t('tx.restructuring'), 'Финансовый управляющий');
      if (sh > 0) s.stats.restructMissed = (s.stats.restructMissed ?? 0) + 1;
      if (s.week >= s.bankruptcy.until) {
        s.bankruptcy = null;
        news(c, 'player', 'news.restructDone');
      }
    }
  }

  // карьера: раз в квартал шанс повышения
  if (s.week % 13 === 0) {
    const ch = promotionChance(s);
    if (ch > 0 && r.chance(ch)) promote(c);
  }

  // время и стресс
  const time = timeUse(s);
  const vacation = s.week < p.vacationUntil;
  let d = -1.2;
  d += Math.max(0, time.total - 48) * 0.3;
  d += s.loans.filter((l) => !l.closed && l.overdueWeeks > 0).length * 2.5;
  d += s.businesses.filter((b) => b.stage === 'distress').length * 2;
  d += (s.stats.livingArrears ?? 0) > 0 ? 2 : 0;
  d -= (p.livingLevel - 2) * 0.35;
  d -= comfortRelief(s);
  if (vacation) d = -8;
  if (!p.job && !p.jobSearch && s.businesses.every((b) => b.stage === 'closed') && !p.retired) d += 0.5;
  p.stress = clamp(p.stress + d * (d > 0 ? bg.stressMult : 1), 0, 100);
  if (p.stress > 80) p.weeksHighStress++;
  else p.weeksHighStress = 0;
  if (p.weeksHighStress >= 4 && !vacation) {
    p.vacationUntil = s.week + 2;
    p.stress = 55;
    p.weeksHighStress = 0;
    s.stats.burnouts = (s.stats.burnouts ?? 0) + 1;
    news(c, 'player', 'news.burnout');
    c.stops.add('majorEvent');
    for (const b of s.businesses) if (b.stage !== 'closed' && !b.manager) b.mods.push({ field: 'traffic', mult: 0.6, until: s.week + 2 });
  }

  // навыки растут от практики
  const g = bg.skillGrowth * 0.01;
  const grow = (k: SkillId, x: number) => (p.skills[k] = Math.min(10, p.skills[k] + x * g));
  if (s.holdings.length) grow('finance', 0.25);
  const active = s.businesses.filter((b) => b.stage !== 'closed').length;
  if (active) {
    grow('management', 0.5 * Math.min(active, 3));
    grow('sales', 0.4);
  }
  if (p.job && p.background === 'programmer') grow('it', 0.2);
  if (p.job) grow('management', 0.1);
  // опыт на работе понемногу растит главный навык профессии
  if (p.job && careerOpen(s)) grow(LADDERS[p.background].skill, 0.15);
}

export function avgSkill(s: GameState): number {
  const v = Object.values(s.player.skills);
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/** Можно ли вообще расти по карьере сейчас */
function careerOpen(s: GameState): boolean {
  const p = s.player;
  if (!p.job || p.retired) return false;
  if (p.background === 'student' && !s.stats.graduated) return false;
  return true;
}

export function careerStep(s: GameState, rank = s.player.career.rank) {
  return LADDERS[s.player.background].steps[rank] ?? null;
}
export function nextCareerStep(s: GameState) {
  return LADDERS[s.player.background].steps[s.player.career.rank + 1] ?? null;
}

/** Недель до права на повышение (0 — уже можно) */
export function weeksToEligible(s: GameState): number {
  const next = nextCareerStep(s);
  if (!next) return Infinity;
  return Math.max(0, Math.round(s.player.career.since + next.years * 52 - s.week));
}

/** Шанс повышения за квартал */
export function promotionChance(s: GameState): number {
  const p = s.player;
  const next = nextCareerStep(s);
  if (!next || !careerOpen(s) || weeksToEligible(s) > 0) return 0;
  const skill = p.skills[LADDERS[p.background].skill];
  let ch = clamp(0.15 + 0.1 * (skill - next.need), 0.01, 0.5);
  if (p.job!.fte === 0.5) ch *= 0.4;
  if (s.macro.hidden.phase === 'crisis') ch *= 0.4;
  if (p.stress > 75) ch *= 0.5;
  return ch;
}

/** Шанс, если попросить повышение самому (раз в полгода, можно чуть раньше срока) */
export function askChance(s: GameState): number {
  const p = s.player;
  const next = nextCareerStep(s);
  if (!next || !careerOpen(s)) return 0;
  if (p.career.askedWeek !== null && s.week - p.career.askedWeek < 26) return 0;
  const early = weeksToEligible(s);
  if (early > next.years * 52 * 0.4) return 0;
  const skill = p.skills[LADDERS[p.background].skill];
  let ch = clamp(0.3 + 0.1 * (skill - next.need) + (p.skills.negotiation - 2) * 0.03 - (early > 0 ? 0.15 : 0), 0.03, 0.75);
  if (s.macro.hidden.phase === 'crisis') ch *= 0.5;
  return ch;
}

export function promote(c: Ctx) {
  const s = c.s;
  const p = s.player;
  const cur = careerStep(s);
  const next = nextCareerStep(s);
  if (!cur || !next || !p.job) return;
  p.job = { ...p.job, title: next.title, monthly: Math.round((p.job.monthly * next.mult) / cur.mult) };
  p.career = { rank: p.career.rank + 1, since: s.week, askedWeek: p.career.askedWeek };
  s.stats.promotions = (s.stats.promotions ?? 0) + 1;
  news(c, 'player', 'news.promoted', { title: next.title });
  c.milestones.push(t('ms.promoted', { title: next.title }));
  c.stops.add('milestone');
}
