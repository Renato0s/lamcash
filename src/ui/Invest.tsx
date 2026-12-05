import { useMemo, useState } from 'react';
import { useGame } from '../store/game';
import { Btn, Card, Empty, M, MoneyInput, Pill, Row, Stat, Tabs, Term, cx, inputCls, Field, Seg } from './kit';
import { Spark, LineChart } from './charts';
import { SECTOR_LABEL } from '../config/market';
import { annualEarnings, brokerState, bondYield, duration, holdingPrice, holdingValue, MARGIN_MAINT } from '../engine/market';
import { money, pct, num } from '../i18n/format';
import { unlocked } from '../engine/valuation';
import { PROFILES } from '../config/profiles';
import type { Cur, Holding, Sector } from '../engine/types';

type Sub = 'market' | 'portfolio' | 'bonds' | 'funds' | 'fx' | 'crypto' | 'orders';

export function Invest() {
  const s = useGame((x) => x.game!);
  const sub = (useGame((x) => x.sub.invest) ?? 'market') as Sub;
  const setSub = useGame((x) => x.setSub);
  if (s.rules.noMarket) return <Empty>В этом сценарии биржа закрыта. Валюта и крипта тоже недоступны.</Empty>;
  return (
    <>
      <Tabs<Sub>
        value={sub}
        onChange={(v) => setSub('invest', v)}
        items={[
          ['market', 'Акции'],
          ['portfolio', 'Портфель'],
          ['funds', 'Фонды и золото'],
          ['bonds', 'Облигации'],
          ['fx', 'Валюта'],
          ['crypto', 'Крипта'],
          ['orders', 'Заявки'],
        ]}
      />
      <BrokerBar />
      {sub === 'market' && <Market />}
      {sub === 'portfolio' && <Portfolio />}
      {sub === 'bonds' && <Bonds />}
      {sub === 'funds' && <Funds />}
      {sub === 'fx' && <Fx />}
      {sub === 'crypto' && <Crypto />}
      {sub === 'orders' && <Orders />}
    </>
  );
}

export function useBroker() {
  const s = useGame((x) => x.game!);
  const accs = s.accounts.filter((a) => (a.kind === 'broker' || a.kind === 'iis') && !a.closed);
  const [sel, setSel] = useState<string | null>(null);
  const cur = accs.find((a) => a.id === sel) ?? accs[0];
  return { accs, acc: cur, setSel };
}

function BrokerBar() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const { accs } = useBroker();
  const [amt, setAmt] = useState(0);
  const [to, setTo] = useState<string | null>(null);
  const card = s.accounts.find((a) => a.kind === 'card')!;
  const P = PROFILES[s.profile];
  if (!accs.length)
    return (
      <Card title="Для покупки бумаг нужен брокерский счёт">
        <div className="text-sm text-mute mb-3">
          Обычный счёт без ограничений или <Term id="iis">{P.iis.name}</Term>: вычет {Math.round(P.iis.deduction * 100)}% от взносов и без налога на прибыль, но вывод без потерь только через {P.iis.lockYears} года.
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn kind="primary" onClick={() => act({ t: 'openBroker' })}>Открыть брокерский</Btn>
          <Btn onClick={() => act({ t: 'openBroker', iis: true })}>Открыть {P.iis.name}</Btn>
        </div>
      </Card>
    );
  const target = accs.find((a) => a.id === to) ?? accs[0];
  return (
    <Card>
      <div className="flex flex-wrap gap-4">
        {accs.map((a) => {
          const st = brokerState(s, a.id);
          return (
            <div key={a.id} className="min-w-[140px]">
              <div className="text-xs text-mute">{a.name}</div>
              <div className="font-semibold num">
                <M v={a.bal} /> <span className="text-xs text-mute">свободно</span>
              </div>
              {(st.cash < 0 || st.short > 0) && (
                <div className={cx('text-xs num', st.level < MARGIN_MAINT * 1.6 ? 'text-down' : 'text-mute')}>
                  <Term id="margin">Маржа</Term> {Math.round(st.level * 100)}%
                </div>
              )}
            </div>
          );
        })}
        {!accs.some((a) => a.kind === 'iis') && <Btn small kind="soft" onClick={() => act({ t: 'openBroker', iis: true })}>+ {P.iis.name}</Btn>}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <MoneyInput value={amt} onChange={setAmt} max={card.bal} />
        {accs.length > 1 && <Seg items={accs.map((a) => [a.id, a.kind === 'iis' ? 'ИИС' : 'Брокер'] as [string, string])} value={target.id} onChange={setTo} />}
        <div className="flex gap-2">
          <Btn kind="soft" disabled={!amt} onClick={() => act({ t: 'transfer', from: card.id, to: target.id, amt }).ok && setAmt(0)}>Пополнить</Btn>
          <Btn disabled={!amt} onClick={() => act({ t: 'transfer', from: target.id, to: card.id, amt }).ok && setAmt(0)}>Вывести</Btn>
        </div>
      </div>
    </Card>
  );
}

