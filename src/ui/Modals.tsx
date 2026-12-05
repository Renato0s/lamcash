import { useMemo, useState } from 'react';
import { useGame, type Modal } from '../store/game';
import { Btn, Card, M, Pill, Row, Sheet, Field, inputCls, MoneyInput, Seg, cx, Term } from './kit';
import { Candles } from './charts';
import { BizSheet } from './Business';
import { useBroker } from './Invest';
import { EVENT } from '../config/events';
import { TERM } from '../config/glossary';
import { SECTOR_LABEL } from '../config/market';
import { annualEarnings, brokerState, sectorPE, MARGIN_MAINT } from '../engine/market';
import { money, pct, tr, fillEvent, dateStr, weeks, shortDate } from '../i18n/format';
import { unlocked } from '../engine/valuation';
import type { Company, Effect, GameState, Tx } from '../engine/types';

export function Modals() {
  const m = useGame((x) => x.modal);
  const open = useGame((x) => x.open);
  const s = useGame((x) => x.game);
  if (!s) return null;
  const close = () => open(null);
  if (s.gameOver) return <GameOver />;
  return (
    <Sheet open={!!m} onClose={close} wide={m?.k === 'stock' || m?.k === 'biz' || m?.k === 'ledger'} title={m ? title(s, m) : ''}>
      {m?.k === 'stock' && <Stock id={m.id} />}
      {m?.k === 'biz' && <BizSheet id={m.id} />}
      {m?.k === 'event' && <EventView iid={m.iid} />}
      {m?.k === 'review' && <ReviewView />}
      {m?.k === 'year' && <YearView />}
      {m?.k === 'week' && <WeekView />}
      {m?.k === 'contract' && <Contract m={m} />}
      {m?.k === 'term' && <TermView id={m.id} />}
      {m?.k === 'ledger' && <Ledger />}
    </Sheet>
  );
}

function title(s: GameState, m: Modal): React.ReactNode {
  switch (m.k) {
    case 'stock': {
      const c = s.companies.find((x) => x.id === m.id);
      return c ? `${c.ticker} · ${c.name}` : 'Акция';
    }
    case 'biz':
      return s.businesses.find((b) => b.id === m.id)?.name ?? 'Бизнес';
    case 'event': {
      const ev = s.events.active.find((e) => e.iid === m.iid);
      return ev ? EVENT[ev.eventId].title : 'Событие';
    }
    case 'review':
      return 'Разбор полётов';
    case 'year':
      return `Итоги ${s.yearReports[s.yearReports.length - 1]?.year ?? ''} года`;
    case 'week':
      return 'Что произошло за неделю';
    case 'contract':
      return m.title;
    case 'term':
      return TERM[m.id]?.term ?? 'Справка';
    case 'ledger':
      return 'Журнал операций';
  }
}

// ───────── акция ─────────
const PL_LABEL: Record<keyof Company['pl'], string> = { fair: 'Прибыль и ставка', market: 'Весь рынок', sector: 'Отрасль', idio: 'Случайность', news: 'Новости компании', style: 'Мода на «дешёвое» или «рост»' };

