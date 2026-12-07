import type { GameState, Money, ProfileId, T } from '../engine/types';
import { RU } from './ru';
import { dateOf } from '../engine/calendar';

const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pr = new Intl.PluralRules('ru-RU');

export const curSign = (p: ProfileId) => (p === 'RUB' ? '₽' : '$');

/** Деньги из минорных единиц. compact: 1,2 млн */
export function money(m: Money, p: ProfileId, o: { compact?: boolean; sign?: boolean; cents?: boolean } = {}): string {
  const v = m / 100;
  const neg = v < 0;
  const a = Math.abs(v);
  let body: string;
  if (o.compact && a >= 1e9) body = nf2.format(a / 1e9).replace(/,00$/, '') + ' млрд';
  else if (o.compact && a >= 1e6) body = nf2.format(a / 1e6).replace(/,00$/, '') + ' млн';
  else if (o.cents || (a < 100 && a % 1 !== 0)) body = nf2.format(a);
  else body = nf0.format(Math.round(a));
  const sign = neg ? '−' : o.sign && v > 0 ? '+' : '';
  return p === 'USD' ? `${sign}$${body}` : `${sign}${body} ₽`;
}

/** Целые единицы валюты (параметры текстов) */
export function moneyMajor(v: number, p: ProfileId): string {
  return money(Math.round(v * 100), p);
}

export function pct(x: number, digits = 1, sign = false): string {
  const s = (x * 100).toFixed(digits).replace('.', ',');
  return (sign && x > 0 ? '+' : '') + s.replace('-', '−') + '%';
}

export function num(x: number, d = 0): string {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d, minimumFractionDigits: d }).format(x);
}

export function plural(n: number, one: string, few: string, many: string): string {
  const r = pr.select(n);
  return r === 'one' ? one : r === 'few' ? few : many;
}

export function weeks(n: number): string {
  return `${n} ${plural(n, 'неделя', 'недели', 'недель')}`;
}

const MONEY_KEYS = new Set(['amt', 'price', 'payment', 'reserve', 'cash', 'fee', 'value', 'salary', 'cost', 'lost', 'monthly']);

const KIND_RU: Record<string, string> = {
  consumer: 'потребительский', card: 'кредитная карта', mortgage: 'ипотека', business: 'бизнес', micro: 'микрозайм',
  stock: 'акции', bond: 'облигации', fund: 'фонд', gold: 'золото', crypto: 'криптовалюта', p2p: 'P2P-займ', venture: 'венчур',
};

export function tr(x: T | string, p: ProfileId = 'RUB'): string {
  if (typeof x === 'string') return x;
  let tpl = RU[x.key];
  if (tpl === undefined) {
    if (import.meta.env?.DEV) console.warn('i18n: missing key', x.key);
    tpl = x.key;
  }
  const params = x.p ?? {};
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = params[k];
    if (v === undefined) return '';
    if (typeof v === 'number' && MONEY_KEYS.has(k)) return moneyMajor(v, p);
    if (typeof v === 'string' && RU[v] !== undefined) return tr({ key: v, p: params }, p);
    if (k === 'kind' && typeof v === 'string' && KIND_RU[v]) return KIND_RU[v];
    return String(v);
  });
}

/** Подстановка параметров события: числа — деньги в минорных единицах */
export function fillEvent(text: string, params: Record<string, string | number>, p: ProfileId): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = params[k];
    if (v === undefined) return '';
    if (typeof v === 'number') return k === 'pct' || k === 'n' ? String(v) : money(v, p);
    return v;
  });
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_N = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
export function dateStr(week: number): string {
  const d = dateOf(week);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function monthStr(week: number): string {
  const d = dateOf(week);
  return `${MONTHS_N[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function shortDate(week: number): string {
  const d = dateOf(week);
  return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCFullYear()).slice(2)}`;
}

export function profileOf(s: GameState): ProfileId {
  return s.profile;
}
