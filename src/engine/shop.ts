import type { Ctx } from './ctx';
import { flow, t, card } from './ctx';
import { rng } from './rng';
import type { GameState, Money, Property, StatusItem } from './types';
import { PROFILES } from '../config/profiles';
import { SHOP_ITEM, CHARTER_SEASON, shopTitle, type ShopItem } from '../config/shop';
import { isMonthStart } from './calendar';
import { payFromCard } from './banking';

/**
 * Покупки: машины, дома, яхты из каталога.
 * Машины и яхты — личные вещи (StatusItem с model), дома — объекты недвижимости (Property kind 'home').
 * Деньги тратятся на содержание каждый месяц; взамен покупки снижают стресс и дают очки статуса.
 */

/** Цена каталога сейчас, в минорных единицах профиля */
export function shopPrice(s: GameState, x: ShopItem): Money {
  const base = (s.profile === 'USD' ? x.usd : x.rub) * 100;
  if (x.cat === 'home') return Math.round(base * PROFILES[s.profile].city[s.player.city].rent * s.macro.housingIndex);
  return Math.round(base * s.macro.cpi);
}

/** Содержание в месяц для купленной вещи или дома */
export function upkeepMonthly(s: GameState, x: ShopItem): Money {
  return Math.round((shopPrice(s, x) * x.upkeep) / 12);
}

export function homeOf(p: Property): ShopItem | undefined {
  return p.kind === 'home' && p.homeId ? SHOP_ITEM[p.homeId] : undefined;
}
export function modelOf(it: StatusItem): ShopItem | undefined {
  return it.model ? SHOP_ITEM[it.model] : undefined;
}

/** Каталожная оценка дома: цена каталога с поправкой на индивидуальный износ/ремонт (пока 1) */
export function homeValue(s: GameState, p: Property): Money {
  const h = homeOf(p);
  return h ? shopPrice(s, h) : p.value;
}

/** Всё, чем владеет игрок из каталога, с весом для статуса и комфорта */
export function owned(s: GameState) {
  const cars = s.player.items.filter((i) => i.kind === 'car');
  const yachts = s.player.items.filter((i) => i.kind === 'yacht');
  const homes = s.properties.filter((p) => p.kind === 'home');
  return { cars, yachts, homes };
}

/** Очки статуса: лучшая вещь каждого класса целиком, остальные — на четверть */
export function statusPoints(s: GameState): number {
  const pr = (xs: number[]) => {
    const v = [...xs].sort((a, b) => b - a);
    return v.length ? v[0] + v.slice(1).reduce((q, x) => q + x * 0.25, 0) : 0;
  };
  const { cars, yachts, homes } = owned(s);
  const carP = cars.map((i) => modelOf(i)?.prestige ?? 2);
  const yP = yachts.map((i) => modelOf(i)?.prestige ?? 6);
  const hP = homes.map((p) => homeOf(p)?.prestige ?? 1);
  // обычные квартиры тоже немного считаются
  const flats = s.properties.filter((p) => p.kind !== 'home' && p.living).length;
  return Math.round((pr(carP) + pr(yP) + pr(hP) + flats * 0.5) * 10) / 10;
}

export const STATUS_LEVELS = [
  { min: 0, label: 'Как все' },
  { min: 2, label: 'Обустроился' },
  { min: 5, label: 'Средний класс' },
  { min: 9, label: 'Состоятельный' },
  { min: 14, label: 'Богатый' },
  { min: 20, label: 'Элита' },
  { min: 26, label: 'Олигарх' },
];
export function statusLevel(pts: number) {
  let i = 0;
  STATUS_LEVELS.forEach((l, k) => {
    if (pts >= l.min) i = k;
  });
  return { i, ...STATUS_LEVELS[i], next: STATUS_LEVELS[i + 1] ?? null };
}

/** Снижение стресса в неделю от того, где живёшь и на чём ездишь */
export function comfortRelief(s: GameState): number {
  const { cars, yachts, homes } = owned(s);
  const home = Math.max(0, ...homes.filter((p) => p.living).map((p) => homeOf(p)?.comfort ?? 0));
  const car = Math.max(0, ...cars.map((i) => modelOf(i)?.comfort ?? 0.15));
  const yacht = Math.max(0, ...yachts.map((i) => (modelOf(i)?.comfort ?? 0.3) * (i.charter ? 0.4 : 1)));
  return Math.min(1.1, home + car + yacht);
}

export function inSeason(week: number): boolean {
  const w = week % 52;
  return w >= CHARTER_SEASON[0] && w <= CHARTER_SEASON[1];
}

/** Шаг недели: износ, содержание, чартер. Вызывается из tick. */
export function stepShop(c: Ctx) {
  const s = c.s;
  const crisis = s.macro.hidden.phase === 'crisis';
  // переоценка раз в 4 недели: реальное обесценивание поверх инфляции
  if (s.week % 4 === 0) {
    for (const it of s.player.items) {
      const m = modelOf(it);
      if (!m) continue;
      const k = Math.pow((1 + s.macro.inflationYoY) * (1 - m.dep), 4 / 52);
      it.value = Math.max(1, Math.round(it.value * k));
    }
  }
  // чартер: доход идёт каждую неделю сезона
  for (const it of s.player.items) {
    const m = modelOf(it);
    if (!m || !it.charter || !m.charterWeek || !inSeason(s.week)) continue;
    const r = rng(s.seed, s.week, 'charter', it.id);
    const booked = r.chance(crisis ? 0.35 : 0.65);
    if (!booked) continue;
    const gross = Math.round(shopPrice(s, m) * m.charterWeek * r.range(0.85, 1.15));
    const net = Math.round(gross * 0.72); // агентство 20% и износ 8%
    flow(c, card(s).id, net, 'rent', t('tx.charter', { name: it.name }), 'Чартерное агентство', it.id);
    s.stats.charterIncome = (s.stats.charterIncome ?? 0) + net;
    it.value = Math.round(it.value * 0.999);
  }
  if (!isMonthStart(s.week)) return;
  // содержание машин и яхт
  for (const it of s.player.items) {
    const m = modelOf(it);
    if (!m) continue;
    const cost = upkeepMonthly(s, m);
    const short = payFromCard(c, cost, 'living', t('tx.upkeep', { name: it.name }), m.cat === 'yacht' ? 'Марина и экипаж' : 'Страховка, топливо, сервис');
    if (short > 0) s.stats.livingArrears = (s.stats.livingArrears ?? 0) + short;
    s.stats.upkeepPaid = (s.stats.upkeepPaid ?? 0) + cost - short;
  }
  // содержание домов (налог на имущество платится отдельно раз в год)
  for (const p of s.properties) {
    const h = homeOf(p);
    if (!h) continue;
    const cost = upkeepMonthly(s, h);
    const short = payFromCard(c, cost, 'property', t('tx.homeUpkeep', { name: p.name }), 'Обслуживание дома');
    if (short > 0) s.stats.livingArrears = (s.stats.livingArrears ?? 0) + short;
    s.stats.upkeepPaid = (s.stats.upkeepPaid ?? 0) + cost - short;
  }
}

export function itemName(x: ShopItem) {
  return shopTitle(x);
}