function Market() {
  const s = useGame((x) => x.game!);
  const open = useGame((x) => x.open);
  const [sector, setSector] = useState<Sector | 'all' | 'mine'>('all');
  const [sort, setSort] = useState<'cap' | 'chg' | 'pe' | 'div'>('cap');
  const rows = useMemo(() => {
    let list = s.companies.filter((c) => !c.isPlayer);
    if (sector === 'mine') list = list.filter((c) => s.holdings.some((h) => h.kind === 'stock' && h.ref === c.id));
    else if (sector !== 'all') list = list.filter((c) => c.sector === sector);
    const m = list.map((c) => {
      const e = annualEarnings(c);
      const cap = c.price * c.shares;
      const prev = c.history[c.history.length - 2] ?? c.price;
      return { c, cap, pe: e > 0 ? cap / e : null, chg: prev ? c.price / prev - 1 : 0, div: c.price ? (c.lastDiv * 4) / c.price : 0 };
    });
    m.sort((a, b) => (sort === 'cap' ? b.cap - a.cap : sort === 'chg' ? b.chg - a.chg : sort === 'pe' ? (a.pe ?? 999) - (b.pe ?? 999) : b.div - a.div));
    return m;
  }, [s, sector, sort]);
  return (
    <Card title={<>Индекс <span className="num">{num(s.market.index, 0)}</span></>} right={<Spark values={s.market.indexHistory.slice(-52)} w={90} />}>
      <div className="flex flex-col gap-2 mb-3">
        <div className="scroll-x no-scrollbar flex gap-1">
          {(['all', 'mine', ...Object.keys(SECTOR_LABEL)] as (Sector | 'all' | 'mine')[]).map((k) => (
            <button key={k} onClick={() => setSector(k)} className={cx('shrink-0 rounded-full border px-3 py-1 text-xs', sector === k ? 'border-acc text-ink' : 'border-line text-mute')}>
              {k === 'all' ? 'Все' : k === 'mine' ? 'Мои' : SECTOR_LABEL[k as Sector]}
            </button>
          ))}
        </div>
        <div className="flex gap-1 text-xs text-mute items-center">
          Сортировка:
          {(
            [
              ['cap', 'размер'],
              ['chg', 'за неделю'],
              ['pe', 'P/E'],
              ['div', 'дивиденды'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setSort(k)} className={cx('rounded px-2 py-0.5', sort === k ? 'bg-panel2 text-ink' : '')}>{l}</button>
          ))}
        </div>
      </div>
      <div className="divide-y divide-line/60">
        {rows.map(({ c, pe, chg, div }) => (
          <button key={c.id} onClick={() => open({ k: 'stock', id: c.id })} className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] sm:grid-cols-[minmax(0,1fr)_72px_70px_60px_auto] items-center gap-3 py-2.5 text-left hover:bg-panel2/40 rounded-lg px-1">
            <div className="min-w-0">
              <div className="font-semibold">{c.ticker} {c.status === 'bankrupt' && <Pill tone="down">банкрот</Pill>}</div>
              <div className="text-xs text-mute truncate">{c.name} · {SECTOR_LABEL[c.sector]}</div>
            </div>
            <div className="hidden sm:block"><Spark values={c.history.slice(-26)} /></div>
            <div className="hidden sm:block text-xs text-mute text-right num">{pe ? 'P/E ' + pe.toFixed(1) : 'убыток'}<br />{div > 0 ? 'див ' + pct(div, 1) : ''}</div>
            <div className="text-right num font-medium">{money(c.price, s.profile, { cents: c.price < 10000 })}</div>
            <div className={cx('text-right num text-sm w-16', chg > 0 ? 'text-up' : chg < 0 ? 'text-down' : 'text-mute')}>{pct(chg, 1, true)}</div>
          </button>
        ))}
      </div>
    </Card>
  );
}