function Stock({ id }: { id: string }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const { accs, acc, setSel } = useBroker();
  const c = s.companies.find((x) => x.id === id);
  const [qty, setQty] = useState(1);
  const [mode, setMode] = useState<'buy' | 'sell' | 'short' | 'limit' | 'stop'>('buy');
  const [px, setPx] = useState(0);
  const [why, setWhy] = useState(false);
  if (!c) return null;
  const e = annualEarnings(c);
  const cap = c.price * c.shares;
  const pe = e > 0 ? cap / e : null;
  const mine = s.holdings.filter((h) => h.kind === 'stock' && h.ref === c.id);
  const long = mine.find((h) => h.qty > 0);
  const short = mine.find((h) => h.qty < 0);
  const orders = s.orders.filter((o) => o.ref === c.id);
  const prev = c.history[c.history.length - 2] ?? c.price;
  const chg = prev ? c.price / prev - 1 : 0;
  const parts = (Object.keys(c.pl) as (keyof Company['pl'])[]).map((k) => ({ k, d: c.pl[k] - c.plPrev[k] }));
  const st = acc ? brokerState(s, acc.id) : null;
  const total = c.price * qty;
  const fmtP = (v: number) => money(Math.round(v), s.profile, { cents: c.price < 10000 });
  const doIt = () => {
    if (!acc) return;
    if (mode === 'buy') act({ t: 'buy', acc: acc.id, kind: 'stock', ref: c.id, qty });
    else if (mode === 'sell' && long) act({ t: 'sell', holdingId: long.id, qty: Math.min(qty, long.qty) });
    else if (mode === 'short') act({ t: 'short', acc: acc.id, ref: c.id, qty });
    else if (mode === 'limit' || mode === 'stop') act({ t: 'order', acc: acc.id, ref: c.id, side: mode === 'limit' ? 'buy' : 'sell', type: mode, qty, price: px || c.price });
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-3xl font-bold num">{fmtP(c.price)}</div>
          <div className={cx('num text-sm', chg >= 0 ? 'text-up' : 'text-down')}>{pct(chg, 2, true)} за неделю</div>
        </div>
        <div className="text-right text-xs text-mute">
          {SECTOR_LABEL[c.sector]} · β {c.beta.toFixed(2)}
          <br />
          {c.status === 'bankrupt' ? <Pill tone="down">банкрот, торги остановлены</Pill> : c.divSuspended ? <Pill tone="warn">дивиденды приостановлены</Pill> : null}
        </div>
      </div>
      <Candles history={c.history} last={{ o: c.bar.o, h: c.bar.h, l: c.bar.l, c: c.bar.c }} week={s.week} height={240} fmt={fmtP} />
      <button onClick={() => setWhy(!why)} className="text-sm underline decoration-dotted">{why ? 'Скрыть' : 'Почему цена изменилась?'}</button>
      {why && (
        <Card>
          {parts.map((p) => (
            <Row key={p.k} l={PL_LABEL[p.k]} r={<span className={cx('num', p.d > 0.0005 ? 'text-up' : p.d < -0.0005 ? 'text-down' : 'text-mute')}>{pct(Math.exp(p.d) - 1, 2, true)}</span>} />
          ))}
          <div className="mt-2 text-xs text-mute">Цена = справедливая стоимость × настроение рынка × отрасли × шум × новости. Справедливая стоимость — годовая прибыль, умноженная на P/E отрасли, а P/E падает, когда растёт ставка.</div>
        </Card>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <div><div className="text-xs text-mute"><Term id="pe">P/E</Term></div><div className="num">{pe ? pe.toFixed(1) : 'убыток'}</div><div className="text-[11px] text-mute">отрасль {sectorPE(s, c.sector).toFixed(1)}</div></div>
        <div><div className="text-xs text-mute">Капитализация</div><div className="num"><M v={cap} compact /></div></div>
        <div><div className="text-xs text-mute"><Term id="dividend">Дивиденд</Term></div><div className="num">{c.lastDiv > 0 ? pct((c.lastDiv * 4) / c.price, 1) + ' год.' : 'нет'}</div></div>
        <div><div className="text-xs text-mute">Долг / капитал</div><div className="num">{c.equity > 0 ? (c.debt / c.equity).toFixed(2) : '—'}</div></div>
      </div>
      <Card title="Отчёты" right={c.consensus !== null ? <>прогноз прибыли <M v={c.consensus} compact /></> : undefined}>
        {c.reports.length === 0 && <div className="text-sm text-mute">Квартальных отчётов ещё не было.</div>}
        {[...c.reports].reverse().slice(0, 4).map((r) => {
          const surprise = r.consensus ? r.net / r.consensus - 1 : 0;
          return (
            <Row key={r.week} l={dateStr(r.week)} sub={<>выручка <M v={r.revenue} compact /> · ждали <M v={r.consensus} compact /></>} r={<span className="num">прибыль <M v={r.net} compact /> <span className={surprise >= 0 ? 'text-up' : 'text-down'}>{pct(surprise, 0, true)}</span></span>} />
          );
        })}
        <Btn small kind="soft" className="mt-2" onClick={() => act({ t: 'viewReport' }, true)}>Прочитал отчёт</Btn>
      </Card>
      {(long || short || orders.length > 0) && (
        <Card title="Ваша позиция">
          {long && <Row l={`${long.qty} шт.`} sub={`средняя ${fmtP(long.cost / long.qty)}`} r={<M v={c.price * long.qty - long.cost} sign color />} />}
          {short && <Row l={`Шорт ${-short.qty} шт.`} sub={`открыт по ${fmtP(-short.cost / short.qty)}`} r={<M v={-short.cost - c.price * -short.qty} sign color />} />}
          {orders.map((o) => (
            <Row key={o.id} l={`${o.type === 'limit' ? 'Лимит' : 'Стоп'} ${o.side === 'buy' ? 'покупка' : 'продажа'} ${o.qty} шт.`} sub={`по ${fmtP(o.price)}`} r={<Btn small onClick={() => act({ t: 'cancelOrder', id: o.id })}>Отменить</Btn>} />
          ))}
        </Card>
      )}
      {c.status === 'listed' && !c.isPlayer && (
        <Card title="Сделка">
          {!acc ? (
            <div className="text-sm text-mute">Откройте брокерский счёт во вкладке «Инвестиции».</div>
          ) : (
            <>
              {accs.length > 1 && <div className="mb-2"><Seg items={accs.map((a) => [a.id, a.kind === 'iis' ? 'ИИС' : 'Брокер'] as [string, string])} value={acc.id} onChange={setSel} /></div>}
              <Seg
                items={[
                  ['buy', 'Купить'],
                  ['sell', 'Продать'],
                  ...(unlocked(s, 'margin') ? ([['short', 'Шорт']] as ['short', string][]) : []),
                  ['limit', 'Лимит'],
                  ['stop', 'Стоп'],
                ]}
                value={mode}
                onChange={setMode}
              />
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Количество">
                  <input type="number" min={1} inputMode="numeric" className={inputCls + ' num'} value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
                </Field>
                {(mode === 'limit' || mode === 'stop') && (
                  <Field label={mode === 'limit' ? 'Купить, если цена упадёт до' : 'Продать, если цена упадёт до'}>
                    <MoneyInput value={px || c.price} onChange={setPx} />
                  </Field>
                )}
              </div>
              <div className="mt-2 text-sm text-mute num">
                Сумма <M v={total} /> · комиссия 0,1% и спред · свободно на счёте <M v={acc.bal} />
                {st && (st.cash < 0 || st.short > 0) && <> · маржа {Math.round(st.level * 100)}%{st.level < MARGIN_MAINT * 1.6 && <span className="text-down"> близко к маржин-коллу</span>}</>}
              </div>
              {mode === 'short' && <div className="mt-1 text-xs text-warn">Шорт зарабатывает на падении, но убыток не ограничен: если бумага вырастет вдвое, вы потеряете сумму сделки целиком.</div>}
              <Btn kind={mode === 'sell' || mode === 'short' ? 'danger' : 'primary'} className="mt-3 w-full" disabled={mode === 'sell' && !long} onClick={doIt}>
                {mode === 'buy' ? 'Купить' : mode === 'sell' ? 'Продать' : mode === 'short' ? 'Открыть шорт' : 'Выставить заявку'}
              </Btn>
            </>
          )}
        </Card>
      )}
    </div>
  );
}

// ───────── событие ─────────
function effectText(e: Effect, s: GameState): { t: string; tone: 'up' | 'down' | 'mute' } | null {
  switch (e.k) {
    case 'money':
      return { t: money(e.amt, s.profile, { sign: true }) + (e.target === 'business' ? ' из кассы бизнеса' : ''), tone: e.amt >= 0 ? 'up' : 'down' };
    case 'stress':
      return { t: `стресс ${e.d > 0 ? '+' : ''}${e.d}`, tone: e.d > 0 ? 'down' : 'up' };
    case 'reputation':
      return { t: `репутация ${e.d > 0 ? '+' : ''}${e.d}`, tone: e.d >= 0 ? 'up' : 'down' };
    case 'skill':
      return { t: 'опыт +', tone: 'up' };
    case 'mod': {
      const n = { traffic: 'поток клиентов', conversion: 'конверсия', cogs: 'себестоимость', churn: 'отток' }[e.field];
      const good = e.field === 'cogs' || e.field === 'churn' ? e.mult < 1 : e.mult > 1;
      return { t: `${n} ${e.mult >= 1 ? '+' : '−'}${Math.round(Math.abs(e.mult - 1) * 100)}% на ${weeks(e.weeks)}`, tone: good ? 'up' : 'down' };
    }
    case 'loseEmployee':
      return { t: 'минус сотрудник', tone: 'down' };
    case 'rentMult':
      return { t: `аренда ×${e.mult.toFixed(2)}`, tone: e.mult > 1 ? 'down' : 'up' };
    case 'loseJob':
      return { t: 'потеря работы', tone: 'down' };
    case 'salaryMult':
      return { t: `зарплата ${e.mult >= 1 ? '+' : '−'}${Math.round(Math.abs(e.mult - 1) * 100)}%`, tone: e.mult >= 1 ? 'up' : 'down' };
    case 'credit':
      return { t: `кредитная история ${e.d > 0 ? '+' : ''}${e.d}`, tone: e.d >= 0 ? 'up' : 'down' };
    case 'competitor':
      return { t: 'конкурент сильнее', tone: 'down' };
    default:
      return null;
  }
}

function EventView({ iid }: { iid: string }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const ev = s.events.active.find((e) => e.iid === iid);
  if (!ev) return <div className="text-sm text-mute">Событие уже решено.</div>;
  const def = EVENT[ev.eventId];
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Pill tone={def.severity === 'major' ? 'warn' : 'mute'}>{def.severity === 'major' ? 'важное' : 'мелкое'}</Pill>
        {ev.params.bizName && <Pill>{String(ev.params.bizName)}</Pill>}
      </div>
      <p className="leading-relaxed">{fillEvent(def.text, ev.params, s.profile)}</p>
      <div className="space-y-2">
        {def.choices.map((ch, i) => {
          let fx: Effect[] = [];
          try {
            fx = ch.fx(s, ev.params);
          } catch {
            fx = [];
          }
          const chips = fx.map((e) => effectText(e, s)).filter(Boolean) as { t: string; tone: 'up' | 'down' | 'mute' }[];
          return (
            <button key={i} onClick={() => act({ t: 'eventChoose', iid, choice: i })} className="w-full rounded-xl border border-line p-3 text-left hover:border-acc focus:border-acc outline-none">
              <div className="font-medium">{fillEvent(ch.label, ev.params, s.profile)}{i === def.cautious && <span className="ml-2 text-xs text-mute">осторожный вариант</span>}</div>
              {ch.hint && <div className="text-xs text-mute">{ch.hint}</div>}
              {chips.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {chips.map((c, j) => (
                    <span key={j} className={cx('rounded-md px-1.5 py-0.5 text-[11px] num', c.tone === 'up' ? 'bg-up/10 text-up' : c.tone === 'down' ? 'bg-down/10 text-down' : 'bg-panel2 text-mute')}>{c.t}</span>
                  ))}
                  {ch.delayed && <span className="rounded-md bg-warn/10 px-1.5 py-0.5 text-[11px] text-warn">последствия позже</span>}
                </div>
              )}
            </button>
          );
        })}
      </div>
      <div className="text-xs text-mute">Если не выбрать до следующего хода, применится осторожный вариант.</div>
      {def.realCase && <div className="rounded-xl bg-panel2 p-3 text-xs text-mute">Как бывает в жизни: {def.realCase}</div>}
    </div>
  );
}

