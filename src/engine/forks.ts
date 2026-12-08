import type { Action, AssetClass, GameState, Id, Money, T, Week } from './types';
import { applyAction } from './actions';
import { tick } from './tick';
import { recordIds } from './ctx';
import { breakdown } from './valuation';
import { monthlyCashflow } from './selectors';
import { rng } from './rng';
import { EVENT } from '../config/events';
import { TEMPLATE } from '../config/businesses';
import { shopTitle, SHOP_ITEM } from '../config/shop';
import { shopPrice } from './shop';

/**
 * «Параллельный ты»: развилки.
 *
 * Мир (макро, рынок, компании, банки, соперник) не зависит от игрока: каждый поток случайности
 * задан (seed, неделя, домен, id). Поэтому ветка хранит только личную часть состояния
 * и каждую неделю делает полный tick поверх мира основной игры. Двойник повторяет все
 * последующие ходы игрока, кроме спорного; невозможный для него ход пропускается.
 */

export const WORLD_KEYS = ['macro', 'crisis', 'crisesDone', 'companies', 'market', 'banks', 'rival', 'rules'] as const;
type WorldKey = (typeof WORLD_KEYS)[number];
export type World = Pick<GameState, WorldKey>;
export type Personal = Omit<GameState, WorldKey>;

export const MAX_ACTIVE = 3;
export const MATURE_MIN = 26;
export const MATURE_MAX = 104;
/** Разница меньше 5% — «почти без разницы» */
export const SAME_PCT = 0.05;
/** Порог «крупной сделки» и «крупного кредита» */
export const ASSET_SHARE = 0.2;
export const LOAN_MONTHS = 3;

export function worldOf(s: GameState): World {
  const w = {} as Record<string, unknown>;
  for (const k of WORLD_KEYS) w[k] = s[k];
  return w as unknown as World;
}

export function personalOf(s: GameState): Personal {
  const p = { ...s } as Record<string, unknown>;
  for (const k of WORLD_KEYS) delete p[k];
  return p as unknown as Personal;
}

export function merge(w: World, p: Personal): GameState {
  return { ...p, ...w } as GameState;
}

/** Ветке не нужны лента новостей и длинная история: только итоги по неделям. */
function trim(p: Personal): Personal {
  p.news = [];
  if (p.history.length > 60) p.history = p.history.slice(-60);
  return p;
}

export type ForkKind = 'asset' | 'loan' | 'business' | 'event';

export interface ForkCandidate {
  kind: ForkKind;
  real: T;
  alt: T;
  /** Что сделал бы двойник; null — «не стал делать» */
  altAction: Action | null;
  /** Масштаб решения в деньгах (для сортировки) */
  size: Money;
}

export interface ForkResult {
  week: Week;
  main: Money;
  branch: Money;
  diff: Money; // main − branch: >0 — реальное решение оказалось лучше
  verdict: 'better' | 'worse' | 'same';
}

export interface Fork {
  id: Id;
  week: Week;
  kind: ForkKind;
  real: T;
  alt: T;
  altAction: Action | null;
  size: Money;
  matureWeek: Week;
  status: 'active' | 'ripe';
  /** Личная часть двойника; после созревания удаляется */
  branch: Personal | null;
  /** id, созданные в основной игре после развилки → id того же объекта у двойника (null — у двойника его нет) */
  idMap: Record<Id, Id | null>;
  /** Итоги по неделям: [неделя, капитал игрока, капитал двойника] */
  pts: [Week, Money, Money][];
  replayed: number;
  skipped: number;
  result: ForkResult | null;
}

// ───────── что считается развилкой ─────────

const KIND_RU: Record<string, string> = {
  stock: 'акции', bond: 'облигации', fund: 'фонд', gold: 'золото', crypto: 'криптовалюту', p2p: 'P2P-займы', venture: 'венчур',
};
const major = (minor: Money) => Math.round(minor / 100);

function whatOf(s: GameState, kind: string, ref: Id): string {
  if (kind === 'stock') {
    const co = s.companies.find((c) => c.id === ref);
    if (co) return `акции ${co.name}`;
  }
  if (kind === 'bond') {
    const b = s.market.bonds.find((x) => x.id === ref);
    if (b) return `облигации ${b.name}`;
  }
  return KIND_RU[kind] ?? kind;
}