const KIND_LABEL: Record<Holding['kind'], string> = { stock: 'Акции', bond: 'Облигации', fund: 'Фонды', gold: 'Золото', crypto: 'Крипта', p2p: 'P2P', venture: 'Венчур' };

export function holdingName(s: ReturnType<typeof useGame.getState>['game'], h: Holding): string {
  if (!s) return '';
  if (h.kind === 'stock') return s.companies.find((c) => c.id === h.ref)?.ticker ?? '?';
  if (h.kind === 'bond') return s.market.bonds.find((b) => b.id === h.ref)?.name ?? 'Облигация';
  if (h.kind === 'fund') return h.ref === 'index' ? 'Фонд на индекс' : h.ref === 'bonds' ? 'Фонд облигаций' : 'Фонд золота';
  if (h.kind === 'gold') return 'Золото, граммы';
  if (h.kind === 'crypto') return s.market.coins.find((c) => c.id === h.ref)?.ticker ?? 'Монета';
  if (h.kind === 'p2p') return 'P2P-займы';
  return 'Доля в стартапе';
}

function Portfolio() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const open = useGame((x) => x.open);
  const hs = s.holdings.filter((h) => h.kind !== 'p2p' && h.kind !== 'venture');
  const total = hs.reduce((a, h) => a + holdingValue(s, h), 0);
  const cost = hs.reduce((a, h) => a + (h.qty > 0 ? h.cost : -h.cost), 0);
  if (!hs.length) return <Empty>Портфель пуст. Начните с фонда на индекс: одна покупка — весь рынок.</Empty>;
  return (
    <Card title="Портфель" right={<><M v={total} /> · <M v={total - cost} sign color /></>}>
      {hs.map((h) => {
        const v = holdingValue(s, h);
        const pnl = h.qty > 0 ? v - h.cost : -h.cost - v;
        const qtyStr = h.kind === 'crypto' ? num(h.qty / 1e4, 4) : num(h.qty);
        return (
          <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-line/50 last:border-0">
            <button className="min-w-0 text-left" onClick={() => h.kind === 'stock' && open({ k: 'stock', id: h.ref })}>
              <div className="font-medium">{holdingName(s, h)} {h.qty < 0 && <Pill tone="warn">шорт</Pill>} {s.accounts.find((a) => a.id === h.acc)?.kind === 'iis' && <Pill>ИИС</Pill>}</div>
              <div className="text-xs text-mute num">{KIND_LABEL[h.kind]} · {qtyStr} шт. · средняя {money(Math.round(Math.abs(h.cost / (h.kind === 'crypto' ? h.qty / 1e4 : h.qty))), s.profile)}</div>
            </button>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <M v={v} className="font-medium" />
                <div><M v={pnl} sign color className="text-xs" /></div>
              </div>
              <Btn small kind="soft" onClick={() => act({ t: 'sell', holdingId: h.id, qty: Math.abs(h.qty) })}>{h.qty < 0 ? 'Закрыть' : 'Продать всё'}</Btn>
            </div>
          </div>
        );
      })}
      <div className="mt-2 text-xs text-mute">Налог {Math.round(PROFILES[s.profile].capGainsTax * 100)}% с прибыли удерживается при продаже (кроме ИИС). Комиссия брокера 0,1%, плюс спред.</div>
    </Card>
  );
}

