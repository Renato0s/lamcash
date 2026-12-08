import { useMemo, useState } from 'react';
import { useGame } from '../store/game';
import { Btn, Card, M, Pill, PreviewBox, Seg, Sheet, Bar, Empty, cx, Row } from './kit';
import { SHOP, SHOP_ITEM, SHOP_CAT, CHARTER_SEASON, shopTitle, type ShopCat, type ShopItem } from '../config/shop';
import { shopPrice, upkeepMonthly, statusPoints, statusLevel, comfortRelief, modelOf, homeOf } from '../engine/shop';
import { previewAction } from '../engine/actions';
import { liquid, breakdown } from '../engine/valuation';
import { monthlyCashflow } from '../engine/selectors';
import { marketRent } from '../engine/realestate';
import { money, pct, dateStr } from '../i18n/format';
import type { Action, GameState, Property, StatusItem } from '../engine/types';

type Sub = ShopCat | 'mine';

export const shopImg = (x: ShopItem) => `${import.meta.env.BASE_URL}shop/${x.img}`;

/** Фото товара: машины на белом фоне вписываем целиком, дома и яхты обрезаем по кадру */
export function ShopPhoto({ x, className, tall }: { x: ShopItem; className?: string; tall?: boolean }) {
  const car = x.cat === 'car';
  return (
    <div className={cx('relative overflow-hidden rounded-2xl', car ? 'bg-white' : 'bg-panel2', tall ? 'aspect-[4/3]' : 'aspect-[16/10]', className)}>
      <img src={shopImg(x)} alt={shopTitle(x)} loading="lazy" decoding="async" className={cx('absolute inset-0 h-full w-full', car ? 'object-contain p-2' : 'object-cover')} />
    </div>
  );
}

/** Деньги, которые можно быстро собрать: карта, вклады, валюта и биржевые активы */
export function spendable(s: GameState): number {
  const c = breakdown(s).cls;
  return liquid(s) + c.stocks + c.bonds + c.funds + c.gold;
}

/** Сколько месяцев копить при нынешнем свободном потоке */
export function monthsToAfford(s: GameState, price: number): number | null {
  const have = spendable(s);
  if (have >= price) return 0;
  const net = monthlyCashflow(s).net;
  if (net <= 0) return null;
  return Math.ceil((price - have) / net);
}

function etaText(m: number | null, s?: GameState, price?: number): string {
  if (m === 0) return 'хватает уже сейчас';
  if (m !== null && m <= 18) return `≈ ${m} мес. копить`;
  if (m !== null && m <= 120) return `≈ ${(m / 12).toFixed(1).replace('.', ',')} года копить`;
  // далёкая цель: меряем годовыми доходами, а не «60 лет»
  const j = s?.player.job;
  if (s && price && j) {
    const yearly = j.monthly * j.fte * 12;
    const n = price / yearly;
    return n < 1.5 ? `≈ ${n.toFixed(1).replace('.', ',')} годового дохода` : `≈ ${n < 10 ? n.toFixed(1).replace('.', ',') : Math.round(n)} годовых доходов`;
  }
  return m === null ? 'нужен доход' : `≈ ${Math.round(m / 12)} лет копить`;
}

function depText(x: ShopItem): string {
  if (x.cat === 'home') return 'цена следует за рынком жилья';
  if (x.dep < 0) return `дорожает ≈ ${pct(-x.dep, 0)} в год сверх инфляции`;
  return `дешевеет ≈ ${pct(x.dep, 0)} в год`;
}