// ───────── отчёты ─────────
function ReviewView() {
  const s = useGame((x) => x.game!);
  const r = s.reviews[0];
  if (!r) return null;
  return (
    <div className="space-y-3">
      <div className="text-sm text-mute">{dateStr(r.week)}</div>
      <div className="text-2xl font-bold text-down num">−{money(r.loss, s.profile)}</div>
      <p>{tr(r.cause, s.profile)}</p>
      {r.warnings.length > 0 && (
        <Card title="Что предупреждало">
          <ul className="list-disc pl-5 space-y-1 text-sm">{r.warnings.map((w, i) => <li key={i}>{tr(w, s.profile)}</li>)}</ul>
        </Card>
      )}
      {r.advice.length > 0 && (
        <Card title="Что сделать иначе">
          <ul className="list-disc pl-5 space-y-1 text-sm">{r.advice.map((w, i) => <li key={i}>{tr(w, s.profile)}</li>)}</ul>
        </Card>
      )}
      <div className="text-xs text-mute">Разбор — не приговор. Почти у всех, кто потом стал богатым, был такой экран.</div>
    </div>
  );
}

function YearView() {
  const s = useGame((x) => x.game!);
  const open = useGame((x) => x.open);
  const r = s.yearReports[s.yearReports.length - 1];
  if (!r) return null;
  const beat = r.realReturn + r.inflation > r.indexReturn;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Card><div className="text-xs text-mute">Капитал</div><div className="num font-semibold"><M v={r.nwStart} compact /> → <M v={r.nwEnd} compact /></div></Card>
        <Card><div className="text-xs text-mute">Реальная доходность</div><div className={cx('num text-xl font-bold', r.realReturn >= 0 ? 'text-up' : 'text-down')}>{pct(r.realReturn, 1, true)}</div></Card>
        <Card><div className="text-xs text-mute">Инфляция</div><div className="num">{pct(r.inflation, 1)}</div></Card>
        <Card><div className="text-xs text-mute">Индекс акций</div><div className="num">{pct(r.indexReturn, 1, true)}</div></Card>
      </div>
      <Row l="Налоги за год" r={<M v={r.taxes} />} />
      {r.best && <Row l="Лучшее решение" r={<span className="text-up text-sm text-right">{tr(r.best, s.profile)}</span>} />}
      {r.worst && <Row l="Худшее" r={<span className="text-down text-sm text-right">{tr(r.worst, s.profile)}</span>} />}
      <div className="text-sm text-mute">{beat ? 'Обогнали индекс. Проверьте, не за счёт ли плеча и концентрации.' : 'Индекс оказался лучше. Если так несколько лет подряд, честнее купить фонд на индекс и заниматься бизнесом.'} Реальная доходность учитывает и ваши сбережения из зарплаты.</div>
      <Btn kind="primary" className="w-full" onClick={() => open(null)}>Дальше</Btn>
    </div>
  );
}

