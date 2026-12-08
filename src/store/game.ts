import { create } from 'zustand';
import type { Action, GameState, StopReason, TickResult, Tx, WeekReport } from '../engine/types';
import { createGame, type NewGameOpts } from '../engine/newGame';
import { tick } from '../engine/tick';
import { applyAction, type ActionResult } from '../engine/actions';
import { EVENT } from '../config/events';
import { makeSave, writeEmergency, writeSlot, readSlot, parseSave, setPref, type SaveFile } from '../persistence/save';
import { tr, money } from '../i18n/format';
import { sound } from '../ui/sound';
import { recordIds } from '../engine/ctx';
import { breakdown } from '../engine/valuation';
import { forkCandidate, worldOf, personalOf, eventHint, type Fork } from '../engine/forks';
import { ForkRunner } from './forkRunner';

export type Auto = 'off' | 'x1' | 'x3' | 'event' | 'month';
export type Tab = 'home' | 'invest' | 'biz' | 'shop' | 'bank' | 'more'; // 'shop' открывается из «Ещё», в нижнем меню его нет

export type Modal =
  | { k: 'stock'; id: string }
  | { k: 'biz'; id: string }
  | { k: 'event'; iid: string }
  | { k: 'review' }
  | { k: 'year' }
  | { k: 'week' }
  | { k: 'contract'; title: string; lines: [string, string][]; action: Action; okText?: string }
  | { k: 'term'; id: string }
  | { k: 'ledger' };

export interface Toast {
  id: number;
  title: string;
  text: string;
  tone: 'up' | 'down' | 'info' | 'warn';
}

export interface Prefs {
  sound: boolean;
  haptics: boolean;
  reduced: boolean;
  dev: boolean;
}

/** Причины, по которым автоход останавливается. Заседание ЦБ — только в режиме «до события». */
const HARD_STOPS: StopReason[] = ['majorEvent', 'marginCall', 'overdue', 'cashShortfall', 'cashGapForecast', 'milestone', 'yearEnd', 'bankruptcy', 'gameOver', 'crisis'];

interface Store {
  game: GameState | null;
  ledger: Tx[];
  ledgerOld: Record<string, number>;
  report: WeekReport | null;
  reports: WeekReport[];
  auto: Auto;
  tab: Tab;
  sub: Record<string, string>;
  modal: Modal | null;
  toasts: Toast[];
  prefs: Prefs;
  seenReviews: number;
  seenYears: number;
  tickMs: number;
  /** «Параллельный ты»: развилки и их ветки (считаются в воркере) */
  forks: Fork[];
  newGame: (o: NewGameOpts) => void;
  loadFile: (f: SaveFile) => void;
  loadSlot: (slot: string) => Promise<boolean>;
  importText: (text: string) => string | null;
  save: (slot: string, label?: string) => Promise<void>;
  exportText: () => string;
  step: (n?: number) => WeekReport | null;
  act: (a: Action, quiet?: boolean) => ActionResult;
  setAuto: (a: Auto) => void;
  setTab: (t: Tab, sub?: string) => void;
  setSub: (k: string, v: string) => void;
  open: (m: Modal | null) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  dropToast: (id: number) => void;
  setPrefs: (p: Partial<Prefs>) => void;
  quit: () => void;
}

let toastId = 1;
const runner = new ForkRunner();
runner.onChange = (forks) => useGame.setState({ forks });

function compact(ledger: Tx[], old: Record<string, number>, week: number) {
  // журнал: подробно за 2 года, старше — помесячные суммы по видам операций
  const cut = week - 104;
  if (!ledger.length || ledger[0].week >= cut) return { ledger, old };
  const next = { ...old };
  const keep: Tx[] = [];
  for (const tx of ledger) {
    if (tx.week >= cut) keep.push(tx);
    else {
      const k = Math.floor(tx.week / 4.345) + ':' + tx.kind;
      for (const p of tx.postings) if (!p.acc.startsWith('ext:')) next[k] = (next[k] ?? 0) + p.amt;
    }
  }
  return { ledger: keep, old: next };
}

