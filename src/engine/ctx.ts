import type { GameState, Posting, StopReason, T, Tx, TxKind, Id, Money, NewsItem, Account } from './types';

/** Контекст изменения состояния: копит операции журнала и причины остановки автохода. */
export interface Ctx {
  s: GameState;
  txs: Tx[];
  stops: Set<StopReason>;
  milestones: T[];
  reval: Map<string, number>;
}

export function makeCtx(s: GameState): Ctx {
  return { s, txs: [], stops: new Set(), milestones: [], reval: new Map() };
}

/** Журнал созданных id: включается только на время расчёта развилок, на результат не влияет. */
let idLog: [string, Id][] | null = null;

export function newId(s: GameState, prefix: string): Id {
  s.nextId += 1;
  const id = prefix + s.nextId.toString(36);
  if (idLog) idLog.push([prefix, id]);
  return id;
}

/** Выполняет fn и возвращает id, которые она создала, по порядку. */
export function recordIds<R>(fn: () => R): { out: R; ids: [string, Id][] } {
  const saved = idLog;
  const log: [string, Id][] = [];
  idLog = log;
  try {
    return { out: fn(), ids: log };
  } finally {
    idLog = saved;
  }
}

export function acc(s: GameState, id: Id): Account | undefined {
  return s.accounts.find((a) => a.id === id);
}

export function card(s: GameState): Account {
  return s.accounts.find((a) => a.kind === 'card')!;
}

/** Проводит операцию: меняет балансы внутренних счетов и пишет её в журнал. */
export function post(c: Ctx, kind: TxKind, reason: T, postings: Posting[], cp?: string, refId?: Id): Tx | null {
  const ps = postings.filter((p) => p.amt !== 0);
  if (ps.length === 0) return null;
  for (const p of ps) {
    if (!Number.isSafeInteger(p.amt)) throw new Error('post: non-integer amount ' + p.amt + ' ' + reason.key);
    if (p.acc.startsWith('ext:')) continue;
    const a = acc(c.s, p.acc);
    if (!a) throw new Error('post: no account ' + p.acc);
    a.bal += p.amt;
  }
  const tx: Tx = { id: newId(c.s, 't'), week: c.s.week, kind, reason, postings: ps, cp, refId };
  c.txs.push(tx);
  return tx;
}

/** Движение между счётом игрока и внешним миром. amt > 0 — зачисление. */
export function flow(c: Ctx, accId: Id, amt: Money, kind: TxKind, reason: T, cp?: string, refId?: Id) {
  return post(c, kind, reason, [{ acc: accId, amt }, { acc: 'ext:' + kind, amt: -amt }], cp, refId);
}

export function move(c: Ctx, from: Id, to: Id, amt: Money, kind: TxKind, reason: T, refId?: Id) {
  return post(c, kind, reason, [{ acc: from, amt: -amt }, { acc: to, amt }], undefined, refId);
}

export function news(c: Ctx, kind: NewsItem['kind'], key: string, p?: Record<string, string | number>, refId?: Id) {
  const s = c.s;
  s.news.unshift({ id: newId(s, 'n'), week: s.week, kind, text: { key, p }, refId });
  if (s.news.length > 80) s.news.length = 80;
}

export const t = (key: string, p?: Record<string, string | number>): T => ({ key, p });