function nonCashMove(a: GameState, b: GameState): Money {
  const x = breakdown(a).cls;
  const y = breakdown(b).cls;
  let m = 0;
  for (const k of Object.keys(x) as AssetClass[]) {
    if (k === 'cash' || k === 'deposits') continue;
    m += Math.abs((y[k] ?? 0) - (x[k] ?? 0));
  }
  return m;
}

/** Проверяет, стало ли действие развилкой. prev — до действия, next — после. */
export function forkCandidate(prev: GameState, a: Action, next: GameState): ForkCandidate | null {
  const nw = breakdown(prev).nw;
  const R = (key: string, p?: Record<string, string | number>): T => ({ key: 'fork.' + key, p });
  switch (a.t) {
    case 'bizOpen': {
      const name = TEMPLATE[a.templateId]?.name ?? a.templateId;
      return { kind: 'business', real: R('bizOpen', { what: name }), alt: R('noBizOpen', { what: name }), altAction: null, size: nonCashMove(prev, next) };
    }
    case 'listingAccept': {
      const l = prev.listings.find((x) => x.id === a.id);
      const name = l?.name ?? 'бизнес';
      return { kind: 'business', real: R('bizBuy', { what: name, amt: major(l?.ask ?? 0) }), alt: R('noBizBuy', { what: name }), altAction: null, size: l?.ask ?? 0 };
    }
    case 'bizAcceptSale':
    case 'bizClose': {
      const b = prev.businesses.find((x) => x.id === a.id);
      const name = b?.name ?? 'бизнес';
      const sell = a.t === 'bizAcceptSale';
      return { kind: 'business', real: R(sell ? 'bizSell' : 'bizClose', { what: name }), alt: R('keepBiz', { what: name }), altAction: null, size: nonCashMove(prev, next) };
    }
    case 'loanApply': {
      const inc = Math.max(monthlyCashflow(prev).income, 1);
      if (a.amt <= LOAN_MONTHS * inc) return null;
      return { kind: 'loan', real: R('loan', { amt: major(a.amt) }), alt: R('noLoan'), altAction: null, size: a.amt };
    }
    case 'eventChoose': {
      const ev = prev.events.active.find((x) => x.iid === a.iid);
      if (!ev) return null;
      const def = EVENT[ev.eventId];
      const crisis = prev.macro.hidden.phase === 'crisis';
      if (!def || def.choices.length < 2 || (def.severity !== 'major' && !crisis)) return null;
      const altChoice = def.cautious !== a.choice && def.choices[def.cautious] ? def.cautious : a.choice === 0 ? 1 : 0;
      return {
        kind: 'event',
        real: R('event', { title: def.title, choice: def.choices[a.choice].label }),
        alt: R('event', { title: def.title, choice: def.choices[altChoice].label }),
        altAction: { t: 'eventChoose', iid: a.iid, choice: altChoice },
        size: nonCashMove(prev, next),
      };
    }
    case 'buy':
    case 'sell':
    case 'short':
    case 'fxBuy':
    case 'fxSell':
    case 'dealBuy':
    case 'altInvest':
    case 'propBuy':
    case 'propSell':
    case 'shopBuy':
    case 'sellItem':
    case 'buyItem': {
      if (nw <= 0) return null;
      const size = nonCashMove(prev, next);
      if (size <= ASSET_SHARE * nw) return null;
      const amt = major(size);
      if (a.t === 'buy') {
        const what = whatOf(prev, a.kind, a.ref);
        return { kind: 'asset', real: R('buy', { what, amt }), alt: R('noBuy', { what }), altAction: null, size };
      }
      if (a.t === 'sell') {
        const h = prev.holdings.find((x) => x.id === a.holdingId);
        const what = h ? whatOf(prev, h.kind, h.ref) : 'актив';
        return { kind: 'asset', real: R('sell', { what, amt }), alt: R('noSell', { what }), altAction: null, size };
      }
      if (a.t === 'shopBuy') {
        const it = SHOP_ITEM[a.id];
        const what = it ? shopTitle(it) : 'покупку';
        return { kind: 'asset', real: R('shopBuy', { what, amt: it ? major(shopPrice(prev, it)) : amt }), alt: R('noShopBuy', { what }), altAction: null, size };
      }
      if (a.t === 'sellItem') {
        const it = prev.player.items.find((x) => x.id === a.id);
        const what = it?.name ?? 'вещь';
        return { kind: 'asset', real: R('sellItem', { what, amt }), alt: R('keepItem', { what }), altAction: null, size };
      }
      if (a.t === 'propBuy') return { kind: 'asset', real: R('propBuy', { amt }), alt: R('noPropBuy'), altAction: null, size };
      if (a.t === 'propSell') return { kind: 'asset', real: R('propSell', { amt }), alt: R('noPropSell'), altAction: null, size };
      return { kind: 'asset', real: R('deal', { amt }), alt: R('noDeal'), altAction: null, size };
    }
    default:
      return null;
  }
}