export const useGame = create<Store>((set, get) => ({
  game: null,
  ledger: [],
  ledgerOld: {},
  report: null,
  reports: [],
  auto: 'off',
  tab: 'home',
  sub: {},
  modal: null,
  toasts: [],
  prefs: { sound: true, haptics: true, reduced: false, dev: false },
  seenReviews: 0,
  seenYears: 0,
  tickMs: 0,
  forks: [],

  newGame: (o) => {
    const game = createGame(o);
    runner.reset([]);
    set({ game, ledger: [], ledgerOld: {}, report: null, reports: [], auto: 'off', tab: 'home', modal: null, seenReviews: 0, seenYears: 0 });
    void get().save('auto', 'Автосохранение');
  },

  loadFile: (f) => {
    runner.reset(f.forks ?? []);
    set({ game: f.state, ledger: f.ledger ?? [], ledgerOld: {}, report: null, reports: [], auto: 'off', tab: 'home', modal: null, seenReviews: f.state.reviews.length, seenYears: f.state.yearReports.length });
  },

  loadSlot: async (slot) => {
    try {
      const f = await readSlot(slot);
      if (!f) return false;
      get().loadFile(f);
      return true;
    } catch (e) {
      get().toast({ title: 'Ошибка загрузки', text: String((e as Error).message), tone: 'down' });
      return false;
    }
  },

  importText: (text) => {
    try {
      const f = parseSave(text);
      get().loadFile(f);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },

  save: async (slot, label) => {
    const { game, ledger } = get();
    if (!game) return;
    try {
      await writeSlot(slot, makeSave(game, ledger, label ?? `${game.player.name}, неделя ${game.week}`, get().forks));
    } catch (e) {
      get().toast({ title: 'Не удалось сохранить', text: String((e as Error).message), tone: 'warn' });
    }
  },

  exportText: () => {
    const { game, ledger } = get();
    return game ? JSON.stringify(makeSave(game, ledger, 'Экспорт', get().forks)) : '';
  },

  step: (n = 1) => {
    let { game, ledger, ledgerOld } = get();
    if (!game || game.gameOver) return null;
    if (game.events.active.length) {
      const ev = game.events.active[0];
      set({ modal: { k: 'event', iid: ev.iid }, auto: 'off' });
      return null;
    }
    const t0 = performance.now();
    let last: WeekReport | null = null;
    const stops = new Set<StopReason>();
    const allReports: WeekReport[] = [];
    let newTx: Tx[] = [];
    for (let i = 0; i < n; i++) {
      const before: GameState = game;
      const { out: r, ids } = recordIds((): TickResult => tick(before, { checkInvariants: import.meta.env.DEV }));
      if (runner.wanted) runner.push({ t: 'tick', world: worldOf(before), ids, mainNw: r.report.nwEnd });
      game = r.state;
      newTx = newTx.concat(r.txs);
      last = r.report;
      allReports.push(r.report);
      r.report.stops.forEach((x) => stops.add(x));
      if (r.report.stops.some((x) => HARD_STOPS.includes(x)) || game.events.active.length || game.gameOver) break;
    }
    const merged: WeekReport | null = last && allReports.length > 1 ? { ...last, nwStart: allReports[0].nwStart, causes: mergeCauses(allReports), stops: [...stops], milestones: allReports.flatMap((r) => r.milestones), newAchievements: allReports.flatMap((r) => r.newAchievements) } : last;
    const c = compact(ledger.concat(newTx), ledgerOld, game.week);
    const reports = [...get().reports, ...allReports].slice(-26);
    const st = get();
    let auto = st.auto;
    const hard = merged!.stops.filter((x) => HARD_STOPS.includes(x) || (auto === 'event' && x === 'rateMeeting'));
    if (auto !== 'off' && (hard.length || game.events.active.length || game.gameOver)) auto = 'off';
    let modal = st.modal;
    if (game.events.active.length) {
      const ev = game.events.active[0];
      if (EVENT[ev.eventId].severity === 'major' || game.autoRules.minorPolicy === 'ask') modal = { k: 'event', iid: ev.iid };
    } else if (game.yearReports.length > st.seenYears && merged!.stops.includes('yearEnd')) modal = { k: 'year' };
    else if (game.reviews.length > st.seenReviews) modal = { k: 'review' };
    set({ game, ledger: c.ledger, ledgerOld: c.old, report: merged, reports, auto, modal, tickMs: performance.now() - t0 });
    // уведомления как SMS от банка
    if (auto === 'off' || auto === 'x1') notify(game, newTx, get().toast);
    const d = merged!.nwEnd - merged!.nwStart;
    if (get().prefs.sound) sound(d >= 0 ? 'tick' : 'down');
    if (merged!.newAchievements.length) {
      for (const id of merged!.newAchievements.slice(0, 2)) get().toast({ title: 'Достижение', text: achTitle(id), tone: 'info' });
      if (get().prefs.sound) sound('ach');
    }
    if (hard.includes('marginCall') && get().prefs.haptics) vibrate([80, 60, 80]);
    scheduleAutosave();
    return merged;
  },

  act: (a, quiet) => {
    const { game } = get();
    if (!game) return { ok: false, state: game!, txs: [], error: 'Нет игры' };
    const { out: r, ids } = recordIds(() => applyAction(game, a));
    if (r.ok) {
      // развилка: крупное решение запоминается вместе с состоянием до него, двойник повторяет остальные ходы
      const cand = a.t === 'dev' ? null : forkCandidate(game, a, r.state);
      if (cand || runner.wanted)
        runner.push({ t: 'act', world: worldOf(game), action: a, ids, hint: eventHint(game, a), open: cand ? { cand, personal: personalOf(game), mainNw: breakdown(r.state).nw } : undefined });
      set({ game: r.state, ledger: get().ledger.concat(r.txs) });
      scheduleAutosave();
      if (r.info && !quiet) get().toast({ title: 'Готово', text: tr(r.info, game.profile), tone: 'info' });
      if (get().prefs.sound && r.txs.length) sound('click');
      if (a.t === 'eventChoose') {
        const s = r.state;
        const next = s.events.active[0];
        set({ modal: next ? { k: 'event', iid: next.iid } : null });
      }
    } else if (!quiet) {
      get().toast({ title: 'Не получилось', text: r.error ?? '', tone: 'warn' });
      if (get().prefs.haptics) vibrate(40);
    }
    return r;
  },

  setAuto: (a) => {
    const g = get().game;
    if (a === 'month' && g && g.week < 260) {
      get().toast({ title: 'Режим «месяц»', text: 'Откроется после 5 лет игры: раньше слишком легко пропустить важное', tone: 'warn' });
      return;
    }
    set({ auto: a });
  },
  setTab: (t, sub) => set((st) => ({ tab: t, sub: sub ? { ...st.sub, [t]: sub } : st.sub, modal: null })),
  setSub: (k, v) => set((st) => ({ sub: { ...st.sub, [k]: v } })),
  open: (m) => {
    const st = get();
    if (st.modal?.k === 'review' && !m) set({ seenReviews: st.game?.reviews.length ?? 0 });
    if (st.modal?.k === 'year' && !m) set({ seenYears: st.game?.yearReports.length ?? 0 });
    set({ modal: m });
  },
  toast: (t) => {
    const id = toastId++;
    set((st) => ({ toasts: [...st.toasts.slice(-2), { ...t, id }] }));
    setTimeout(() => get().dropToast(id), 4200);
  },
  dropToast: (id) => set((st) => ({ toasts: st.toasts.filter((x) => x.id !== id) })),
  setPrefs: (p) => {
    const prefs = { ...get().prefs, ...p };
    set({ prefs });
    void setPref('prefs', prefs);
  },
  quit: () => {
    runner.reset([]);
    set({ game: null, auto: 'off', modal: null, report: null, reports: [] });
  },
}));

function mergeCauses(rs: WeekReport[]) {
  const m = new Map<string, { label: WeekReport['causes'][number]['label']; amt: number; src: 'cash' | 'reval' }>();
  for (const r of rs)
    for (const c of r.causes) {
      const k = c.label.key;
      const x = m.get(k);
      if (x) x.amt += c.amt;
      else m.set(k, { ...c });
    }
  return [...m.values()].sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt));
}

