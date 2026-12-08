import { describe, expect, it } from 'vitest';
import { game, must } from './helpers';
import { tick } from '../src/engine/tick';
import { applyAction } from '../src/engine/actions';
import { recordIds } from '../src/engine/ctx';
import { netWorth } from '../src/engine/valuation';
import { EVENT } from '../src/config/events';
import {
  forkCandidate, runJob, worldOf, personalOf, eventHint, verdict, activeForks, MAX_ACTIVE, MATURE_MIN, MATURE_MAX,
  type Fork, type ForkCandidate,
} from '../src/engine/forks';
import type { Action, GameState } from '../src/engine/types';

/** Повторяет то, что делает стор: ход игрока → задание веткам, неделя → задание веткам. */
class Sim {
  forks: Fork[] = [];
  constructor(public s: GameState, public auto = false) {}

  act(a: Action, force?: { alt: Action | null }) {
    const prev = this.s;
    const rec = recordIds(() => applyAction(prev, a));
    if (!rec.out.ok) throw new Error(`${a.t}: ${rec.out.error}`);
    let cand: ForkCandidate | null = this.auto ? forkCandidate(prev, a, rec.out.state) : null;
    if (force) cand = { kind: 'asset', real: { key: 'x' }, alt: { key: 'y' }, altAction: force.alt, size: 0 };
    this.forks = runJob(this.forks, {
      t: 'act', world: worldOf(prev), action: a, ids: rec.ids, hint: eventHint(prev, a),
      open: cand ? { cand, personal: personalOf(prev), mainNw: netWorth(rec.out.state) } : undefined,
    });
    this.s = rec.out.state;
    return rec.out.state;
  }

  week() {
    for (const ev of [...this.s.events.active]) this.act({ t: 'eventChoose', iid: ev.iid, choice: EVENT[ev.eventId].cautious });
    const prev = this.s;
    const rec = recordIds(() => tick(prev));
    this.forks = runJob(this.forks, { t: 'tick', world: worldOf(prev), ids: rec.ids, mainNw: rec.out.report.nwEnd });
    this.s = rec.out.state;
  }

  weeks(n: number) {
    for (let i = 0; i < n; i++) this.week();
  }
}

const rich = (s: GameState, rub: number) => must(s, { t: 'dev', cmd: 'money', amt: rub * 100 });
const broker = (s: GameState) => s.accounts.find((a) => a.kind === 'broker')!;
const cardOf = (s: GameState) => s.accounts.find((a) => a.kind === 'card')!;
/** Пополнить брокерский счёт и вернуть приказ на покупку самой дорогой акции на rub рублей */
function buyOrder(sim: Sim, rub: number): Action {
  const br = broker(sim.s);
  sim.act({ t: 'transfer', from: cardOf(sim.s).id, to: br.id, amt: Math.round(rub * 1.01) * 100 });
  const co = bigStock(sim.s);
  return { t: 'buy', acc: br.id, kind: 'stock', ref: co.id, qty: Math.floor((rub * 100) / co.price) };
}
const bigStock = (s: GameState) => [...s.companies].filter((c) => c.status === 'listed' && !c.isPlayer).sort((a, b) => b.price - a.price)[0];

describe('мир не зависит от игрока', () => {
  it('макро, рынок, компании, банки и соперник одинаковы при пассивной и активной игре', () => {
    const passive = new Sim(game(11));
    const active = new Sim(rich(game(11), 30_000_000));
    passive.s = rich(passive.s, 30_000_000); // те же деньги, но лежат без дела
    active.act({ t: 'openBroker' });
    for (let w = 0; w < 160; w++) {
      if (w === 3) {
        active.act(buyOrder(active, 5_000_000));
      }
      if (w === 10) active.act({ t: 'bizOpen', templateId: 'tutoring', legal: 'ip', tax: 'usn6', franchise: false });
      if (w === 20) active.act({ t: 'loanApply', bankId: active.s.banks[0].id, kind: 'consumer', amt: 500_000_00, months: 24 });
      if (w === 40) {
        const h = active.s.holdings[0];
        active.act({ t: 'sell', holdingId: h.id, qty: Math.floor(h.qty / 2) });
      }
      if (w === 60) active.act({ t: 'shopBuy', id: 'kaito' });
      passive.week();
      active.week();
      const wa = worldOf(active.s) as unknown as Record<string, unknown>;
      const wp = worldOf(passive.s) as unknown as Record<string, unknown>;
      for (const k of Object.keys(wa)) expect(JSON.stringify(wa[k]), `неделя ${active.s.week}, ${k}`).toBe(JSON.stringify(wp[k]));
    }
  });
});