// ───────── работа веток ─────────

export type IdLog = [string, Id][];

/** Префиксы, по которым игрок никогда не ссылается на объект: новости и операции журнала */
const SKIP_PREFIX = new Set(['n', 't']);

function mapIds(f: Fork, mainIds: IdLog, branchIds: IdLog | null) {
  const byPrefix = new Map<string, Id[]>();
  if (branchIds) for (const [p, id] of branchIds) if (!SKIP_PREFIX.has(p)) byPrefix.set(p, [...(byPrefix.get(p) ?? []), id]);
  const used = new Map<string, number>();
  for (const [p, id] of mainIds) {
    if (SKIP_PREFIX.has(p)) continue;
    const k = used.get(p) ?? 0;
    used.set(p, k + 1);
    f.idMap[id] = byPrefix.get(p)?.[k] ?? null;
  }
}

/** Переводит ход игрока на язык двойника. null — двойнику этот ход недоступен. */
export function translate(f: Fork, a: Action, hint?: { eventId?: Id }): Action | null {
  if (!f.branch) return null;
  if (a.t === 'ipo') return null; // собственная компания на бирже живёт в общем мире: двойник её не повторяет
  if (a.t === 'eventChoose') {
    const mapped = f.idMap[a.iid];
    const own = f.branch.events.active.find((e) => (mapped ? e.iid === mapped : e.iid === a.iid) || (hint?.eventId && e.eventId === hint.eventId));
    return own ? { ...a, iid: own.iid } : null;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a)) {
    if (k !== 't' && typeof v === 'string' && v in f.idMap) {
      const m = f.idMap[v];
      if (m === null) return null;
      out[k] = m;
    } else out[k] = v;
  }
  return out as Action;
}

function sameAction(a: Action | null, b: Action): boolean {
  return !!a && JSON.stringify(a) === JSON.stringify(b);
}

/** Открывает развилку: двойник стартует из состояния до решения и делает альтернативу. */
export function openFork(prev: GameState, real: Action, cand: ForkCandidate, mainIds: IdLog, mainNwAfter: Money, serial: number): Fork {
  const id = 'f' + serial.toString(36);
  const r = rng(prev.seed, prev.week, 'fork', id);
  const matureWeek = prev.week + MATURE_MIN + Math.floor(r.next() * (MATURE_MAX - MATURE_MIN + 1));
  const f: Fork = {
    id, week: prev.week, kind: cand.kind, real: cand.real, alt: cand.alt, altAction: cand.altAction, size: cand.size,
    matureWeek, status: 'active', branch: null, idMap: {}, pts: [], replayed: 0, skipped: 0, result: null,
  };
  let branch: Personal | null = null;
  let branchIds: IdLog | null = null;
  if (cand.altAction) {
    const res = recordIds(() => applyAction(prev, cand.altAction!));
    if (res.out.ok) {
      branch = personalOf(res.out.state);
      branchIds = res.ids;
    }
  }
  if (!branch) branch = structuredClone(personalOf(prev));
  f.branch = trim(branch);
  // объекты, созданные спорным решением, у двойника свои; одинаковыми их считаем, только если решение то же
  mapIds(f, mainIds, sameAction(cand.altAction, real) ? branchIds : null);
  f.pts.push([prev.week, mainNwAfter, breakdown(merge(worldOf(prev), f.branch)).nw]);
  return f;
}