function WeekView() {
  const s = useGame((x) => x.game!);
  const r = useGame((x) => x.report);
  if (!r) return <div className="text-sm text-mute">Сделайте первый ход.</div>;
  const d = r.nwEnd - r.nwStart;
  const cash = r.causes.filter((c) => c.src === 'cash');
  const reval = r.causes.filter((c) => c.src === 'reval');
  return (
    <div className="space-y-3">
      <div className="text-sm text-mute">Капитал на {dateStr(r.week)}</div>
      <div className="flex items-baseline gap-3"><M v={r.nwEnd} className="text-2xl font-bold" /><M v={d} sign color /></div>
      {cash.length > 0 && (
        <Card title="Деньги пришли и ушли">
          {cash.map((c, i) => <Row key={i} l={tr(c.label, s.profile)} r={<M v={c.amt} sign color />} />)}
        </Card>
      )}
      {reval.length > 0 && (
        <Card title="Подорожало и подешевело" right="не деньги, пока не продали">
          {reval.map((c, i) => <Row key={i} l={tr(c.label, s.profile)} r={<M v={c.amt} sign color />} />)}
        </Card>
      )}
      {r.milestones.length > 0 && <Card title="Вехи">{r.milestones.map((m, i) => <div key={i} className="text-sm">{tr(m, s.profile)}</div>)}</Card>}
    </div>
  );
}