export function Shop() {
  const s = useGame((x) => x.game!);
  const sub = (useGame((x) => x.sub.shop) ?? 'car') as Sub;
  const setSub = useGame((x) => x.setSub);
  const [openId, setOpenId] = useState<string | null>(null);
  const [bought, setBought] = useState<string | null>(null);
  const mineCount = s.player.items.filter((i) => i.model).length + s.properties.filter((p) => p.kind === 'home').length;
  const items: [Sub, string][] = [['car', 'Автомобили'], ['home', 'Дома'], ['yacht', 'Яхты'], ['mine', `Моё${mineCount ? ` (${mineCount})` : ''}`]];

  const setTab = useGame((x) => x.setTab);
  return (
    <>
      <button onClick={() => setTab('more')} className="text-sm text-mute hover:text-ink min-h-[36px]">‹ Ещё</button>
      <StatusCard />
      <DreamCard onOpen={setOpenId} />
      <div className="flex flex-wrap gap-1.5">
        {items.map(([k, l]) => (
          <button key={k} onClick={() => setSub('shop', k)} className={cx('rounded-full border px-4 min-h-[40px] text-sm', sub === k ? 'border-acc bg-acc/10' : 'border-line text-mute hover:text-ink')}>
            {l}
          </button>
        ))}
      </div>
      {sub === 'mine' ? (
        <Mine onOpen={setOpenId} />
      ) : (
        <>
          <div className="text-sm text-mute">{CAT_NOTE[sub]}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {SHOP.filter((x) => x.cat === sub).map((x) => (
              <ProductCard key={x.id} x={x} onOpen={() => setOpenId(x.id)} />
            ))}
          </div>
        </>
      )}
      <ProductSheet id={openId} onClose={() => setOpenId(null)} onBought={(id) => { setOpenId(null); setBought(id); }} />
      <BoughtSheet id={bought} onClose={() => setBought(null)} />
    </>
  );
}

const CAT_NOTE: Record<ShopCat, string> = {
  car: 'Машина — расход, а не вложение: дешевеет и требует денег на страховку, топливо и сервис. Зато снижает стресс и добавляет статуса. Исключения есть: классика и некоторые спорткары держат цену.',
  home: 'Дом можно купить с ипотекой, жить в нём (аренда больше не нужна) или сдавать. Чем дороже дом, тем ниже доходность аренды и выше расходы на обслуживание.',
  yacht: 'Яхта — самая дорогая игрушка: содержание 8–10% цены в год. Чартер в сезон (недели 20–38) отбивает часть расходов, но не всё.',
};

function StatusCard() {
  const s = useGame((x) => x.game!);
  const pts = statusPoints(s);
  const lv = statusLevel(pts);
  const relief = comfortRelief(s);
  let upkeep = 0;
  for (const it of s.player.items) {
    const m = modelOf(it);
    if (m) upkeep += upkeepMonthly(s, m);
  }
  for (const p of s.properties) {
    const h = homeOf(p);
    if (h) upkeep += upkeepMonthly(s, h);
  }
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs text-mute">Статус</div>
          <div className="text-2xl font-bold">{lv.label}</div>
          <div className="text-xs text-mute num">{pts.toFixed(1).replace('.', ',')} очков{lv.next ? ` · до «${lv.next.label}» ${(lv.next.min - pts).toFixed(1).replace('.', ',')}` : ''}</div>
        </div>
        <div className="text-right text-sm">
          <div className="text-mute text-xs">Комфорт</div>
          <div className="num">{relief > 0 ? `−${relief.toFixed(2).replace('.', ',')}` : '0'} стресса в неделю</div>
          <div className="text-mute text-xs mt-1">Содержание</div>
          <div className="num"><M v={upkeep} /> в мес.</div>
        </div>
      </div>
      {lv.next && <div className="mt-3"><Bar v={pts - lv.min} max={lv.next.min - lv.min} /></div>}
    </Card>
  );
}

export function DreamCard({ onOpen, compact }: { onOpen?: (id: string) => void; compact?: boolean }) {
  const s = useGame((x) => x.game!);
  const setTab = useGame((x) => x.setTab);
  const id = s.player.dream;
  if (!id || !SHOP_ITEM[id]) {
    if (compact) {
      return (
        <Card className="cursor-pointer" onClick={() => setTab('shop')}>
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-acc/15 text-2xl">★</div>
            <div>
              <div className="font-semibold">Выберите мечту</div>
              <div className="text-sm text-mute">Машина, дом или яхта. Покажем, сколько осталось копить.</div>
            </div>
          </div>
        </Card>
      );
    }
    return null;
  }
  const x = SHOP_ITEM[id];
  const price = shopPrice(s, x);
  const have = spendable(s);
  const eta = monthsToAfford(s, price);
  return (
    <Card className="cursor-pointer" onClick={() => (onOpen ? onOpen(x.id) : setTab('shop'))}>
      <div className="grid grid-cols-[112px_minmax(0,1fr)] sm:grid-cols-[160px_minmax(0,1fr)] gap-3 items-center">
        <ShopPhoto x={x} />
        <div className="min-w-0">
          <div className="text-xs text-acc">★ Мечта</div>
          <div className="font-bold truncate">{shopTitle(x)}</div>
          <div className="text-sm text-mute"><M v={price} /> · {etaText(eta, s, price)}</div>
          <div className="mt-2"><Bar v={Math.min(have, price)} max={price} /></div>
          <div className="mt-1 text-xs text-mute num">{pct(Math.min(1, have / price), 0)} · можно собрать {money(have, s.profile, { compact: true })}</div>
        </div>
      </div>
    </Card>
  );
}