describe('развилки', () => {
  it('то же действие у двойника даёт тот же капитал до копейки', () => {
    const sim = new Sim(rich(game(7), 40_000_000));
    sim.act({ t: 'openBroker' });
    sim.weeks(4);
    const a = buyOrder(sim, 10_000_000);
    const co = { id: (a as { ref: string }).ref };
    sim.act(a, { alt: a });
    expect(sim.forks).toHaveLength(1);
    sim.forks[0].matureWeek = sim.s.week + 104; // чтобы ветка прожила весь сценарий
    for (let w = 0; w < 104; w++) {
      if (w === 5) sim.act({ t: 'bizOpen', templateId: 'tutoring', legal: 'ip', tax: 'usn6', franchise: false });
      if (w === 12) {
        const h = sim.s.holdings.find((x) => x.ref === co.id)!; // создан спорным ходом
        sim.act({ t: 'sell', holdingId: h.id, qty: Math.floor(h.qty / 3) });
      }
      if (w === 15) sim.act({ t: 'loanApply', bankId: sim.s.banks[0].id, kind: 'consumer', amt: 300_000_00, months: 12 });
      if (w === 30) sim.act({ t: 'shopBuy', id: 'kaito' });
      if (w === 50) sim.act({ t: 'sellItem', id: sim.s.player.items.find((x) => x.model === 'kaito')!.id });
      sim.week();
      const f = sim.forks[0];
      const [wk, main, branch] = f.pts[f.pts.length - 1];
      expect(wk).toBe(sim.s.week);
      expect(branch, `неделя ${wk}`).toBe(main);
    }
    const f = sim.forks[0];
    expect(f.skipped).toBe(0);
    expect(f.replayed).toBeGreaterThan(4);
    expect(f.status).toBe('ripe');
    expect(f.result!.verdict).toBe('same');
    expect(f.result!.diff).toBe(0);
  });

  it('альтернатива «не покупать»: ветка расходится, ход по чужому объекту пропускается, развилка созревает', () => {
    const sim = new Sim(rich(game(5), 20_000_000), true);
    sim.act({ t: 'openBroker' });
    sim.weeks(2);
    const co = bigStock(sim.s);
    sim.act(buyOrder(sim, 12_000_000));
    expect(sim.forks).toHaveLength(1);
    const f0 = sim.forks[0];
    expect(f0.kind).toBe('asset');
    expect(f0.real.key).toBe('fork.buy');
    expect(f0.alt.key).toBe('fork.noBuy');
    expect(f0.matureWeek - f0.week).toBeGreaterThanOrEqual(MATURE_MIN);
    expect(f0.matureWeek - f0.week).toBeLessThanOrEqual(MATURE_MAX);
    sim.weeks(3);
    const h = sim.s.holdings.find((x) => x.ref === co.id)!;
    sim.act({ t: 'sell', holdingId: h.id, qty: 1 });
    expect(sim.forks[0].skipped).toBe(1);
    sim.weeks(MATURE_MAX + 2);
    const f = sim.forks[0];
    expect(f.status).toBe('ripe');
    expect(f.branch).toBeNull();
    expect(f.result).not.toBeNull();
    expect(f.result!.week).toBe(f.matureWeek);
    expect(f.pts.length).toBe(f.matureWeek - f.week + 1);
    // капитал игрока в итогах совпадает с настоящим капиталом на той неделе
    const hist = sim.s.history.find((x) => x.w === f.matureWeek);
    if (hist) expect(f.result!.main).toBe(hist.nw);
  });

  it('развилками становятся крупные решения, мелкие — нет; активных не больше трёх', () => {
    const sim = new Sim(rich(game(3), 120_000_000), true);
    sim.act({ t: 'openBroker' });
    sim.act(buyOrder(sim, 20_000));
    expect(sim.forks).toHaveLength(0);
    sim.act({ t: 'bizOpen', templateId: 'tutoring', legal: 'ip', tax: 'usn6', franchise: false });
    expect(sim.forks.map((f) => f.kind)).toEqual(['business']);
    sim.act({ t: 'loanApply', bankId: sim.s.banks[0].id, kind: 'consumer', amt: 400_000_00, months: 60 });
    sim.act(buyOrder(sim, 20_000_000));
    sim.act({ t: 'shopBuy', id: 'cavallo' });
    expect(activeForks(sim.forks)).toHaveLength(MAX_ACTIVE);
    expect(sim.forks.map((f) => f.kind)).toEqual(['business', 'loan', 'asset']);
  });

  it('итог раскрывается в обе стороны, меньше 5% — «почти без разницы»', () => {
    expect(verdict(10, 1_200_000, 1_000_000).verdict).toBe('better');
    expect(verdict(10, 1_000_000, 1_200_000).verdict).toBe('worse');
    expect(verdict(10, 1_000_000, 1_030_000).verdict).toBe('same');
    expect(verdict(10, -500_000, 2_000_000).verdict).toBe('worse');
    // на живой игре: в разных сидах двойник оказывается и впереди, и позади
    const seen = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = new Sim(rich(game(seed), 10_000_000), true);
      sim.act({ t: 'openBroker' });
      sim.act(buyOrder(sim, 8_000_000));
      sim.weeks(MATURE_MAX + 1);
      seen.add(sim.forks[0].result!.verdict);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('неделя с тремя ветками считается быстрее 50 мс', () => {
    const sim = new Sim(rich(game(9), 50_000_000), true);
    sim.act({ t: 'openBroker' });
    sim.weeks(200);
    sim.act({ t: 'bizOpen', templateId: 'tutoring', legal: 'ip', tax: 'usn6', franchise: false });
    sim.act({ t: 'loanApply', bankId: sim.s.banks[0].id, kind: 'consumer', amt: 1_000_000_00, months: 36 });
    sim.act(buyOrder(sim, 20_000_000));
    expect(activeForks(sim.forks)).toHaveLength(3);
    sim.weeks(3); // прогрев
    const t0 = performance.now();
    const N = 20;
    sim.weeks(N);
    const per = (performance.now() - t0) / N;
    expect(per).toBeLessThan(50);
    // в сейве ветка занимает килобайты, а не сотни килобайт
    const size = JSON.stringify(sim.forks).length;
    expect(size / 3).toBeLessThan(80_000);
  });
});

describe('развилки: очередь и сохранение', () => {
  it('очередь без воркера считает то же, что и движок; старый сейв открывается без развилок', async () => {
    const { ForkRunner } = await import('../src/store/forkRunner');
    const { makeSave, parseSave } = await import('../src/persistence/save');
    const runner = new ForkRunner(false);
    const sim = new Sim(rich(game(21), 20_000_000), true);
    sim.act({ t: 'openBroker' });
    // те же ходы прогоняем через очередь, как это делает стор
    let s = sim.s;
    runner.reset([]);
    const step = (a: Action | null) => {
      const prev = s;
      if (a) {
        const rec = recordIds(() => applyAction(prev, a));
        if (!rec.out.ok) throw new Error(rec.out.error);
        const cand = forkCandidate(prev, a, rec.out.state);
        if (cand || runner.wanted) runner.push({ t: 'act', world: worldOf(prev), action: a, ids: rec.ids, hint: eventHint(prev, a), open: cand ? { cand, personal: personalOf(prev), mainNw: netWorth(rec.out.state) } : undefined });
        s = rec.out.state;
      } else {
        for (const ev of [...s.events.active]) step({ t: 'eventChoose', iid: ev.iid, choice: EVENT[ev.eventId].cautious });
        const p2 = s;
        const rec = recordIds(() => tick(p2));
        if (runner.wanted) runner.push({ t: 'tick', world: worldOf(p2), ids: rec.ids, mainNw: rec.out.report.nwEnd });
        s = rec.out.state;
      }
    };
    expect(runner.wanted).toBe(false);
    const br = broker(s);
    step({ t: 'transfer', from: cardOf(s).id, to: br.id, amt: 9_000_000_00 });
    const co = bigStock(s);
    step({ t: 'buy', acc: br.id, kind: 'stock', ref: co.id, qty: Math.floor(8_900_000_00 / co.price) });
    expect(runner.wanted).toBe(true);
    for (let i = 0; i < 30; i++) step(null);
    const f = runner.forks.find((x) => x.kind === 'asset')!; // крупные события по дороге тоже становятся развилками
    expect(f.week).toBe(0);
    expect(f.pts.length).toBe(31);

    const file = makeSave(s, [], 'тест', runner.forks);
    const back = parseSave(JSON.stringify(file));
    expect(back.forks).toEqual(JSON.parse(JSON.stringify(runner.forks)));
    // сейв до развилок: поля forks нет вовсе
    const old = JSON.parse(JSON.stringify(file));
    delete old.forks;
    expect(parseSave(JSON.stringify(old)).forks).toEqual([]);
  });
});
