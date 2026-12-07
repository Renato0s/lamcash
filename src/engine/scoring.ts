import type { Ctx } from './ctx';
import { news, t, flow, card } from './ctx';
import { rng } from './rng';
import type { GameState, T, YearReport } from './types';
import { breakdown, levelIndex, liquid, realNetWorth } from './valuation';
import { PROFILES, LEVELS, loc } from '../config/profiles';
import { isYearStart, yearOf } from './calendar';
import { livingCost } from './player';
import { dti } from './banking';
import { brokerState, holdingValue } from './market';

// ───────── достижения ─────────
export interface AchDef {
  id: string;
  title: string;
  desc: string;
  big?: boolean;
  hidden?: boolean;
  check: (s: GameState) => boolean;
}
const R = (s: GameState, rub: number) => loc(PROFILES[s.profile], rub);
import { cushion } from './selectors';
const st = (s: GameState, k: string) => s.stats[k] ?? 0;
const active = (s: GameState) => s.businesses.filter((b) => b.stage !== 'closed');

export const ACHIEVEMENTS: AchDef[] = [
  { id: 'firstCar', title: 'Свои колёса', desc: 'Купить машину в автосалоне', check: (s) => st(s, 'carsBought') >= 1 },
  { id: 'supercar', title: 'Суперкар', desc: 'Купить Taurion или Cavallo', check: (s) => s.player.items.some((i) => i.model === 'taurion' || i.model === 'cavallo') },
  { id: 'catalogHome', title: 'Свой дом', desc: 'Купить дом из каталога', check: (s) => st(s, 'homesBought') >= 1 },
  { id: 'yachtOwner', title: 'Капитан', desc: 'Купить яхту', check: (s) => st(s, 'yachtsBought') >= 1 },
  { id: 'palace', title: 'Дворец', desc: 'Купить дворец «Империал»', check: (s) => s.properties.some((p) => p.homeId === 'palace') },
  { id: 'dreamDone', title: 'Мечты сбываются', desc: 'Купить то, что отметили мечтой', check: (s) => st(s, 'dreamsDone') >= 1 },
  { id: 'promoted', title: 'Повышение', desc: 'Получить первое повышение', check: (s) => st(s, 'promotions') >= 1 },
  { id: 'careerTop', title: 'Вершина карьеры', desc: 'Дойти до верхней ступени карьерной лестницы', check: (s) => s.player.career.rank >= 5 },
  { id: 'firstSalary', title: 'Первая зарплата', desc: 'Получить зарплату в игре', check: (s) => st(s, 'salaries') >= 1 },
  { id: 'firstDeposit', title: 'Деньги работают', desc: 'Открыть вклад или накопительный счёт', check: (s) => s.accounts.some((a) => a.kind === 'savings' || a.kind === 'deposit') },
  { id: 'firstStock', title: 'Совладелец', desc: 'Купить первую акцию', check: (s) => s.holdings.some((h) => h.kind === 'stock') || st(s, 'trades') > 0 },
  { id: 'firstIndex', title: 'Ленивый инвестор', desc: 'Купить индексный фонд', check: (s) => s.holdings.some((h) => h.kind === 'fund' && h.ref === 'index') },
  { id: 'firstDividend', title: 'Первые дивиденды', desc: 'Получить дивиденды', check: (s) => st(s, 'divCount') >= 1 },
  { id: 'div100', title: 'Рантье-стажёр', desc: '100 выплат дивидендов', check: (s) => st(s, 'divCount') >= 100 },
  { id: 'cushion3', title: 'Подушка на 3 месяца', desc: 'Ликвидных денег на 3 месяца расходов', check: (s) => cushion(s) >= 3 },
  { id: 'cushion6', title: 'Подушка на 6 месяцев', desc: 'Ликвидных денег на полгода', check: (s) => cushion(s) >= 6 },
  { id: 'cushion12', title: 'Год свободы', desc: 'Ликвидных денег на 12 месяцев', check: (s) => cushion(s) >= 12 },
  { id: 'firstDeal', title: 'Купи-продай', desc: 'Закрыть первую сделку на перепродаже', check: (s) => st(s, 'dealsDone') >= 1 },
  { id: 'deals10', title: 'Перекупщик', desc: '10 сделок на перепродаже', check: (s) => st(s, 'dealsDone') >= 10 },
  { id: 'firstBiz', title: 'Своё дело', desc: 'Открыть первый бизнес', check: (s) => st(s, 'bizOpened') >= 1 },
  { id: 'firstSale', title: 'Первая продажа', desc: 'Первая выручка своего бизнеса', check: (s) => s.businesses.some((b) => b.firstSale) },
  { id: 'bizProfit', title: 'В плюсе', desc: 'Бизнес принёс прибыль за месяц', check: (s) => s.businesses.some((b) => b.months.some((m) => m.net > 0)) },
  { id: 'points3', title: 'Маленькая сеть', desc: '3 работающие точки', check: (s) => active(s).length >= 3 },
  { id: 'points10', title: '10 точек', desc: 'Сеть из 10 точек', big: true, check: (s) => active(s).length >= 10 },
  { id: 'survivedGap', hidden: true, title: 'Выжил после кассового разрыва', desc: 'Вывести бизнес из минуса на счёте', check: (s) => st(s, 'survivedCashGap') >= 1 },
  { id: 'bizSold', title: 'Выход из бизнеса', desc: 'Продать бизнес', check: (s) => st(s, 'bizSold') >= 1 },
  { id: 'boughtBiz', title: 'Готовый бизнес', desc: 'Купить бизнес на доске объявлений', check: (s) => st(s, 'bizBought') >= 1 },
  { id: 'dd', title: 'Доверяй, но проверяй', desc: 'Заказать проверку бизнеса перед покупкой', check: (s) => st(s, 'ddDone') >= 1 },
  { id: 'firstLoanRepaid', title: 'Чистая история', desc: 'Полностью погасить кредит', check: (s) => st(s, 'loansRepaid') >= 1 },
  { id: 'noDebt', title: 'Без долгов', desc: 'Год без единого кредита', check: (s) => s.week >= 52 && st(s, 'loansTaken') === 0 },
  { id: 'score750', title: 'Отличный заёмщик', desc: 'Кредитный рейтинг 750+', check: (s) => s.player.credit.score >= 750 },
  { id: 'firstProperty', title: 'Своя крыша', desc: 'Купить недвижимость', check: (s) => s.properties.length >= 1 },
  { id: 'landlord', title: 'Арендодатель', desc: 'Получать аренду с двух объектов', check: (s) => s.properties.filter((p) => p.tenant).length >= 2 },
  { id: 'gold', title: 'Защитный актив', desc: 'Купить золото', check: (s) => s.holdings.some((h) => h.kind === 'gold' || (h.kind === 'fund' && h.ref === 'gold')) },
  { id: 'fx', title: 'Валютная корзина', desc: 'Купить иностранную валюту', check: (s) => s.accounts.some((a) => a.kind === 'fx' && a.bal > 0) },
  { id: 'bonds', title: 'Кредитор государства', desc: 'Купить облигацию', check: (s) => s.holdings.some((h) => h.kind === 'bond') },
  { id: 'diversified', title: 'Диверсификация', desc: 'Активы в 5 разных классах', check: (s) => Object.values(breakdown(s).cls).filter((v) => v > 0).length >= 5 },
  { id: 'iis', title: 'Налоговый вычет', desc: 'Получить вычет по льготному счёту', check: (s) => st(s, 'deductions') > 0 },
  { id: 'crisis1', title: 'Пережил кризис', desc: 'Пройти полный кризис без банкротства', check: (s) => st(s, 'crisesSurvived') >= 1 && st(s, 'bankruptcies') === 0 },
  { id: 'crisisHold', hidden: true, title: 'Железные нервы', desc: 'Пережить кризис, ничего не продав в панике', big: true, check: (s) => st(s, 'crisesSurvived') >= 1 && st(s, 'panicSells') === 0 && s.holdings.length > 0 },
  { id: 'crisis3', title: 'Ветеран циклов', desc: 'Пережить 3 кризиса', check: (s) => st(s, 'crisesSurvived') >= 3 },
  { id: 'fraudAvoided', title: 'Меня не проведёшь', desc: 'Распознать мошенников', check: (s) => st(s, 'fraudAvoided') >= 1 },
  { id: 'fraud3', title: 'Иммунитет', desc: 'Отказать мошенникам 3 раза', check: (s) => st(s, 'fraudAvoided') >= 3 },
  { id: 'k500', title: 'Полмиллиона', desc: 'Капитал 500 тыс. ₽ в ценах старта', check: (s) => realNetWorth(s) >= R(s, 500_000) },
  { id: 'm1', title: 'Первый миллион', desc: 'Капитал 1 млн ₽ в ценах старта', big: true, check: (s) => realNetWorth(s) >= R(s, 1_000_000) },
  { id: 'm10', title: '10 миллионов', desc: 'Капитал 10 млн ₽ в ценах старта', big: true, check: (s) => realNetWorth(s) >= R(s, 10_000_000) },
  { id: 'm100', title: '100 миллионов', desc: 'Капитал 100 млн ₽ в ценах старта', big: true, check: (s) => realNetWorth(s) >= R(s, 100_000_000) },
  { id: 'independence', title: 'Финансовая независимость', desc: 'Пассивный доход покрывает расходы', big: true, check: (s) => passiveIncome(s) >= livingCost(s).total },
  { id: 'beatRival', title: 'Обогнал соперника', desc: 'Капитал выше, чем у NPC-соперника', check: (s) => breakdown(s).nw > s.rival.netWorth && s.week > 52 },
  { id: 'beatIndex', title: 'Лучше рынка', desc: 'Год доходности выше индекса', check: (s) => s.yearReports.some((y) => y.realReturn > y.indexReturn - y.inflation) },
  { id: 'beatInflation', title: 'Обогнал инфляцию', desc: 'Год с положительной реальной доходностью', check: (s) => s.yearReports.some((y) => y.realReturn > 0) },
  { id: 'comeback', hidden: true, title: 'Потерял всё и вернулся', desc: 'После банкротства снова выйти на 500 тыс.', big: true, check: (s) => st(s, 'bankruptcies') >= 1 && realNetWorth(s) >= R(s, 500_000) },
  { id: 'lowStress', title: 'Дзен', desc: 'Стресс ниже 20 при работающем бизнесе', check: (s) => s.player.stress < 20 && active(s).length > 0 },
  { id: 'skill8', title: 'Мастер', desc: 'Любой навык 8+', check: (s) => Object.values(s.player.skills).some((v) => v >= 8) },
  { id: 'year10', title: 'Десятилетие', desc: 'Прожить 10 игровых лет', check: (s) => s.week >= 520 },
  { id: 'year30', title: 'Длинная дистанция', desc: 'Прожить 30 игровых лет', check: (s) => s.week >= 1560 },
  { id: 'franchise', title: 'Франчайзер', desc: 'Продать первую франшизу', check: (s) => s.franchisees >= 1 },
  { id: 'mgmtCo', title: 'Управляющая компания', desc: 'Создать УК для сети', check: (s) => s.mgmtCompany },
  { id: 'ipo', title: 'IPO', desc: 'Вывести свою компанию на биржу', big: true, check: (s) => s.ipoDone },
  { id: 'venture', title: 'Бизнес-ангел', desc: 'Вложиться в стартап', check: (s) => s.holdings.some((h) => h.kind === 'venture') },
  { id: 'unicorn', hidden: true, title: 'Единорог', desc: 'Стартап вырос в 10 раз', big: true, check: (s) => st(s, 'ventureUnicorn') >= 1 },
  { id: 'shortWin', hidden: true, title: 'Против толпы', desc: 'Заработать на шорте', check: (s) => st(s, 'shortWins') >= 1 },
  { id: 'insured', hidden: true, title: 'В пределах страховки', desc: 'Банк лопнул, а вы ничего не потеряли', check: (s) => st(s, 'insuredSaved') >= 1 },
];

