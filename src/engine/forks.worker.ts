/// <reference lib="webworker" />
import { runJob, type Fork, type ForkJob } from './forks';

/** Ветки «параллельного тебя» считаются здесь, чтобы ход в основной игре не ждал их. */
let forks: Fork[] = [];

self.onmessage = (e: MessageEvent<{ gen: number; jobs: ForkJob[] }>) => {
  const { gen, jobs } = e.data;
  let error: string | null = null;
  for (const j of jobs) {
    try {
      forks = runJob(forks, j);
    } catch (err) {
      // сломанная ветка не должна ронять игру: замораживаем её на последней неделе
      error = String((err as Error)?.message ?? err);
    }
  }
  (self as unknown as Worker).postMessage({ gen, forks, error });
};