function ProductCard({ x, onOpen }: { x: ShopItem; onOpen: () => void }) {
  const s = useGame((g) => g.game!);
  const price = shopPrice(s, x);
  const eta = monthsToAfford(s, price);
  const owned = x.cat === 'home' ? s.properties.filter((p) => p.homeId === x.id).length : s.player.items.filter((i) => i.model === x.id).length;
  return (
    <button onClick={onOpen} className="text-left rounded-3xl border border-line bg-panel p-3 hover:border-acc/60 transition-colors">
      <ShopPhoto x={x} />
      <div className="mt-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs text-mute">{x.cls}</div>
          <div className="font-bold leading-tight">{shopTitle(x)}</div>
        </div>
        <div className="flex gap-1 shrink-0">
          {s.player.dream === x.id && <Pill tone="acc">★</Pill>}
          {owned > 0 && <Pill tone="up">{owned > 1 ? `есть ×${owned}` : 'есть'}</Pill>}
        </div>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="text-lg font-bold num">{money(price, s.profile, { compact: true })}</div>
        <div className={cx('text-xs', eta === 0 ? 'text-up' : 'text-mute')}>{etaText(eta, s, price)}</div>
      </div>
      <div className="mt-1 text-xs text-mute">Содержание {money(upkeepMonthly(s, x), s.profile, { compact: true })}/мес · статус +{x.prestige}</div>
    </button>
  );
}

function ProductSheet({ id, onClose, onBought }: { id: string | null; onClose: () => void; onBought: (id: string) => void }) {
  const x = id ? SHOP_ITEM[id] : null;
  return (
    <Sheet open={!!x} onClose={onClose} title={x ? shopTitle(x) : ''} wide>
      {x && <ProductBody key={x.id} x={x} onBought={onBought} />}
    </Sheet>
  );
}