export function passiveIncome(s: GameState): number {
  // оценка пассивного дохода в месяц: проценты, аренда, дивиденды, бизнес с управляющим
  let v = 0;
  for (const a of s.accounts) if (!a.closed && (a.kind === 'savings' || a.kind === 'deposit') && a.rate) v += (a.bal * a.rate) / 12;
  for (const p of s.properties) if (p.tenant) v += p.tenant.rent * 0.95;
  for (const h of s.holdings) {
    if (h.kind === 'stock' && h.qty > 0) {
      const co = s.companies.find((x) => x.id === h.ref);
      if (co) v += (co.lastDiv * 4 * h.qty) / 12;
    }
    if (h.kind === 'fund' && h.ref === 'index') v += (holdingValue(s, h) * 0.04) / 12;
    if (h.kind === 'bond') {
      const b = s.market.bonds.find((x) => x.id === h.ref);
      if (b) v += (b.face * b.coupon * h.qty) / 12;
    }
  }
  for (const b of s.businesses) if (b.stage !== 'closed' && b.manager) {
    const last = b.months.slice(-3);
    if (last.length) v += Math.max(0, last.reduce((a, m) => a + m.net, 0) / last.length);
  }
  return Math.round(v);
}

// ───────── итог хода: снимки, уровни, годовой отчёт, соперник, наставник ─────────
export function stepScoring(c: Ctx, newAch: string[]) {
  const s = c.s;
  const b = breakdown(s);
  stepRival(c);
  s.history.push({ w: s.week, nw: b.nw, real: Math.round(b.nw / s.macro.cpi), debt: b.debt, cls: b.cls, rival: s.rival.netWorth, cpi: s.macro.cpi, idx: s.market.index, rate: s.macro.keyRate, infl: s.macro.inflationYoY, fx: s.macro.fx[PROFILES[s.profile].foreign[0]] ?? 1 });
  // компактификация: старше 2 лет — раз в 4 недели
  if (s.history.length > 160) {
    const cut = s.week - 104;
    s.history = s.history.filter((h) => h.w >= cut || h.w % 4 === 0);
  }
  // уровни
  const lvl = levelIndex(s);
  if (lvl > (s.stats.maxLevel ?? 0)) {
    s.stats.maxLevel = lvl;
    c.milestones.push(t('ms.level', { level: LEVELS[lvl].label }));
    news(c, 'player', 'news.levelUp', { level: LEVELS[lvl].label });
    c.stops.add('milestone');
  }
  // вехи капитала
  for (const [k, rub] of [['ms500k', 500_000], ['ms1m', 1_000_000], ['ms10m', 10_000_000]] as const) {
    if (!s.stats[k] && b.nw >= R(s, rub)) {
      s.stats[k] = s.week;
      c.milestones.push(t('ms.' + k));
      c.stops.add('milestone');
      if (k !== 'ms500k') news(c, 'player', 'news.milestoneNews', { amt: rub / 1_000_000 });
    }
  }
  // достижения
  for (const a of ACHIEVEMENTS) {
    if (s.achievements.includes(a.id)) continue;
    let ok = false;
    try {
      ok = a.check(s);
    } catch {
      ok = false;
    }
    if (ok) {
      s.achievements.push(a.id);
      newAch.push(a.id);
      if (a.big) c.stops.add('milestone');
    }
  }
  // наставник: первые 8 недель
  if (!s.mentor.skipped && s.week <= 12) {
    for (const m of MENTOR) {
      if (s.mentor.done.includes(m.id)) continue;
      if (m.check(s)) {
        s.mentor.done.push(m.id);
        flow(c, card(s).id, R(s, 3_000), 'event', t('tx.mentorReward', { task: m.title }), 'Наставник');
      }
    }
  }
  // годовой отчёт
  if (isYearStart(s.week)) yearReport(c);
}

