import type { Ctx } from './ctx';
import { flow, news, t, card, newId } from './ctx';
import { rng } from './rng';
import type { GameState, Money, Property, PropertyOffer } from './types';
import { PROFILES, loc } from '../config/profiles';
import { isMonthStart, isYearStart } from './calendar';
import { closeLoan } from './banking';
import { unlocked } from './valuation';
import { SHOP_ITEM } from '../config/shop';
import { shopPrice } from './shop';

/** Недвижимость: дорожает на инфляцию плюс небольшой реальный рост, низкая ликвидность. */

const PPM2: Record<Property['district'], number> = { outskirts: 105_000, midtown: 145_000, center: 230_000 };
const KIND: Record<Property['kind'], { label: string; area: [number, number]; mult: number; yieldG: number; commercial: boolean }> = {
  studio: { label: 'Студия', area: [22, 30], mult: 1.1, yieldG: 0.065, commercial: false },
  r1: { label: '1-комнатная', area: [34, 42], mult: 1, yieldG: 0.06, commercial: false },
  r2: { label: '2-комнатная', area: [50, 64], mult: 0.95, yieldG: 0.052, commercial: false },
  retail: { label: 'Стрит-ритейл', area: [40, 90], mult: 1.25, yieldG: 0.095, commercial: true },
  warehouse: { label: 'Склад', area: [200, 500], mult: 0.35, yieldG: 0.11, commercial: true },
  home: { label: 'Дом', area: [80, 2400], mult: 1, yieldG: 0.04, commercial: false },
};
export const DISTRICT: Record<Property['district'], string> = { outskirts: 'Спальный район', midtown: 'Ближе к центру', center: 'Центр' };
export const PROP_KIND = KIND;

export function ppm2(s: GameState, district: Property['district'], kind: Property['kind']): Money {
  const P = PROFILES[s.profile];
  return Math.round(loc(P, PPM2[district]) * KIND[kind].mult * P.city[s.player.city].rent * s.macro.housingIndex);
}

export function propValue(s: GameState, p: { district: Property['district']; kind: Property['kind']; area: number; homeId?: string }): Money {
  if (p.kind === 'home' && p.homeId && SHOP_ITEM[p.homeId]) return shopPrice(s, SHOP_ITEM[p.homeId]);
  return ppm2(s, p.district, p.kind) * p.area;
}

export function marketRent(s: GameState, p: Property): Money {
  const h = p.kind === 'home' && p.homeId ? SHOP_ITEM[p.homeId] : undefined;
  if (h) return Math.round((propValue(s, p) * (h.yieldG ?? 0.04)) / 12);
  const y = KIND[p.kind].yieldG * (p.district === 'outskirts' ? 1.08 : p.district === 'center' ? 0.9 : 1);
  return Math.round((propValue(s, p) * y) / 12);
}

export function stepRealEstate(c: Ctx) {
  const s = c.s;
  const r = rng(s.seed, s.week, 'realestate');
  const crisis = s.macro.hidden.phase === 'crisis';
  for (const p of s.properties) {
    p.value = propValue(s, p);
    const pr = rng(s.seed, s.week, 'prop', p.id);
    if (p.living || p.businessId) continue;
    if (!p.tenant && !p.sale) {
      const chance = KIND[p.kind].commercial ? (crisis ? 0.06 : 0.18) : crisis ? 0.18 : 0.3;
      if (pr.chance(chance)) {
        p.tenant = { rent: marketRent(s, p), until: s.week + 52, reliability: pr.range(0.85, 1) };
        p.vacantSince = null;
        news(c, 'player', 'news.tenantFound', { name: p.name }, p.id);
      }
    } else if (p.tenant) {
      if (s.week >= p.tenant.until) {
        if (pr.chance(0.6)) p.tenant = { ...p.tenant, rent: marketRent(s, p), until: s.week + 52 };
        else {
          p.tenant = null;
          p.vacantSince = s.week;
        }
      } else if (KIND[p.kind].commercial && crisis && pr.chance(0.03)) {
        p.tenant = null;
        p.vacantSince = s.week;
        news(c, 'player', 'news.tenantLeft', { name: p.name }, p.id);
      }
    }
    if (isMonthStart(s.week) && p.tenant) {
      const net = Math.round(p.tenant.rent * 0.95);
      flow(c, card(s).id, net, 'rent', t('tx.rentIncome', { name: p.name }), 'Арендатор', p.id);
      s.stats.rentIncome = (s.stats.rentIncome ?? 0) + net;
    }
    if (p.sale) {
      const sold = p.sale.urgent || pr.chance(1 / 14) || s.week >= p.sale.until;
      if (sold) sellProperty(c, p, p.sale.urgent ? Math.round(p.value * pr.range(0.75, 0.9)) : Math.round(p.value * pr.range(0.95, 1.02)));
    }
  }
  if (isYearStart(s.week)) {
    for (const p of s.properties) {
      const tax = Math.round(p.value * 0.002);
      flow(c, card(s).id, -tax, 'tax', t('tx.propertyTax', { name: p.name }), 'Налоговая', p.id);
      s.player.year.taxesPaid += tax;
    }
  }
  // предложения
  s.propertyOffers = s.propertyOffers.filter((o) => o.expires > s.week);
  if (s.week % 4 === 0) {
    const kinds: Property['kind'][] = unlocked(s, 'commercial') ? ['studio', 'r1', 'r2', 'retail', 'warehouse'] : ['studio', 'r1', 'r2', 'retail'];
    while (s.propertyOffers.length < 6) {
      const kind = r.pick(kinds);
      const district = r.pick(['outskirts', 'midtown', 'center'] as const);
      const area = r.int(KIND[kind].area[0], KIND[kind].area[1]);
      const o: PropertyOffer = { id: newId(s, 'po'), kind, district, area, price: Math.round(propValue(s, { kind, district, area }) * r.range(0.93, 1.07)), expires: s.week + r.int(4, 10) };
      s.propertyOffers.push(o);
    }
  }
}

export function sellProperty(c: Ctx, p: Property, price: Money) {
  const s = c.s;
  const fee = Math.round(price * 0.02);
  flow(c, card(s).id, price, 'trade', t('tx.propSold', { name: p.name }), 'Покупатель', p.id);
  flow(c, card(s).id, -fee, 'fee', t('tx.propSaleFee', { name: p.name }), 'Риелтор', p.id);
  const gain = price - fee - p.bought;
  const held = s.week - (s.stats['propBought_' + p.id] ?? 0);
  if (gain > 0 && held < 52 * 5 && !p.living) {
    const tax = Math.round(gain * PROFILES[s.profile].capGainsTax);
    flow(c, card(s).id, -tax, 'tax', t('tx.propGainTax', { name: p.name }), 'Налоговая', p.id);
    s.player.year.taxesPaid += tax;
  }
  if (p.mortgageId) {
    const l = s.loans.find((x) => x.id === p.mortgageId);
    if (l && !l.closed) {
      const pay = l.balance + l.accrued;
      flow(c, card(s).id, -pay, 'loan', t('tx.mortgagePayoff'), '', l.id);
      closeLoan(c, l);
    }
  }
  if (p.living) s.player.ownsHome = s.properties.some((x) => x !== p && x.living);
  s.properties = s.properties.filter((x) => x !== p);
  news(c, 'player', 'news.propSold', { name: p.name }, p.id);
}

export function propName(o: { kind: Property['kind']; district: Property['district']; area: number }) {
  return `${KIND[o.kind].label}, ${o.area} м², ${DISTRICT[o.district].toLowerCase()}`;
}