function ProductBody({ x, onBought }: { x: ShopItem; onBought: (id: string) => void }) {
  const s = useGame((g) => g.game!);
  const act = useGame((g) => g.act);
  const price = shopPrice(s, x);
  const canLoan = x.cat !== 'yacht';
  const [pay, setPay] = useState<'cash' | 'loan'>('cash');
  const [downPct, setDownPct] = useState(x.cat === 'home' ? 0.3 : 0.3);
  const [months, setMonths] = useState(x.cat === 'home' ? 240 : 60);
  const [living, setLiving] = useState(x.cat === 'home' && !s.properties.some((p) => p.living));
  const action: Action = {
    t: 'shopBuy', id: x.id, living: x.cat === 'home' ? living : undefined,
    ...(pay === 'loan' ? { loan: true, down: Math.round(price * downPct), months } : {}),
  };
  const pv = useMemo(() => previewAction(s, action), [s, x.id, pay, downPct, months, living]); // eslint-disable-line react-hooks/exhaustive-deps
  const upkeep = upkeepMonthly(s, x);
  const years = 5;
  const after = x.cat === 'home' ? price : Math.round(price * (1 - x.hit) * Math.pow(1 - x.dep, years));
  const fees = x.cat === 'home' ? Math.round(price * 0.01) : 0;
  const own5 = upkeep * 12 * years + (price - after) + fees;
  const rent = x.cat === 'home' ? Math.round((price * (x.yieldG ?? 0.04)) / 12 * 0.95) : 0;
  const charterYear = x.charterWeek ? Math.round(price * x.charterWeek * (CHARTER_SEASON[1] - CHARTER_SEASON[0] + 1) * 0.65 * 0.72) : 0;
  const buy = () => {
    const r = act(action);
    if (r.ok) onBought(x.id);
  };
  return (
    <div className="space-y-4">
      <ShopPhoto x={x} tall />
      <div className="flex flex-wrap items-center gap-2">
        <Pill>{x.cls}</Pill>
        <Pill tone="acc">статус +{x.prestige}</Pill>
        <Pill tone="up">−{x.comfort.toFixed(2).replace('.', ',')} стресса в неделю</Pill>
      </div>
      <p className="text-sm leading-relaxed">{x.text}</p>
      <ul className="grid gap-1 sm:grid-cols-3 text-sm">
        {x.specs.map((sp) => (
          <li key={sp} className="rounded-xl bg-panel2 px-3 py-2">{sp}</li>
        ))}
      </ul>

      <div className="rounded-2xl border border-line p-3 space-y-1 text-sm">
        <Row l="Цена" r={<b><M v={price} /></b>} />
        {x.hit > 0 && <Row l="Стоит сразу после покупки" r={<M v={Math.round(price * (1 - x.hit))} />} sub={`наценка продавца ${pct(x.hit, 0)}`} />}
        {fees > 0 && <Row l="Оформление сделки" r={<M v={fees} />} />}
        <Row l={x.cat === 'yacht' ? 'Содержание: причал, экипаж, топливо' : x.cat === 'home' ? 'Обслуживание дома' : 'Страховка, топливо, сервис'} r={<><M v={upkeep} /> в мес.</>} />
        <Row l="Цена со временем" r={<span className="text-mute">{depText(x)}</span>} />
        {x.cat === 'home' && <Row l="Если сдавать" r={<><M v={rent} /> в мес.</>} sub={`доходность ${pct(x.yieldG ?? 0, 1)} минус обслуживание`} />}
        {x.cat === 'yacht' && <Row l="Чартер в сезон" r={<>≈ <M v={charterYear} /> в год</>} sub="при загрузке 65%, после комиссии агентства" />}
        <Row l={`Владение ${years} лет обойдётся в`} r={<b className="text-warn"><M v={own5} /></b>} sub={x.cat === 'home' ? 'обслуживание и оформление, без учёта роста цен' : 'износ плюс содержание, в сегодняшних ценах'} />
      </div>

      {canLoan && (
        <div className="space-y-3">
          <Seg items={[['cash', 'Сразу'], ['loan', x.cat === 'home' ? 'Ипотека' : 'Автокредит']]} value={pay} onChange={setPay} />
          {pay === 'loan' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                <div className="mb-1 text-mute">Первый взнос: {pct(downPct, 0)} · {money(Math.round(price * downPct), s.profile, { compact: true })}</div>
                <input type="range" min={0.2} max={0.9} step={0.05} value={downPct} onChange={(e) => setDownPct(Number(e.target.value))} className="w-full accent-[var(--acc,#36d1a0)]" />
              </label>
              <div className="text-sm">
                <div className="mb-1 text-mute">Срок</div>
                <Seg<number> items={(x.cat === 'home' ? [[120, '10 лет'], [240, '20 лет'], [360, '30 лет']] : [[36, '3 года'], [60, '5 лет'], [84, '7 лет']]) as [number, string][]} value={months} onChange={setMonths} />
              </div>
            </div>
          )}
        </div>
      )}
      {x.cat === 'home' && (
        <Seg items={[['live', 'Жить в нём'], ['rent', 'Сдавать']]} value={living ? 'live' : 'rent'} onChange={(v) => setLiving(v === 'live')} />
      )}

      <PreviewBox pv={pv} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" disabled={!!pv.error} onClick={buy}>Купить за {money(pay === 'loan' ? Math.round(price * downPct) + fees : price + fees, s.profile, { compact: true })}</Btn>
        <Btn kind="soft" onClick={() => act({ t: 'dream', id: s.player.dream === x.id ? null : x.id }, true)}>{s.player.dream === x.id ? '★ Это моя мечта' : '☆ Сделать мечтой'}</Btn>
      </div>
    </div>
  );
}

function BoughtSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const x = id ? SHOP_ITEM[id] : null;
  return (
    <Sheet open={!!x} onClose={onClose} title={x ? (x.cat === 'home' ? 'Ключи ваши!' : x.cat === 'yacht' ? 'Добро пожаловать на борт!' : 'Поздравляем с покупкой!') : ''}>
      {x && (
        <div className="space-y-3">
          <ShopPhoto x={x} tall />
          <div className="text-lg font-bold">{shopTitle(x)}</div>
          <div className="text-sm text-mute">Статус +{x.prestige}, стресс будет снижаться быстрее. Не забывайте про содержание: оно списывается с карты каждый месяц.</div>
          <Btn kind="primary" onClick={onClose}>Отлично</Btn>
        </div>
      )}
    </Sheet>
  );
}