export const MENTOR = [
  { id: 'deposit', title: 'Открой вклад или накопительный счёт', check: (s: GameState) => s.accounts.some((a) => (a.kind === 'savings' || a.kind === 'deposit') && !a.closed) },
  { id: 'index', title: 'Купи индексный фонд', check: (s: GameState) => s.holdings.some((h) => h.kind === 'fund' && h.ref === 'index') },
  { id: 'report', title: 'Посмотри отчёт компании', check: (s: GameState) => (s.stats.viewedReport ?? 0) > 0 },
  { id: 'cushion', title: 'Собери подушку на 3 месяца', check: (s: GameState) => cushion(s) >= 3 },
  { id: 'biz', title: 'Открой первый бизнес или сделку', check: (s: GameState) => (s.stats.bizOpened ?? 0) > 0 || (s.stats.dealsDone ?? 0) > 0 },
];

function yearReport(c: Ctx) {
  const s = c.s;
  const year = yearOf(s.week - 1);
  const start = [...s.history].reverse().find((h) => h.w <= s.week - 52) ?? s.history[0];
  const end = s.history[s.history.length - 1];
  const inflation = end.cpi / start.cpi - 1;
  const indexReturn = end.idx / start.idx - 1;
  // доходность капитала очищенная от зарплаты: (конец − начало − сбережения из зарплаты) / начало
  const salaryNet = s.player.year.salaryGross - s.player.year.taxesPaid;
  const nominal = start.nw > 0 ? (end.nw - start.nw) / Math.max(start.nw, 1) : 0;
  const realReturn = (1 + nominal) / (1 + inflation) - 1;
  // лучшие и худшие решения года
  let best: T | null = null;
  let worst: T | null = null;
  let bestV = 0;
  let worstV = 0;
  for (const h of s.holdings) {
    const v = holdingValue(s, h) - h.cost;
    const name = h.kind === 'stock' ? s.companies.find((x) => x.id === h.ref)?.ticker ?? '' : h.kind;
    if (v > bestV) { bestV = v; best = t('yr.holding', { name, amt: Math.round(v / 100) }); }
    if (v < worstV) { worstV = v; worst = t('yr.holding', { name, amt: Math.round(v / 100) }); }
  }
  for (const b of s.businesses) {
    const p = b.months.slice(-12).reduce((a, m) => a + m.net, 0);
    if (p > bestV) { bestV = p; best = t('yr.business', { name: b.name, amt: Math.round(p / 100) }); }
    if (p < worstV) { worstV = p; worst = t('yr.business', { name: b.name, amt: Math.round(p / 100) }); }
  }
  if ((s.stats.fraudLossYear ?? 0) < (s.stats.fraudLoss ?? 0)) {
    const l = (s.stats.fraudLoss ?? 0) - (s.stats.fraudLossYear ?? 0);
    if (-l < worstV) worst = t('yr.fraud', { amt: Math.round(l / 100) });
    s.stats.fraudLossYear = s.stats.fraudLoss ?? 0;
  }
  const rep: YearReport = { year, nwStart: start.nw, nwEnd: end.nw, realReturn, inflation, indexReturn, taxes: s.player.year.taxesPaid, best, worst };
  s.yearReports.push(rep);
  s.player.year = { salaryGross: 0, depositInterest: 0, taxesPaid: 0, realizedGains: 0, dividends: 0 };
  c.stops.add('yearEnd');
  void salaryNet;
}

