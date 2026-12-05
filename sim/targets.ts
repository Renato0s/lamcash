/**
 * Коридоры баланса. Числа — медианы реального капитала (в ценах старта) по набору seed.
 * Логика: деньги под матрасом проигрывают инфляции, вклад её примерно отбивает,
 * индекс на 30 годах лучше вклада, бизнес даёт самый высокий потолок и самый большой разброс,
 * долги и азарт — худшие стратегии в медиане.
 */
import type { BotId } from './bots';

export interface Stat { med10: number; med30: number; p10: number; p90: number; bankrupt: number; mdd: number }
export type Stats = Record<BotId, Stat>;

export interface Check { name: string; ok: boolean; detail: string }

const r = (x: number) => Math.round(x).toLocaleString('ru-RU');

export function checkTargets(st: Stats, bg: Record<string, { indexer: number; entrepreneur: number }>, win: Record<string, number> = {}): Check[] {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  add('Вклад обгоняет наличные за 10 лет', st.depositor.med10 > st.cash.med10 * 1.05, `${r(st.depositor.med10)} vs ${r(st.cash.med10)}`);
  add('Индекс обгоняет вклад за 30 лет', st.indexer.med30 > st.depositor.med30, `${r(st.indexer.med30)} vs ${r(st.depositor.med30)}`);
  add('Индекс рискованнее вклада (просадка)', st.indexer.mdd > st.depositor.mdd, `${(st.indexer.mdd * 100).toFixed(0)}% vs ${(st.depositor.mdd * 100).toFixed(0)}%`);
  add('Бизнес: потолок (p90) не ниже пассивного индекса (±10%)', st.entrepreneur.p90 >= st.indexer.p90 * 0.9, `${r(st.entrepreneur.p90)} vs индекс ${r(st.indexer.p90)}`);
  add('Бизнес: медиана не хуже 0,7× индекса', st.entrepreneur.med30 > st.indexer.med30 * 0.7, `${r(st.entrepreneur.med30)} vs ${r(st.indexer.med30)}`);
  add('Бизнес: разброс шире индекса (p90/p10)', st.entrepreneur.p90 / Math.max(1, st.entrepreneur.p10) > st.indexer.p90 / Math.max(1, st.indexer.p10), `${(st.entrepreneur.p90 / Math.max(1, st.entrepreneur.p10)).toFixed(1)} vs ${(st.indexer.p90 / Math.max(1, st.indexer.p10)).toFixed(1)}`);
  add('Бизнес: медиана не выше 2,5× индекса (не «кнопка бабло»)', st.entrepreneur.med30 < st.indexer.med30 * 2.5, `${r(st.entrepreneur.med30)} vs ${r(st.indexer.med30)}`);
  add('Бизнес: худший дециль ниже медианы индекса (риск реален)', st.entrepreneur.p10 < st.indexer.med30, `${r(st.entrepreneur.p10)} vs ${r(st.indexer.med30)}`);
  add('Азарт: медиана хуже индекса', st.gambler.med30 < st.indexer.med30, `${r(st.gambler.med30)} vs ${r(st.indexer.med30)}`);
  add('Азарт: самая глубокая просадка', st.gambler.mdd >= Math.max(st.indexer.mdd, st.depositor.mdd, st.value.mdd), `${(st.gambler.mdd * 100).toFixed(0)}%`);
  add('Должник: худшая медиана', st.debtor.med30 <= Math.min(st.cash.med30, st.depositor.med30, st.indexer.med30), `${r(st.debtor.med30)}`);
  add('Должник: банкротится чаще остальных', st.debtor.bankrupt >= Math.max(st.indexer.bankrupt, st.depositor.bankrupt), `${(st.debtor.bankrupt * 100).toFixed(0)}%`);
  add('Стоимостной инвестор: 0,5–2,5× индекса (премия стоимости, не эксплойт)', st.value.med30 > st.indexer.med30 * 0.5 && st.value.med30 < st.indexer.med30 * 2.5, `${r(st.value.med30)} vs ${r(st.indexer.med30)}`);
  add('Пассивный вкладчик не банкротится', st.depositor.bankrupt === 0, `${(st.depositor.bankrupt * 100).toFixed(0)}%`);
  // критерий приёмки ТЗ: ни одна стратегия не выигрывает всегда
  const top = Object.entries(win).sort((a, b) => b[1] - a[1])[0];
  if (top) add('Ни один бот не обгоняет индекс в 90% партий', top[1] < 0.9, Object.entries(win).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(', '));
  // выравнивание стартов: медианы по предысториям в пределах ±30% от среднего
  for (const bot of ['indexer', 'entrepreneur'] as const) {
    const vals = Object.values(bg).map((v) => v[bot]);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const worst = Math.max(...vals.map((v) => Math.abs(v / mean - 1)));
    add(`Старты выровнены (${bot}): отклонение ≤ 30%`, worst <= 0.3, Object.entries(bg).map(([k, v]) => `${k} ${r(v[bot])}`).join(', ') + ` · max ${(worst * 100).toFixed(0)}%`);
  }
  return out;
}