// ───────── договор ─────────
function Contract({ m }: { m: Extract<Modal, { k: 'contract' }> }) {
  const act = useGame((x) => x.act);
  const open = useGame((x) => x.open);
  const [read, setRead] = useState(false);
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-line bg-bg p-4 font-mono text-sm">
        {m.lines.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-dashed border-line/60 py-1.5 last:border-0"><span className="text-mute">{k}</span><span className="text-right">{v}</span></div>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--acc))]" checked={read} onChange={(e) => setRead(e.target.checked)} />
        Понимаю, что при просрочке растут пени и портится кредитная история
      </label>
      <div className="flex gap-2">
        <Btn kind="primary" className="flex-1" disabled={!read} onClick={() => { if (act(m.action).ok) open(null); }}>{m.okText ?? 'Подтвердить'}</Btn>
        <Btn onClick={() => open(null)}>Отмена</Btn>
      </div>
    </div>
  );
}

function TermView({ id }: { id: string }) {
  const t = TERM[id];
  if (!t) return <div className="text-sm text-mute">Термин не найден.</div>;
  return (
    <div className="space-y-2">
      <Pill>{t.group}</Pill>
      <p>{t.short}</p>
      {t.long && <p className="text-sm text-mute leading-relaxed">{t.long}</p>}
    </div>
  );
}