function BuyBox({ kind, refId, unitPrice, unitLabel, minQty = 1, scale = 1 }: { kind: Holding['kind']; refId: string; unitPrice: number; unitLabel: string; minQty?: number; scale?: number }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const { accs, acc, setSel } = useBroker();
  const [qty, setQty] = useState(minQty);
  if (kind !== 'crypto' && !acc) return <div className="text-xs text-mute">Откройте брокерский счёт выше.</div>;
  const cost = Math.round((unitPrice * qty) / scale);
  return (
    <div className="flex flex-wrap items-end gap-2 mt-2">
      {kind !== 'crypto' && accs.length > 1 && <Seg items={accs.map((a) => [a.id, a.kind === 'iis' ? 'ИИС' : 'Брокер'] as [string, string])} value={acc!.id} onChange={setSel} />}
      <input type="number" min={minQty} step={minQty} className={inputCls + ' w-28 num'} value={qty / scale} onChange={(e) => setQty(Math.max(0, Math.round(Number(e.target.value) * scale)))} aria-label={unitLabel} />
      <span className="text-sm text-mute pb-3">{unitLabel} ≈ <M v={cost} /></span>
      <Btn kind="primary" small onClick={() => act({ t: 'buy', acc: kind === 'crypto' ? s.accounts[0].id : acc!.id, kind, ref: refId, qty })}>Купить</Btn>
    </div>
  );
}

function Funds() {
  const s = useGame((x) => x.game!);
  const m = s.market;
  const funds: [string, string, number, string][] = [
    ['index', 'Фонд на индекс', m.indexFundNav, 'Все акции индекса, дивиденды реинвестируются. Комиссия 0,7% в год.'],
    ['bonds', 'Фонд облигаций', m.bondFundNav, 'Облигации со сроком около 5 лет. Дешевеет при росте ставок.'],
    ['gold', 'Фонд золота', m.goldFundNav, 'Повторяет цену золота. Комиссия 0,5% в год.'],
  ];
  return (
    <>
      {funds.map(([id, name, nav, desc]) => (
        <Card key={id} title={<Term id={id === 'index' ? 'etf' : id === 'gold' ? 'gold' : 'bond'}>{name}</Term>} right={<M v={nav} />}>
          <div className="text-sm text-mute">{desc}</div>
          <BuyBox kind="fund" refId={id} unitPrice={nav} unitLabel="паёв" />
        </Card>
      ))}
      <Card title="Физическое золото" right={<>{money(m.gold, s.profile)} / г</>}>
        <LineChart height={140} lines={[{ data: m.goldHistory.map((v, i) => ({ w: s.week - (m.goldHistory.length - 1) + i, v: v / 100 })), color: 'rgb(229,185,78)' }]} />
        <div className="text-sm text-mute">Спред при покупке и продаже 1%. Растёт в кризисы и при девальвации.</div>
        <BuyBox kind="gold" refId="gold" unitPrice={m.gold} unitLabel="грамм" minQty={10} />
      </Card>
    </>
  );
}

function Bonds() {
  const s = useGame((x) => x.game!);
  return (
    <Card title={<Term id="bond">Облигации</Term>} right={<span className="text-xs">номинал {money(s.market.bonds[0]?.face ?? 0, s.profile)}</span>}>
      <div className="text-sm text-mute mb-3">
        <Term id="ytm">Доходность</Term> выше у ненадёжных эмитентов. <Term id="duration">Дюрация</Term> показывает, насколько упадёт цена при росте ставки на 1 п.п.
      </div>
      {s.market.bonds
        .filter((b) => b.status === 'active')
        .map((b) => {
          const y = bondYield(s, b);
          const d = duration(s, b);
          const years = (b.maturity - s.week) / 52;
          return (
            <div key={b.id} className="py-2.5 border-b border-line/50 last:border-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <b>{b.name}</b> <Pill tone={['BB', 'B'].includes(b.rating) ? 'down' : b.rating === 'BBB' ? 'warn' : 'mute'}>{b.issuer === 'gov' ? 'гос' : b.rating}</Pill>
                </div>
                <div className="num text-sm">
                  {money(b.price, s.profile)} · доходн. <b>{pct(y, 1)}</b>
                </div>
              </div>
              <div className="text-xs text-mute num">
                купон {pct(b.coupon, 1)} · погашение через {years.toFixed(1)} г. · дюрация {d.toFixed(1)} г.
              </div>
              <BuyBox kind="bond" refId={b.id} unitPrice={b.price} unitLabel="шт." />
            </div>
          );
        })}
    </Card>
  );
}

