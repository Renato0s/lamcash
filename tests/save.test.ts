import { describe, expect, it } from 'vitest';
import { makeSave, parseSave } from '../src/persistence/save';
import { tick } from '../src/engine/tick';
import { game } from './helpers';

describe('сохранения', () => {
  it('экспорт → импорт возвращает то же состояние', () => {
    let s = game(77);
    for (let i = 0; i < 20; i++) {
      s.events.active = [];
      s = tick(s).state;
    }
    const f = makeSave(s, [], 'тест');
    const back = parseSave(JSON.stringify(f));
    expect(back.state).toEqual(s);
    // и игра продолжается одинаково
    s.events.active = [];
    back.state.events.active = [];
    expect(tick(back.state).state).toEqual(tick(s).state);
  });

  it('мусор не загружается', () => {
    expect(() => parseSave('не json')).toThrow();
    expect(() => parseSave('{"app":"other"}')).toThrow();
    expect(() => parseSave(JSON.stringify({ app: 'lamcash', version: 1, state: { week: 'x' } }))).toThrow();
  });
});
