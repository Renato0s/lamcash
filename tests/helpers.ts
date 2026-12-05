import { createGame, type NewGameOpts } from '../src/engine/newGame';
import { applyAction } from '../src/engine/actions';
import type { Action, GameState } from '../src/engine/types';

export function game(seed = 42, o: Partial<NewGameOpts> = {}): GameState {
  return createGame({ name: 'Тест', city: 'million', profile: 'RUB', background: 'office', difficulty: 'realistic', goal: 'million', seed, ...o } as NewGameOpts);
}

/** Выполнить действие и упасть, если движок отказал */
export function must(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.t}: ${r.error}`);
  return r.state;
}

export const card = (s: GameState) => s.accounts.find((a) => a.kind === 'card')!;
