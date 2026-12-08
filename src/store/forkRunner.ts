import { runJob, activeForks, type Fork, type ForkJob } from '../engine/forks';

/**
 * Очередь заданий для веток. В браузере задания уходят в Web Worker пачками, по одной пачке
 * за раз; в тестах и там, где воркера нет, считаются сразу. Если вкладку закрыли посреди
 * расчёта, в сохранение попадёт последнее готовое состояние: ветка отстанет на неделю.
 */
export class ForkRunner {
  forks: Fork[] = [];
  private worker: Worker | null = null;
  private queue: ForkJob[] = [];
  private busy = false;
  private gen = 0;
  /** Есть ли смысл гонять мир в воркер: активная ветка или только что открытая */
  private live = false;
  onChange: (forks: Fork[]) => void = () => {};

  constructor(useWorker = typeof Worker !== 'undefined') {
    if (useWorker) {
      try {
        this.worker = new Worker(new URL('../engine/forks.worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<{ gen: number; forks: Fork[]; error: string | null }>) => {
          this.busy = false;
          if (e.data.gen === this.gen) {
            if (e.data.error) console.warn('forks:', e.data.error);
            this.set(e.data.forks);
          }
          this.flush();
        };
        this.worker.onerror = () => {
          // воркер не поднялся (старый браузер, CSP): считаем в основном потоке
          this.worker = null;
          this.busy = false;
          this.flush();
        };
      } catch {
        this.worker = null;
      }
    }
  }

  get wanted() {
    return this.live;
  }

  reset(forks: Fork[]) {
    this.gen++;
    this.queue = [{ t: 'reset', forks }];
    this.set(forks);
    this.flush();
  }

  push(job: ForkJob) {
    if (job.t === 'act' && job.open) this.live = true;
    if (!this.live) return;
    this.queue.push(job);
    this.flush();
  }

  private set(forks: Fork[]) {
    this.forks = forks;
    this.live = activeForks(forks).length > 0 || this.queue.some((j) => j.t === 'act' && j.open);
    this.onChange(forks);
  }

  private flush() {
    if (!this.queue.length || this.busy) return;
    const jobs = this.queue;
    this.queue = [];
    if (this.worker) {
      this.busy = true;
      this.worker.postMessage({ gen: this.gen, jobs });
      return;
    }
    let f = this.forks;
    for (const j of jobs) {
      try {
        f = runJob(f, j);
      } catch (err) {
        console.warn('forks:', err);
      }
    }
    this.set(f);
  }
}