function Mine({ onOpen }: { onOpen: (id: string) => void }) {
  const s = useGame((x) => x.game!);
  const items = s.player.items.filter((i) => i.model);
  const homes = s.properties.filter((p) => p.kind === 'home');
  if (!items.length && !homes.length) return <Empty>Пока ничего нет. Загляните в автосалон: даже «Заря» — уже своя машина.</Empty>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {homes.map((p) => <MyHome key={p.id} p={p} onOpen={onOpen} />)}
      {items.map((it) => <MyItem key={it.id} it={it} onOpen={onOpen} />)}
    </div>
  );
}

function MyItem({ it, onOpen }: { it: StatusItem; onOpen: (id: string) => void }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const m = modelOf(it)!;
  const [sure, setSure] = useState(false);
  const loan = it.loanId ? s.loans.find((l) => l.id === it.loanId && !l.closed) : undefined;
  return (
    <Card>
      <button className="block w-full" onClick={() => onOpen(m.id)}><ShopPhoto x={m} /></button>
      <div className="mt-2 font-bold">{it.name}</div>
      <div className="text-xs text-mute">куплено {dateStr(it.boughtWeek)}{it.paid ? <> за {money(it.paid, s.profile, { compact: true })}</> : null}</div>
      <div className="mt-2 space-y-0.5 text-sm">
        <Row l="Стоит сейчас" r={<M v={it.value} />} />
        <Row l="Содержание" r={<><M v={upkeepMonthly(s, m)} />/мес</>} />
        {loan && <Row l="Остаток автокредита" r={<M v={loan.balance} />} />}
      </div>
      {it.kind === 'yacht' && (
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!it.charter} onChange={(e) => act({ t: 'charter', id: it.id, on: e.target.checked })} />
          Сдавать в чартер в сезон {it.charter ? `· заработано ${money(s.stats.charterIncome ?? 0, s.profile, { compact: true })}` : ''}
        </label>
      )}
      <div className="mt-3 flex gap-2">
        {sure ? (
          <>
            <Btn small kind="danger" onClick={() => act({ t: 'sellItem', id: it.id })}>Продать за {money(Math.round(it.value * 0.97), s.profile, { compact: true })}</Btn>
            <Btn small onClick={() => setSure(false)}>Отмена</Btn>
          </>
        ) : (
          <Btn small kind="soft" onClick={() => setSure(true)}>Продать</Btn>
        )}
      </div>
    </Card>
  );
}

function MyHome({ p, onOpen }: { p: Property; onOpen: (id: string) => void }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const h = homeOf(p)!;
  return (
    <Card>
      <button className="block w-full" onClick={() => onOpen(h.id)}><ShopPhoto x={h} /></button>
      <div className="mt-2 flex items-center justify-between gap-2">
        <b>{p.name}</b>
        {p.living ? <Pill tone="acc">вы живёте здесь</Pill> : p.tenant ? <Pill tone="up">сдан</Pill> : p.sale ? <Pill tone="warn">на продаже</Pill> : <Pill tone="warn">пустует</Pill>}
      </div>
      <div className="mt-2 space-y-0.5 text-sm">
        <Row l="Стоит сейчас" r={<M v={p.value} />} />
        <Row l="Обслуживание" r={<><M v={upkeepMonthly(s, h)} />/мес</>} />
        {p.tenant && <Row l="Арендатор платит" r={<><M v={p.tenant.rent} />/мес</>} />}
        {!p.living && !p.tenant && <Row l="Рыночная аренда" r={<><M v={marketRent(s, p)} />/мес</>} />}
        {p.mortgageId && <Row l="Остаток ипотеки" r={<M v={s.loans.find((l) => l.id === p.mortgageId)?.balance ?? 0} />} />}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {!p.living && !p.sale && <Btn small kind="soft" onClick={() => act({ t: 'moveIn', id: p.id })}>Переехать сюда</Btn>}
        {p.sale ? (
          <Btn small kind="soft" onClick={() => act({ t: 'propSell', id: p.id, urgent: false })}>Снять с продажи</Btn>
        ) : (
          <>
            <Btn small kind="soft" onClick={() => act({ t: 'propSell', id: p.id, urgent: false })}>Продать (1–4 мес.)</Btn>
            <Btn small kind="danger" onClick={() => act({ t: 'propSell', id: p.id, urgent: true })}>Срочно −10–25%</Btn>
          </>
        )}
      </div>
    </Card>
  );
}