function Fx() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const P = PROFILES[s.profile];
  const [cur, setCur] = useState<Cur>(P.foreign[0]);
  const [amt, setAmt] = useState(0);
  const fxAcc = s.accounts.find((a) => a.kind === 'fx' && a.cur === cur && !a.closed);
  const rate = s.macro.fx[cur];
  const hist = s.history.map((h) => ({ w: h.w, v: h.fx }));
  return (
    <Card title={<Term id="devaluation">Валюта</Term>} right={<span className="num">1 {cur} = {money(Math.round(rate * 100), s.profile, { cents: true })}</span>}>
      {P.foreign.length > 1 && <Seg items={P.foreign.map((c) => [c, c] as [Cur, string])} value={cur} onChange={setCur} />}
      {cur === P.foreign[0] && hist.length > 2 && <LineChart height={140} lines={[{ data: hist, color: 'rgb(201,162,39)' }]} />}
      <div className="text-sm text-mute my-2">Курс обменника хуже биржевого на 1,5% в обе стороны. Валюта защищает от девальвации, но в спокойные годы проигрывает вкладу.</div>
      <Field label={`Сумма в ${cur}`}>
        <MoneyInput value={amt} onChange={setAmt} />
      </Field>
      <div className="mt-2 flex flex-wrap gap-2 items-center">
        <Btn kind="primary" disabled={!amt} onClick={() => act({ t: 'fxBuy', cur, amt }).ok && setAmt(0)}>Купить за {money(Math.round(amt * rate * 1.015), s.profile)}</Btn>
        <Btn disabled={!amt || !fxAcc} onClick={() => act({ t: 'fxSell', cur, amt }).ok && setAmt(0)}>Продать</Btn>
        {fxAcc && <span className="text-sm text-mute num">На счёте {(fxAcc.bal / 100).toLocaleString('ru-RU')} {cur}</span>}
      </div>
    </Card>
  );
}

function Crypto() {
  const s = useGame((x) => x.game!);
  return (
    <>
      <div className="rounded-xl border border-warn/30 bg-warn/5 p-3 text-sm">
        <Term id="crypto">Криптовалюты</Term> не приносят денежного потока. Падения на 70–80% бывают раз в несколько лет, новые токены часто оказываются скамом. Комиссия биржи 1,5%.
      </div>
      {s.market.coins.map((c) => (
        <Card key={c.id} title={<>{c.ticker} <span className="text-mute font-normal">{c.name}</span> {c.status === 'dead' && <Pill tone="down">мёртв</Pill>}</>} right={<M v={c.price} />}>
          <LineChart height={120} lines={[{ data: c.history.slice(-156).map((v, i, arr) => ({ w: s.week - arr.length + 1 + i, v: v / 100 })), color: 'rgb(224,123,57)' }]} />
          {c.status === 'active' && <BuyBox kind="crypto" refId={c.id} unitPrice={c.price} unitLabel="монет" scale={1e4} minQty={c.price > 1e6 ? 10 : 1e4} />}
        </Card>
      ))}
    </>
  );
}

function Orders() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  if (!s.orders.length) return <Empty>Активных заявок нет. <Term id="limit">Лимитную</Term> или <Term id="stop">стоп-заявку</Term> можно выставить в карточке акции.</Empty>;
  return (
    <Card title="Заявки" right="живут 13 недель">
      {s.orders.map((o) => {
        const c = s.companies.find((x) => x.id === o.ref)!;
        return (
          <Row
            key={o.id}
            l={<>{o.type === 'limit' ? 'Лимит' : 'Стоп'} · {o.side === 'buy' ? 'покупка' : 'продажа'} {c.ticker} × {o.qty}</>}
            sub={<>по {money(o.price, s.profile)} · сейчас {money(c.price, s.profile)}</>}
            r={<Btn small kind="soft" onClick={() => act({ t: 'cancelOrder', id: o.id })}>Отменить</Btn>}
          />
        );
      })}
    </Card>
  );
}

export function MarginInfo() {
  const s = useGame((x) => x.game!);
  return unlocked(s, 'margin') ? null : <div className="text-xs text-mute">Плечо и шорты откроются на уровне «Предприниматель».</div>;
}

export { Stat, holdingPrice };
