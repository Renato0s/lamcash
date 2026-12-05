import { describe, expect, it } from 'vitest';
import { tick } from '../src/engine/tick';
import { applyAction } from '../src/engine/actions';
import { EVENT } from '../src/config/events';
import { netWorth } from '../src/engine/valuation';
import type { GameState, Tx } from '../src/engine/types';
import { game, card } from './helpers';

/** Прогон: события решаются осторожным вариантом, как у пассивного игрока */
function run(s: GameState, weeks: number, check = true) {
  const txs: Tx[] = [];
  let maxMs = 0;
  let total = 0;
  for (let i = 0; i < weeks && !s.gameOver; i++) {
    for (const ev of [...s.events.active]) {
      const r = applyAction(s, { t: 'eventChoose', iid: ev.iid, choice: EVENT[ev.eventId].cautious });
      if (r.ok) {
        s = r.state;
        txs.push(...r.txs);
      }
    }
    const t0 = performance.now();
    const r = tick(s, { checkInvariants: check });
    const ms = performance.now() - t0;
    total += ms;
    maxMs = Math.max(maxMs, ms);
    s = r.state;
    txs.push(...r.txs);
  }
  return { s, txs, maxMs, avgMs: total / weeks };
}

function hasBadNumber(x: unknown, path = ''): string | null {
  if (typeof x === 'number') return Number.isFinite(x) ? null : path;
  if (Array.isArray(x)) {
    for (let i = 0; i < x.length; i++) {
      const r = hasBadNumber(x[i], path + '[' + i + ']');
      if (r) return r;
    }
    return null;
  }
  if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      const r = hasBadNumber(v, path + '.' + k);
      if (r) return r;
    }
  }
  return null;
}

describe('движок', () => {
  it('детерминизм: одинаковый seed и действия дают одинаковое состояние', () => {
    const a = run(game(7), 156, false).s;
    const b = run(game(7), 156, false).s;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = run(game(8), 156, false).s;
    expect(c.market.index).not.toBe(a.market.index);
  });

  it('tick не мутирует входное состояние', () => {
    const s = game(3);
    const before = JSON.stringify(s);
    tick(s);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('случайность привязана к неделе: действие игрока не меняет рынок', () => {
    let a = game(11);
    let b = game(11);
    b = applyAction(b, { t: 'openBroker' }).state;
    for (let i = 0; i < 30; i++) {
      a = run(a, 1, false).s;
      b = run(b, 1, false).s;
    }
    expect(b.market.index).toBe(a.market.index);
    expect(b.macro.keyRate).toBe(a.macro.keyRate);
  });

  for (const [profile, bg] of [['RUB', 'office'], ['USD', 'student'], ['RUB', 'programmer']] as const) {
    it(`30 лет (${profile}, ${bg}): журнал сходится, без NaN, тик быстрее 50 мс`, () => {
      const s0 = game(2024, { profile, background: bg });
      const { s, txs, maxMs, avgMs } = run(s0, 1560);
      expect(hasBadNumber(s)).toBeNull();
      // каждая операция сбалансирована
      for (const tx of txs) expect(tx.postings.reduce((x, p) => x + p.amt, 0)).toBe(0);
      // сумма проводок по счёту = изменение баланса
      const bal0 = Object.fromEntries(s0.accounts.map((a) => [a.id, a.bal]));
      const sum: Record<string, number> = {};
      for (const tx of txs) for (const p of tx.postings) if (!p.acc.startsWith('ext:')) sum[p.acc] = (sum[p.acc] ?? 0) + p.amt;
      for (const a of s.accounts) expect(a.bal - (bal0[a.id] ?? 0)).toBe(sum[a.id] ?? 0);
      for (const a of s.accounts) expect(Number.isSafeInteger(a.bal)).toBe(true);
      expect(avgMs).toBeLessThan(50);
      expect(maxMs).toBeLessThan(250); // разовые пики на годовых отчётах; средний тик проверен выше
      expect(s.week).toBeGreaterThan(500);
      expect(Number.isFinite(netWorth(s))).toBe(true);
    }, 120_000);
  }

  it('кризисы случаются, но не каждый год', () => {
    const { s } = run(game(99), 1560, false);
    expect(s.crisesDone.length).toBeGreaterThanOrEqual(1);
    expect(s.crisesDone.length).toBeLessThanOrEqual(6);
  }, 120_000);

  it('отчёт недели раскладывает изменение капитала на причины без остатка', () => {
    let s = game(5);
    for (let i = 0; i < 60; i++) {
      for (const ev of [...s.events.active]) s = applyAction(s, { t: 'eventChoose', iid: ev.iid, choice: 0 }).state;
      const r = tick(s);
      const sum = r.report.causes.reduce((x, c) => x + c.amt, 0);
      expect(sum).toBe(r.report.nwEnd - r.report.nwStart);
      s = r.state;
    }
  });

  it('зарплата приходит, расходы списываются', () => {
    let s = game(1);
    const c0 = card(s).bal;
    const { txs } = run(s, 8);
    expect(txs.some((t) => t.kind === 'salary')).toBe(true);
    expect(txs.some((t) => t.kind === 'living')).toBe(true);
    s = run(game(1), 8).s;
    expect(card(s).bal).not.toBe(c0);
  });
});