/** Двойник повторяет ход игрока. world — мир основной игры до этого хода. */
export function forkAct(f: Fork, world: World, a: Action, mainIds: IdLog, hint?: { eventId?: Id }): Fork {
  if (f.status !== 'active' || !f.branch) return f;
  const g: Fork = { ...f, idMap: { ...f.idMap } };
  const ta = translate(g, a, hint);
  if (!ta || a.t === 'viewReport') {
    if (a.t !== 'viewReport') g.skipped++;
    mapIds(g, mainIds, null);
    return g;
  }
  const res = recordIds(() => applyAction(merge(world, g.branch!), ta));
  if (res.out.ok) {
    g.branch = personalOf(res.out.state);
    g.replayed++;
    mapIds(g, mainIds, res.ids);
  } else {
    g.skipped++;
    mapIds(g, mainIds, null);
  }
  return g;
}

/** Неделя двойника. world — мир основной игры перед её тиком, mainNw — капитал игрока после тика. */
export function forkTick(f: Fork, world: World, mainIds: IdLog, mainNw: Money): Fork {
  if (f.status !== 'active' || !f.branch) return f;
  const g: Fork = { ...f, idMap: { ...f.idMap }, pts: f.pts.slice() };
  const res = recordIds(() => tick(merge(world, g.branch!)));
  const st = res.out.state;
  g.branch = trim(personalOf(st));
  mapIds(g, mainIds, res.ids);
  const bnw = res.out.report.nwEnd;
  g.pts.push([st.week, mainNw, bnw]);
  if (st.week >= g.matureWeek) {
    g.status = 'ripe';
    g.branch = null;
    g.idMap = {};
    g.result = verdict(st.week, mainNw, bnw);
  }
  return g;
}

export function verdict(week: Week, main: Money, branch: Money): ForkResult {
  const diff = main - branch;
  const base = Math.max(Math.abs(main), Math.abs(branch), 1);
  const v: ForkResult['verdict'] = Math.abs(diff) / base < SAME_PCT ? 'same' : diff > 0 ? 'better' : 'worse';
  return { week, main, branch, diff, verdict: v };
}

export const activeForks = (fs: Fork[]) => fs.filter((f) => f.status === 'active');

// ───────── очередь заданий (одна и та же для воркера и для синхронного режима) ─────────

export type ForkJob =
  | { t: 'reset'; forks: Fork[] }
  | {
      t: 'act';
      world: World;
      action: Action;
      ids: IdLog;
      hint?: { eventId?: Id };
      /** Если ход оказался развилкой: состояние до хода (его личная часть) и капитал после */
      open?: { cand: ForkCandidate; personal: Personal; mainNw: Money };
    }
  | { t: 'tick'; world: World; ids: IdLog; mainNw: Money };

export function runJob(forks: Fork[], job: ForkJob): Fork[] {
  if (job.t === 'reset') return job.forks;
  if (job.t === 'tick') {
    if (!forks.some((f) => f.status === 'active')) return forks;
    return forks.map((f) => forkTick(f, job.world, job.ids, job.mainNw));
  }
  let out = forks.some((f) => f.status === 'active') ? forks.map((f) => forkAct(f, job.world, job.action, job.ids, job.hint)) : forks;
  if (job.open && activeForks(out).length < MAX_ACTIVE) {
    const prev = merge(job.world, job.open.personal);
    out = [...out, openFork(prev, job.action, job.open.cand, job.ids, job.open.mainNw, forks.length + 1)];
  }
  return out;
}

/** Нужен ли ветке этот ход: подсказка для стора, чтобы не гонять мир в воркер впустую */
export function eventHint(prev: GameState, a: Action): { eventId?: Id } | undefined {
  if (a.t !== 'eventChoose') return undefined;
  const ev = prev.events.active.find((x) => x.iid === a.iid);
  return ev ? { eventId: ev.eventId } : undefined;
}