// ───────── журнал ─────────
const KIND_RU: Record<Tx['kind'], string> = { salary: 'Зарплата', living: 'Жизнь', tax: 'Налоги', interest: 'Проценты', dividend: 'Дивиденды', coupon: 'Купоны', trade: 'Сделки', fee: 'Комиссии', business: 'Бизнес', rent: 'Аренда', loan: 'Кредиты', event: 'События', transfer: 'Переводы', fx: 'Валюта', property: 'Недвижимость', deal: 'Сделки с партиями' };

function Ledger() {
  const s = useGame((x) => x.game!);
  const ledger = useGame((x) => x.ledger);
  const old = useGame((x) => x.ledgerOld);
  const [kind, setKind] = useState<Tx['kind'] | 'all'>('all');
  const [lim, setLim] = useState(100);
  const names = useMemo(() => Object.fromEntries(s.accounts.map((a) => [a.id, a.name])), [s.accounts]);
  const list = useMemo(() => ledger.filter((t) => kind === 'all' || t.kind === kind).slice(-lim).reverse(), [ledger, kind, lim]);
  const oldSum = Object.entries(old).filter(([k]) => kind === 'all' || k.endsWith(':' + kind)).reduce((a, [, v]) => a + v, 0);
  return (
    <div className="space-y-3">
      <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as Tx['kind'] | 'all')}>
        <option value="all">Все операции</option>
        {Object.entries(KIND_RU).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <div className="divide-y divide-line/60">
        {list.map((t) => {
          const own = t.postings.filter((p) => !p.acc.startsWith('ext:'));
          const net = own.reduce((a, p) => a + p.amt, 0);
          return (
            <div key={t.id} className="py-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="min-w-0 truncate">{tr(t.reason, s.profile)}</span>
                <M v={net} sign color />
              </div>
              <div className="text-[11px] text-mute num">{shortDate(t.week)} · {KIND_RU[t.kind]}{t.cp ? ` · ${t.cp}` : ''} · {own.map((p) => `${names[p.acc] ?? p.acc} ${money(p.amt, s.profile, { sign: true })}`).join(', ')}</div>
            </div>
          );
        })}
      </div>
      {list.length === 0 && <div className="text-sm text-mute">Операций нет.</div>}
      {ledger.length > lim && <Btn small onClick={() => setLim(lim + 200)}>Показать ещё</Btn>}
      {Object.keys(old).length > 0 && <div className="text-xs text-mute">Операции старше 2 лет свёрнуты в помесячные итоги: <M v={oldSum} sign /> по выбранному виду.</div>}
    </div>
  );
}

// ───────── конец игры ─────────
function GameOver() {
  const s = useGame((x) => x.game!);
  const quit = useGame((x) => x.quit);
  const loadSlot = useGame((x) => x.loadSlot);
  const go = s.gameOver!;
  const peak = Math.max(...s.history.map((h) => h.nw));
  return (
    <Sheet open onClose={() => undefined} title="Игра окончена">
      <div className="space-y-3">
        <p>{tr(go.reason, s.profile)}</p>
        <div className="grid grid-cols-2 gap-3">
          <Card><div className="text-xs text-mute">Прошло</div><div className="num">{weeks(go.week)}</div></Card>
          <Card><div className="text-xs text-mute">Пик капитала</div><M v={peak} className="font-semibold" /></Card>
        </div>
        {s.reviews[0] && (
          <Card title="Разбор полётов">
            <p className="text-sm">{tr(s.reviews[0].cause, s.profile)}</p>
            <ul className="mt-2 list-disc pl-5 text-sm text-mute">{s.reviews[0].advice.map((a, i) => <li key={i}>{tr(a, s.profile)}</li>)}</ul>
          </Card>
        )}
        <div className="flex gap-2">
          <Btn kind="primary" className="flex-1" onClick={quit}>Новая игра</Btn>
          <Btn onClick={() => void loadSlot('auto')}>Последнее автосохранение</Btn>
        </div>
      </div>
    </Sheet>
  );
}