function stepRival(c: Ctx) {
  const s = c.s;
  const r = rng(s.seed, s.week, 'rival');
  const rv = s.rival;
  const idx = s.market.indexHistory;
  const ret = idx.length >= 2 ? idx[idx.length - 1] / idx[idx.length - 2] - 1 : 0;
  const exposure = rv.strategy === 'aggressive' ? 1.5 : 0.6;
  const savings = Math.round(R(s, rv.strategy === 'aggressive' ? 9_000 : 6_000) * s.macro.cpi);
  const bizLuck = rv.strategy === 'aggressive' ? r.normal() * 0.004 + 0.0012 : 0.0004;
  const cashPart = rv.netWorth * (1 - Math.min(exposure, 1));
  rv.netWorth = Math.round(rv.netWorth * (1 + ret * exposure + bizLuck) + (cashPart * s.macro.keyRate * 0.7) / 52 + savings);
  if (rv.netWorth < 0 && rv.strategy === 'aggressive') {
    rv.netWorth = R(s, 50_000);
    news(c, 'rival', 'news.rivalBroke', { name: rv.name });
  }
  if (s.week % 52 === 26 && r.chance(0.5)) {
    rv.businesses += 1;
    news(c, 'rival', 'news.rivalBiz', { name: rv.name });
  }
  rv.history.push(rv.netWorth);
  if (rv.history.length > 1600) rv.history.shift();
}

