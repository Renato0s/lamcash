import { describe, expect, it } from 'vitest';
import { tick } from '../src/engine/tick';
import { launchForecast, planEconomics } from '../src/engine/business';
import { TEMPLATES, TEMPLATE } from '../src/config/businesses';
import { game, must, card } from './helpers';

describe('бизнес', () => {
  it('план и прогноз запуска считаются для всех шаблонов без NaN', () => {
    const s = game(3);
    for (const T of TEMPLATES) {
      const f = launchForecast(s, T, false);
      expect(Number.isFinite(planEconomics(s, T).profit), T.id).toBe(true);
      expect(Number.isFinite(f.reserveNeeded), T.id).toBe(true);
      expect(f.months.every(Number.isFinite), T.id).toBe(true);
    }
  });

  it('клиентский бизнес стартует с минимальным штатом и нанимает по мере роста базы', () => {
    let s = game(5, { background: 'seller' });
    s = must(s, { t: 'dev', cmd: 'money', amt: 500_000_000 });
    s = must(s, { t: 'bizOpen', templateId: 'tutoring', legal: 'ip', tax: 'usn6', franchise: false });
    const n0 = s.businesses[0].staff.length;
    expect(n0).toBeLessThan(TEMPLATE.tutoring.staff[0].n);
    expect(n0).toBeGreaterThanOrEqual(1);
    // хозяин докладывает деньги, чтобы точка не умерла от кассового разрыва
    for (let w = 0; w < 52 * 2; w++) {
      const b = s.businesses[0];
      const a = s.accounts.find((x) => x.id === b.acc)!;
      if (b.stage !== 'closed' && a.bal < 0 && card(s).bal > -a.bal) s = must(s, { t: 'bizTransfer', id: b.id, amt: -a.bal + 100_000, dir: 'in' });
      s = tick(s).state;
    }
    const b = s.businesses[0];
    expect(b.staff.length).toBeLessThanOrEqual(TEMPLATE.tutoring.staff[0].n);
    // штат соответствует базе: не больше, чем нужно под клиентов (+1 на запас)
    expect(b.staff.length).toBeLessThanOrEqual(Math.ceil(b.customers / (TEMPLATE.tutoring.capacityPerStaff * 0.85)) + 1);
  });

  it('аренда при продлении договора привязана к рынку, а не растёт бесконечно', () => {
    let s = game(8, { background: 'seller' });
    s = must(s, { t: 'dev', cmd: 'money', amt: 2_000_000_000 });
    s = must(s, { t: 'bizOpen', templateId: 'barber', legal: 'ip', tax: 'usn6', franchise: false });
    const rent0 = s.businesses[0].rent / s.macro.cpi;
    for (let w = 0; w < 52 * 10; w++) {
      const b = s.businesses[0];
      const a = s.accounts.find((x) => x.id === b.acc)!;
      if (b.stage !== 'closed' && a.bal < 0) s = must(s, { t: 'bizTransfer', id: b.id, amt: -a.bal + 100_000, dir: 'in' });
      s = tick(s).state;
    }
    const real = s.businesses[0].rent / s.macro.cpi;
    // в реальном выражении — в пределах наценки арендодателя и лага годовой индексации
    expect(real / rent0).toBeLessThan(1.35);
  });

  it('выпускник-студент находит работу младшим специалистом, а не подработку', () => {
    let s = game(11, { background: 'student' });
    s = must(s, { t: 'jobQuit' });
    while (!s.stats.graduated) s = tick(s).state;
    s = must(s, { t: 'jobSearch', fte: 1 });
    for (let w = 0; w < 30 && !s.player.job; w++) s = tick(s).state;
    expect(s.player.job?.title).toBe('Младший специалист');
  });
});