function vibrate(p: number | number[]) {
  try {
    navigator.vibrate?.(p);
  } catch {
    /* нет вибро */
  }
}

import { ACHIEVEMENTS } from '../engine/scoring';
function achTitle(id: string) {
  return ACHIEVEMENTS.find((a) => a.id === id)?.title ?? id;
}

const NOTIFY_KINDS = new Set(['salary', 'living', 'dividend', 'coupon', 'rent', 'tax', 'event', 'deal', 'interest', 'business']);
function notify(s: GameState, txs: Tx[], toast: Store['toast']) {
  const card = s.accounts.find((a) => a.kind === 'card')!;
  const items = txs
    .filter((tx) => NOTIFY_KINDS.has(tx.kind) && tx.postings.some((p) => p.acc === card.id))
    .map((tx) => ({ tx, amt: tx.postings.find((p) => p.acc === card.id)!.amt }))
    .filter((x) => Math.abs(x.amt) >= 100 * 100)
    .sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt))
    .slice(0, 2);
  for (const { tx, amt } of items) {
    toast({ title: s.banks[0].name, text: `${money(amt, s.profile, { sign: true })} · ${tr(tx.reason, s.profile)}. Баланс ${money(card.bal, s.profile)}`, tone: amt >= 0 ? 'up' : 'down' });
  }
}

// ───────── автосохранение: после каждого хода и действия, пачкой раз в ~0,8 с; при уходе со страницы — сразу
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleAutosave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushAutosave, 800);
}
export function flushAutosave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (useGame.getState().game) void useGame.getState().save('auto', 'Автосохранение');
}
function leaving() {
  if (!saveTimer) return;
  const { game, ledger } = useGame.getState();
  if (game) writeEmergency(makeSave(game, ledger, 'Автосохранение', useGame.getState().forks));
  flushAutosave();
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', leaving);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && leaving());
}
