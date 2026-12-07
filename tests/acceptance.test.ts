/**
 * Критерии приёмки из раздела 23 ТЗ, которые проверяются движком без интерфейса.
 */
import { describe, expect, it } from 'vitest';
import { tick } from '../src/engine/tick';
import { applyAction } from '../src/engine/actions';
import { makeSave, parseSave } from '../src/persistence/save';
import { EVENT } from '../src/config/events';
import type { GameState, StopReason, Tx } from '../src/engine/types';
import { game } from './helpers';

// те же остановки, что у режима «до события» в сторе
const HARD: StopReason[] = ['majorEvent', 'marginCall', 'overdue', 'cashShortfall', 'cashGapForecast', 'milestone', 'yearEnd', 'bankruptcy', 'gameOver', 'crisis'];

/** Пассивная партия «до события»: считаем нажатия = запуски автохода + выборы в событиях */
function playUntilEvents(seed: number, years: number) {
  let s = game(seed);
  let presses = 1;
  const ledger: Tx[] = [];
  for (let w = 0; w < years * 52 && !s.gameOver; w++) {
    let chose = false;
    for (const ev of [...s.events.active]) {
      const r = applyAction(s, { t: 'eventChoose', iid: ev.iid, choice: EVENT[ev.eventId].cautious });
      if (r.ok) { s = r.state; ledger.push(...r.txs); chose = true; }
    }
    if (chose) presses += 1;
    const r = tick(s);
    s = r.state;
    ledger.push(...r.txs);
    if (r.report.stops.some((x) => HARD.includes(x)) || s.events.active.length) presses += 1;
  }
  return { s, presses, ledger };
}

function spearman(a: number[], b: number[]) {
  const rank = (x: number[]) => {
    const idx = x.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]);
    const r = new Array<number>(x.length);
    idx.forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  const d2 = ra.reduce((acc, v, i) => acc + (v - rb[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}

describe('приёмка', () => {
  it('хотя бы один кризис за первые 8 игровых лет (20 seed)', () => {
    for (let seed = 1; seed <= 20; seed++) {
      let s = game(seed * 31);
      let had = false;
      for (let w = 0; w < 52 * 8 && !had; w++) {
        s.events.active = [];
        s = tick(s).state;
        had = !!s.crisis || s.crisesDone.length > 0;
      }
      expect(had, `seed ${seed * 31}`).toBe(true);
    }
  }, 120_000);

  it('в неделю отчёта цена движется в сторону сюрприза прибыли (Спирмен > 0,5)', () => {
    let s = game(2024);
    const sur: number[] = [];
    const ret: number[] = [];
    for (let w = 0; w < 52 * 6; w++) {
      s.events.active = [];
      const before = new Map(s.companies.map((c) => [c.id, c.reports.length]));
      s = tick(s).state;
      for (const c of s.companies) {
        if (c.status !== 'listed' || c.reports.length === before.get(c.id)) continue;
        const rp = c.reports[c.reports.length - 1];
        sur.push((rp.net - rp.consensus) / Math.max(Math.abs(rp.consensus), 1));
        ret.push(c.price / c.prevPrice - 1);
      }
    }
    expect(sur.length).toBeGreaterThan(100);
    console.log(`Спирмен сюрприз→цена: ${spearman(sur, ret).toFixed(2)} на ${sur.length} отчётах`);
    expect(spearman(sur, ret)).toBeGreaterThan(0.5);
  }, 120_000);

  it('30 лет «до события»: меньше 300 нажатий, сейв меньше 5 МБ, перезагрузка не меняет исход', () => {
    const { s, presses, ledger } = playUntilEvents(9001, 30);
    console.log(`нажатий за 30 лет: ${presses}`);
    expect(presses).toBeLessThan(300);
    const text = JSON.stringify(makeSave(s, ledger, 'тест'));
    console.log(`сейв 30 лет: ${(text.length / 1024 / 1024).toFixed(2)} МБ`);
    expect(text.length).toBeLessThan(5 * 1024 * 1024);
    // загрузка из файла и продолжение дают ту же неделю, что и без сохранения
    const back = parseSave(text).state as GameState;
    const a = tick(s).state;
    const b = tick(back).state;
    expect(b.week).toBe(a.week);
    expect(b.events.active.map((e) => e.eventId)).toEqual(a.events.active.map((e) => e.eventId));
    expect(b.accounts.map((x) => x.bal)).toEqual(a.accounts.map((x) => x.bal));
  }, 120_000);

  it('старый сейв версии 1 мигрирует и играется', () => {
    let s = game(5);
    for (let i = 0; i < 10; i++) { s.events.active = []; s = tick(s).state; }
    const f = makeSave(s, [], 'старый') as unknown as { version: number; state: Record<string, any> };
    f.version = 1;
    f.state.version = 1;
    delete f.state.market.valueRet;
    for (const c of f.state.companies) { delete c.pl.style; delete c.plPrev.style; }
    delete f.state.player.career;
    delete f.state.player.dream;
    const back = parseSave(JSON.stringify(f)).state as GameState;
    expect(back.version).toBe(3);
    const next = tick(back).state;
    expect(next.companies.every((c) => Number.isFinite(c.price) && c.price > 0)).toBe(true);
    expect(next.player.career.rank).toBe(0);
    expect(next.player.dream).toBeNull();
  });

  it('инфляция заметно съедает деньги на карте за 5 лет', () => {
    let s = game(12);
    for (let w = 0; w < 52 * 5; w++) { s.events.active = []; s = tick(s).state; }
    // 150 000 пятилетней давности в сегодняшних ценах стоят заметно меньше
    console.log(`150 000 через 5 лет стоят как ${Math.round(150000 / s.macro.cpi)}`);
    expect(1 / s.macro.cpi).toBeLessThan(0.85);
  });
});