// ───────── советник: ошибается систематически ─────────
export function advisorTip(s: GameState): { text: T; topic: string } {
  const r = rng(s.seed, s.week, 'advisor');
  const ph = s.macro.hidden.phase;
  const topic = r.pick(['market', 'stock', 'rates', 'debt']);
  if (topic === 'market') {
    // систематическая ошибка: на перегреве излишний оптимизм, в кризисе паника
    if (ph === 'overheat') return { topic, text: t('adv.marketBull') };
    if (ph === 'crisis') return { topic, text: t('adv.marketPanic') };
    return { topic, text: s.market.sentiment < -0.05 ? t('adv.marketCheap') : t('adv.marketFair') };
  }
  if (topic === 'stock') {
    const listed = s.companies.filter((c) => c.status === 'listed' && !c.isPlayer);
    // в 20% случаев — ошибка привязки к прошлому росту (берёт лидера роста)
    if (r.chance(0.2)) {
      const best = [...listed].sort((a, b) => b.price / (b.history[b.history.length - 27] ?? b.price) - a.price / (a.history[a.history.length - 27] ?? a.price))[0];
      return { topic, text: t('adv.stockMomentum', { ticker: best.ticker }) };
    }
    const cheap = [...listed].sort((a, b) => a.pl.market * a.beta + a.pl.sector + a.pl.idio + a.pl.news - (b.pl.market * b.beta + b.pl.sector + b.pl.idio + b.pl.news))[0];
    return { topic, text: t('adv.stockValue', { ticker: cheap.ticker }) };
  }
  if (topic === 'rates') {
    const f = s.macro.rateForecast;
    if (ph === 'crisis' || s.macro.inflationYoY > PROFILES[s.profile].targetInflation + 0.03) return { topic, text: t('adv.lockDeposit') };
    return { topic, text: f !== null && f < s.macro.keyRate ? t('adv.rateDown') : t('adv.rateFlat') };
  }
  const d = dti(s);
  const bs = s.accounts.filter((a) => a.kind === 'broker').map((a) => brokerState(s, a.id));
  if (bs.some((x) => x.level < 0.5 && x.long + x.short > 0)) return { topic, text: t('adv.leverage') };
  return { topic, text: d > 0.35 ? t('adv.dtiHigh', { dti: Math.round(d * 100) }) : t('adv.cushion', { m: cushion(s).toFixed(1) }) };
}
