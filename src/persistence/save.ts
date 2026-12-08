import { get, set, del } from 'idb-keyval';
import { z } from 'zod';
import type { GameState, Tx } from '../engine/types';
import type { Fork } from '../engine/forks';
import { SAVE_VERSION } from '../engine/newGame';

/**
 * Сохранения: 3 слота + автосохранение. Основное хранилище IndexedDB, при отказе
 * (приватный режим, песочница) — localStorage, при отказе и его — память вкладки.
 * Запись атомарная: сначала временный ключ, потом основной, потом удаление временного.
 */

export interface SaveFile {
  app: 'lamcash';
  version: number;
  savedAt: string;
  label: string;
  week: number;
  state: GameState;
  ledger: Tx[];
  /** «Параллельный ты»: живёт рядом с состоянием, в старых сейвах его нет */
  forks?: Fork[];
}

export interface SlotInfo {
  slot: string;
  label: string;
  week: number;
  savedAt: string;
}

export const SLOTS = ['auto', 'slot1', 'slot2', 'slot3'] as const;

const memory = new Map<string, string>();
type Backend = 'idb' | 'local' | 'memory';
let backend: Backend | null = null;

async function detect(): Promise<Backend> {
  if (backend) return backend;
  try {
    await set('lamcash:probe', 1);
    await del('lamcash:probe');
    backend = 'idb';
  } catch {
    try {
      localStorage.setItem('lamcash:probe', '1');
      localStorage.removeItem('lamcash:probe');
      backend = 'local';
    } catch {
      backend = 'memory';
    }
  }
  return backend;
}

export async function storageKind(): Promise<Backend> {
  return detect();
}

async function rawSet(k: string, v: string) {
  const b = await detect();
  if (b === 'idb') await set(k, v);
  else if (b === 'local') localStorage.setItem(k, v);
  else memory.set(k, v);
}
async function rawGet(k: string): Promise<string | undefined> {
  const b = await detect();
  if (b === 'idb') return (await get(k)) as string | undefined;
  if (b === 'local') return localStorage.getItem(k) ?? undefined;
  return memory.get(k);
}
async function rawDel(k: string) {
  const b = await detect();
  if (b === 'idb') await del(k);
  else if (b === 'local') localStorage.removeItem(k);
  else memory.delete(k);
}

// ── проверка структуры: ловим битые и чужие файлы до того, как они уронят движок
const stateSchema = z
  .object({
    version: z.number(),
    seed: z.number(),
    week: z.number().int().nonnegative(),
    profile: z.enum(['RUB', 'USD']),
    player: z.object({ name: z.string(), skills: z.record(z.string(), z.number()) }).passthrough(),
    macro: z.object({ cpi: z.number(), keyRate: z.number() }).passthrough(),
    accounts: z.array(z.object({ id: z.string(), kind: z.string(), bal: z.number().int() }).passthrough()),
    companies: z.array(z.object({ id: z.string(), price: z.number() }).passthrough()).min(1),
    loans: z.array(z.any()),
    holdings: z.array(z.any()),
    businesses: z.array(z.any()),
  })
  .passthrough();

const fileSchema = z.object({
  app: z.literal('lamcash'),
  version: z.number(),
  savedAt: z.string(),
  label: z.string(),
  week: z.number(),
  state: stateSchema,
  ledger: z.array(z.any()),
  forks: z.array(z.any()).optional(),
});

/** Миграции: версия → функция, поднимающая состояние на одну версию */
const MIGRATIONS: Record<number, (s: Record<string, unknown>) => Record<string, unknown>> = {
  // 1 → 2: фактор «стоимость против роста» в цене акций
  1: (st) => {
    const s = st as unknown as GameState;
    s.market.valueRet = s.market.valueRet ?? 0;
    for (const co of s.companies) {
      co.pl.style = co.pl.style ?? 0;
      co.plPrev.style = co.plPrev.style ?? 0;
    }
    return st;
  },
  // 2 → 3: карьерная лестница и мечта; машины, дома и яхты из каталога
  2: (st) => {
    const s = st as unknown as GameState;
    s.player.career = s.player.career ?? { rank: 0, since: s.week, askedWeek: null };
    s.player.dream = s.player.dream ?? null;
    return st;
  },
};

export function migrate(f: SaveFile): SaveFile {
  let st = f.state as unknown as Record<string, unknown>;
  let v = f.version;
  while (v < SAVE_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) throw new Error(`Нет миграции с версии ${v}`);
    st = m(st);
    v++;
  }
  if (v > SAVE_VERSION) throw new Error('Сохранение из более новой версии игры');
  return { ...f, version: v, state: { ...(st as unknown as GameState), version: v }, forks: f.forks ?? [] };
}

export function parseSave(text: string): SaveFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Это не JSON');
  }
  const r = fileSchema.safeParse(raw);
  if (!r.success) throw new Error('Файл не похож на сохранение LamCash: ' + r.error.issues.slice(0, 2).map((i) => i.path.join('.') + ' ' + i.message).join('; '));
  return migrate(r.data as unknown as SaveFile);
}

export function makeSave(state: GameState, ledger: Tx[], label: string, forks: Fork[] = []): SaveFile {
  return { app: 'lamcash', version: SAVE_VERSION, savedAt: new Date().toISOString(), label, week: state.week, state, ledger: ledger.slice(-1500), forks };
}

export async function writeSlot(slot: string, f: SaveFile) {
  const json = JSON.stringify(f);
  await rawSet('lamcash:' + slot + ':tmp', json);
  await rawSet('lamcash:' + slot, json);
  await rawDel('lamcash:' + slot + ':tmp');
  const idx = await listSlots();
  const info: SlotInfo = { slot, label: f.label, week: f.week, savedAt: f.savedAt };
  const next = [...idx.filter((x) => x.slot !== slot), info];
  await rawSet('lamcash:index', JSON.stringify(next));
  if (slot === 'auto') dropEmergency();
}

// ── страховка на закрытие вкладки: IndexedDB асинхронна и может не успеть,
// поэтому снимок синхронно уходит в localStorage; при загрузке берётся более свежая копия
const EMERGENCY = 'lamcash:emergency';
type Meta = { label: string; week: number; savedAt: string };
function emergencyMeta(): Meta | null {
  try {
    const m = localStorage.getItem(EMERGENCY + ':meta');
    return m ? (JSON.parse(m) as Meta) : null;
  } catch {
    return null;
  }
}
export function writeEmergency(f: SaveFile) {
  try {
    localStorage.setItem(EMERGENCY, JSON.stringify(f));
    localStorage.setItem(EMERGENCY + ':meta', JSON.stringify({ label: f.label, week: f.week, savedAt: f.savedAt }));
  } catch {
    // нет места или localStorage запрещён — остаётся обычное автосохранение
  }
}
function dropEmergency() {
  try {
    localStorage.removeItem(EMERGENCY);
    localStorage.removeItem(EMERGENCY + ':meta');
  } catch {
    /* ничего */
  }
}

export async function readSlot(slot: string): Promise<SaveFile | null> {
  if (slot === 'auto') {
    const em = emergencyMeta();
    const auto = (await listSlotsRaw()).find((x) => x.slot === 'auto');
    if (em && (!auto || em.savedAt > auto.savedAt)) {
      try {
        const j = localStorage.getItem(EMERGENCY);
        if (j) return parseSave(j);
      } catch {
        /* битая копия — берём обычную */
      }
    }
  }
  let json = await rawGet('lamcash:' + slot);
  if (!json) json = await rawGet('lamcash:' + slot + ':tmp');
  if (!json) return null;
  return parseSave(json);
}

export async function deleteSlot(slot: string) {
  await rawDel('lamcash:' + slot);
  const idx = await listSlots();
  await rawSet('lamcash:index', JSON.stringify(idx.filter((x) => x.slot !== slot)));
}

export async function listSlots(): Promise<SlotInfo[]> {
  const idx = await listSlotsRaw();
  const em = emergencyMeta();
  const auto = idx.find((x) => x.slot === 'auto');
  if (em && (!auto || em.savedAt > auto.savedAt)) return [...idx.filter((x) => x.slot !== 'auto'), { slot: 'auto', ...em }];
  return idx;
}

async function listSlotsRaw(): Promise<SlotInfo[]> {
  try {
    const j = await rawGet('lamcash:index');
    return j ? (JSON.parse(j) as SlotInfo[]) : [];
  } catch {
    return [];
  }
}

export async function getPref<T>(k: string, def: T): Promise<T> {
  try {
    const j = await rawGet('lamcash:pref:' + k);
    return j ? (JSON.parse(j) as T) : def;
  } catch {
    return def;
  }
}
export async function setPref(k: string, v: unknown) {
  try {
    await rawSet('lamcash:pref:' + k, JSON.stringify(v));
  } catch {
    /* настройки не критичны */
  }
}
