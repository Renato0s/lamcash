import { useMemo, useState } from 'react';
import { useGame } from '../store/game';
import { Btn, Card, Empty, M, MoneyInput, Pill, Row, Stat, Tabs, Term, cx, Seg, Field, inputCls, Bar } from './kit';
import { TEMPLATES, TEMPLATE, CHANNEL_LABEL, type BizTemplate } from '../config/businesses';
import { launchForecast, startCost, bizValuation, cashForecast, ownerHours, timeUse } from '../engine/business';
import { levelIndex, unlocked } from '../engine/valuation';
import { PROFILES } from '../config/profiles';
import { money, pct, tr, weeks, monthStr } from '../i18n/format';
import type { Business as Biz, Channel } from '../engine/types';
import { tickChannels } from './bizHelpers';

type Sub = 'mine' | 'catalog' | 'listings';

export function Business() {
  const s = useGame((x) => x.game!);
  const sub = (useGame((x) => x.sub.biz) ?? (s.businesses.some((b) => b.stage !== 'closed') ? 'mine' : 'catalog')) as Sub;
  const setSub = useGame((x) => x.setSub);
  if (s.rules.noBusiness) return <Empty>В этом сценарии бизнес недоступен.</Empty>;
  return (
    <>
      <Tabs<Sub> value={sub} onChange={(v) => setSub('biz', v)} items={[['mine', 'Мои бизнесы'], ['catalog', 'Открыть с нуля'], ['listings', 'Купить готовый']]} />
      {sub === 'mine' && <Mine />}
      {sub === 'catalog' && <Catalog />}
      {sub === 'listings' && <Listings />}
    </>
  );
}

function Mine() {
  const s = useGame((x) => x.game!);
  const open = useGame((x) => x.open);
  const act = useGame((x) => x.act);
  const list = s.businesses.filter((b) => b.stage !== 'closed');
  const time = timeUse(s);
  const P = PROFILES[s.profile];
  return (
    <>
      <Card title="Ваше время" right={<span className={cx('num', time.total > 60 ? 'text-down' : time.total > 48 ? 'text-warn' : '')}>{Math.round(time.total)} из 60 ч/нед</span>}>
        <Bar v={time.total} max={60} tone={time.total > 60 ? 'down' : time.total > 48 ? 'warn' : 'acc'} />
        <div className="mt-2 text-sm text-mute">Работа {time.job} ч, бизнес {Math.round(time.biz)} ч. Больше 60 часов — бизнесы теряют выручку и растёт стресс. Управляющий снимает нагрузку за оклад.</div>
      </Card>
      {list.length === 0 && <Empty>Пока нет бизнеса. Выберите шаблон во вкладке «Открыть с нуля» или купите готовый.</Empty>}
      {list.map((b) => {
        const T = TEMPLATE[b.templateId];
        const last = b.months[b.months.length - 1];
        const f = cashForecast(s, b);
        const a = s.accounts.find((x) => x.id === b.acc)!;
        return (
          <Card key={b.id} onClick={() => open({ k: 'biz', id: b.id })} title={<>{b.name} <span className="text-mute font-normal text-sm">{T.name}</span></>} right={<Pill tone={b.stage === 'distress' ? 'down' : b.stage === 'rampup' ? 'warn' : 'up'}>{b.stage === 'rampup' ? `разгон ${Math.round(b.ramp * 100)}%` : b.stage === 'distress' ? 'кризис' : 'работает'}</Pill>}>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Касса"><M v={a.bal} color={a.bal < 0} /></Stat>
              <Stat label="Прибыль за месяц">{last ? <M v={last.net} color /> : <span className="text-mute text-sm">первый месяц</span>}</Stat>
              <Stat label="Касса через 4 нед." term="cashgap"><M v={f} color={f < 0} /></Stat>
            </div>
            {b.saleOffer && <div className="mt-2 text-sm text-acc">Покупатель предлагает {money(b.saleOffer.price, s.profile)}</div>}
          </Card>
        );
      })}
      {list.length > 0 && (
        <Card title="Масштаб">
          <div className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><b>Управляющая компания</b><div className="text-mute">Берёт на себя все бизнесы: ваше время −70%, {money(Math.round((250_000 / P.ppp) * 100 * s.macro.cpi), s.profile)} в месяц.</div></div>
              <Btn small kind={s.mgmtCompany ? 'danger' : 'soft'} disabled={!unlocked(s, 'mgmtCo') && !s.mgmtCompany} onClick={() => act({ t: 'mgmtCo', on: !s.mgmtCompany })}>{s.mgmtCompany ? 'Отказаться' : unlocked(s, 'mgmtCo') ? 'Нанять' : 'с уровня «Инвестор»'}</Btn>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><b><Term id="franchise">Продать франшизу</Term></b><div className="text-mute">Нужен бизнес старше года с прибылью и репутацией 60+. Франчайзи сейчас: {s.franchisees}.</div></div>
              <Btn small kind="soft" disabled={!unlocked(s, 'franchise')} onClick={() => act({ t: 'franchiseSell' })}>Продать</Btn>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><b><Term id="ipo">IPO группы</Term></b><div className="text-mute">Продать 25% инвесторам. Нужна годовая прибыль от {money(Math.round((30_000_000 / P.ppp) * 100 * s.macro.cpi), s.profile, { compact: true })}.</div></div>
              <Btn small kind="soft" disabled={!unlocked(s, 'ipo') || s.ipoDone} onClick={() => act({ t: 'ipo' })}>{s.ipoDone ? 'Проведено' : 'Провести'}</Btn>
            </div>
          </div>
        </Card>
      )}
    </>
  );
}

function Catalog() {
  const s = useGame((x) => x.game!);
  const lvl = Math.max(levelIndex(s), s.stats.maxLevel ?? 0);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <>
      <div className="text-sm text-mute">Прогноз учитывает разгон: первые месяцы выручка ниже плана, а аренда и зарплаты — полные. Главная причина закрытия — <Term id="cashgap">кассовый разрыв</Term>, а не убыточность.</div>
      {TEMPLATES.map((T) => (
        <TemplateCard key={T.id} T={T} locked={T.minLevel > lvl} open={sel === T.id} onToggle={() => setSel(sel === T.id ? null : T.id)} />
      ))}
    </>
  );
}

function TemplateCard({ T, locked, open, onToggle }: { T: BizTemplate; locked: boolean; open: boolean; onToggle: () => void }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const openModal = useGame((x) => x.open);
  const [franchise, setFranchise] = useState(false);
  const P = PROFILES[s.profile];
  const fc = useMemo(() => launchForecast(s, T, franchise), [s, T, franchise]);
  const sc = startCost(s, T, franchise);
  const [legal, setLegal] = useState<Biz['legal']>(T.defaultTax === 'npd' ? 'self' : 'ip');
  const [tax, setTax] = useState<Biz['tax']>(T.defaultTax);
  const minCum = Math.min(...fc.months, -(fc.capex + fc.fee));
  const maxAbs = Math.max(...fc.months.map(Math.abs), Math.abs(minCum), 1);
  const payback = fc.months.findIndex((v) => v >= 0);
  const doOpen = () => {
    const lines: [string, string][] = [
      ['Бизнес', T.name],
      ['Форма', legal === 'llc' ? 'ООО: долги фирмы не ваши, пока не выводите деньги при долгах' : legal === 'ip' ? 'ИП: отвечаете по долгам всем имуществом' : 'Самозанятый: без сотрудников'],
      ['Налог', tax === 'npd' ? P.usn.labelNpd : tax === 'usn6' ? P.usn.label6 : P.usn.label15],
      ['Оборудование и ремонт', money(sc.capex, s.profile)],
      ...(franchise ? [['Взнос франшизы', money(sc.fee, s.profile)] as [string, string]] : []),
      ['Резерв на счёт бизнеса', money(sc.reserve, s.profile)],
      ['Прогноз: минимум кассы', money(Math.round(minCum), s.profile)],
    ];
    openModal({ k: 'contract', title: 'Открытие бизнеса', lines, action: { t: 'bizOpen', templateId: T.id, legal, tax, franchise }, okText: 'Подписать и открыть' });
  };
  return (
    <Card>
      <button className="w-full text-left" onClick={onToggle} disabled={locked}>
        <div className="flex items-baseline justify-between gap-3">
          <b>{T.name}</b>
          {locked ? <Pill>с уровня {['', 'Предприниматель', 'Инвестор', 'Магнат'][T.minLevel]}</Pill> : <M v={sc.capex + sc.fee} className="text-sm" />}
        </div>
        <div className="mt-1 text-sm text-mute">
          План: выручка <M v={fc.plan.revenue} /> в мес., прибыль <M v={fc.plan.profit} color />. {T.staff.length ? `Штат ${T.staff.reduce((a, x) => a + x.n, 0)} чел.` : 'Без сотрудников'}, ваше время {T.ownerHours} ч/нед.
        </div>
        <div className="text-xs text-warn mt-1">Риски: {T.risk}</div>
      </button>
      {open && !locked && (
        <div className="mt-4 space-y-4">
          <div>
            <div className="text-xs text-mute mb-1">Деньги нарастающим итогом, 12 месяцев (с учётом вложений)</div>
            <div className="flex items-center gap-1 h-28">
              {fc.months.map((v, i) => (
                <div key={i} className="flex-1 h-full flex flex-col justify-center relative" title={`${i + 1} мес: ${money(v, s.profile)}`}>
                  <div className="absolute inset-x-0 top-1/2 border-t border-line" />
                  {v >= 0 ? (
                    <div className="absolute inset-x-0 bottom-1/2 bg-up/80 rounded-t" style={{ height: (v / maxAbs) * 50 + '%' }} />
                  ) : (
                    <div className="absolute inset-x-0 top-1/2 bg-down/80 rounded-b" style={{ height: (-v / maxAbs) * 50 + '%' }} />
                  )}
                </div>
              ))}
            </div>
            <div className="text-sm mt-1">
              Минимум кассы <M v={Math.round(minCum)} color />. {payback >= 0 ? <>Окупаемость примерно за {payback + 1} мес.</> : <span className="text-warn">За год не окупается.</span>} Рекомендованный резерв <M v={sc.reserve} />.
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <Stat label="Выручка/мес">{money(fc.plan.revenue, s.profile)}</Stat>
            <Stat label="Себестоимость" term="cogs">{money(fc.plan.cogs, s.profile)}</Stat>
            <Stat label="ФОТ с налогами" term="payroll">{money(fc.plan.payroll, s.profile)}</Stat>
            <Stat label="Аренда">{money(fc.plan.rent, s.profile)}</Stat>
            <Stat label="Реклама">{money(fc.plan.marketing, s.profile)}</Stat>
            <Stat label="Налог" term="usn">{money(fc.plan.tax, s.profile)}</Stat>
          </div>
          <Field label="Форма бизнеса" hint={<Term id="llc">Чем отличаются ИП и ООО</Term>}>
            <Seg items={[...(T.staff.length ? [] : [['self', 'Самозанятый'] as [Biz['legal'], string]]), ['ip', 'ИП'], ['llc', 'ООО']]} value={legal} onChange={(v) => { setLegal(v); if (v !== 'self' && tax === 'npd') setTax('usn6'); if (v === 'self') setTax('npd'); }} />
          </Field>
          {legal !== 'self' && (
            <Field label="Налоговый режим">
              <Seg items={[['usn6', P.usn.label6], ['usn15', P.usn.label15]]} value={tax} onChange={setTax} />
            </Field>
          )}
          {T.franchiseFee > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={franchise} onChange={(e) => setFranchise(e.target.checked)} className="h-5 w-5 accent-[rgb(var(--acc))]" />
              По франшизе: взнос {money(sc.fee || Math.round((T.franchiseFee / P.ppp) * 100 * s.macro.cpi), s.profile)}, роялти {pct(T.franchiseRoyalty, 0)}, разгон на 40% быстрее, старт с репутацией
            </label>
          )}
          <Btn kind="primary" className="w-full" onClick={doOpen}>Открыть за {money(sc.capex + sc.fee, s.profile)}</Btn>
        </div>
      )}
      {void act}
    </Card>
  );
}

const ISSUE: Record<string, string> = { inflatedRevenue: 'Выручка в объявлении завышена', debts: 'Есть долги перед поставщиками', leaseEnding: 'Договор аренды скоро заканчивается', wornEquipment: 'Оборудование изношено' };

function Listings() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const [offer, setOffer] = useState<Record<string, number>>({});
  if (!s.listings.length) return <Empty>Объявлений пока нет. Новые появляются каждые две недели.</Empty>;
  return (
    <>
      <div className="text-sm text-mute">Продавцы приукрашивают. <Term id="dd">Проверка</Term> стоит денег, но показывает долги, реальную выручку и состояние аренды. Торг возможен, но терпение продавца не бесконечно.</div>
      {s.listings.map((l) => {
        const T = TEMPLATE[l.templateId];
        const price = l.lastCounter ?? l.ask;
        return (
          <Card key={l.id} title={<>{l.name} <span className="text-mute font-normal text-sm">{T.name}</span></>} right={<>ещё {weeks(l.expires - s.week)}</>}>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Цена">{money(price, s.profile)}{l.lastCounter && <span className="text-xs text-mute line-through ml-2">{money(l.ask, s.profile)}</span>}</Stat>
              <Stat label="Заявленная выручка">{money(l.claimedMonthly, s.profile)}/мес</Stat>
            </div>
            {l.dd ? (
              <div className="mt-2 rounded-xl bg-panel2 p-3 text-sm">
                <div className="font-medium mb-1">Итоги проверки</div>
                {l.revealed.length === 0 ? <div className="text-up">Проблем не найдено.</div> : l.revealed.map((x) => <div key={x} className="text-warn">⚠ {ISSUE[x]}</div>)}
                <div className="text-mute mt-1">Реальная выручка около {money(Math.round(l.claimedMonthly / (l.revealed.includes('inflatedRevenue') ? 1.35 : 1)), s.profile)}/мес.</div>
              </div>
            ) : (
              <Btn small kind="soft" className="mt-2" onClick={() => act({ t: 'listingDD', id: l.id })}>Проверить за {money(Math.round((15_000 / PROFILES[s.profile].ppp) * 100 * s.macro.cpi), s.profile)}</Btn>
            )}
            <div className="mt-3 flex flex-wrap gap-2 items-center">
              <div className="w-44"><MoneyInput value={offer[l.id] ?? Math.round(price * 0.8)} onChange={(v) => setOffer({ ...offer, [l.id]: v })} /></div>
              <Btn small onClick={() => act({ t: 'listingOffer', id: l.id, price: offer[l.id] ?? Math.round(price * 0.8) })}>Предложить</Btn>
              <Btn small kind="primary" onClick={() => act({ t: 'listingAccept', id: l.id })}>Купить за {money(price, s.profile)}</Btn>
            </div>
          </Card>
        );
      })}
    </>
  );
}

/** Карточка бизнеса (модальное окно) */
export function BizSheet({ id }: { id: string }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const [tab, setTab] = useState<'pl' | 'ops' | 'staff' | 'money'>('pl');
  const [amt, setAmt] = useState(0);
  const b = s.businesses.find((x) => x.id === id);
  if (!b) return <Empty>Бизнес закрыт.</Empty>;
  const T = TEMPLATE[b.templateId];
  const a = s.accounts.find((x) => x.id === b.acc)!;
  const months = [...b.months.slice(-6), { ...b.cur, net: b.cur.revenue - b.cur.cogs - b.cur.rent - b.cur.payroll - b.cur.marketing - b.cur.fees - b.cur.other - b.cur.tax - b.cur.interest }];
  const last = b.months[b.months.length - 1];
  const val = bizValuation(s, b);
  const f = cashForecast(s, b);
  const P = PROFILES[s.profile];
  const closed = b.stage === 'closed';
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Касса"><M v={a.bal} color={a.bal < 0} /></Stat>
        <Stat label="Через 4 недели" term="cashgap"><M v={f} color={f < 0} /></Stat>
        <Stat label="Оценка"><M v={val} /></Stat>
        <Stat label="Репутация">{Math.round(b.reputation)}/100</Stat>
      </div>
      <Tabs value={tab} onChange={setTab} items={[['pl', 'P&L'], ['ops', 'Управление'], ['staff', `Команда (${b.staff.length})`], ['money', 'Деньги']]} />
      {tab === 'pl' && (
        <>
          <div className="scroll-x">
            <table className="w-full text-sm num">
              <thead>
                <tr className="text-mute text-xs">
                  <th className="text-left font-normal py-1">Статья</th>
                  {months.map((m, i) => (
                    <th key={i} className="text-right font-normal px-2">{i === months.length - 1 ? 'сейчас' : monthStr(Math.round(m.m * 4.345)).split(' ')[0].slice(0, 3)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Выручка', 'revenue'],
                    ['Себестоимость', 'cogs'],
                    ['Комиссии', 'fees'],
                    ['Аренда', 'rent'],
                    ['Зарплаты', 'payroll'],
                    ['Реклама', 'marketing'],
                    ['Прочее', 'other'],
                    ['Налог', 'tax'],
                    ['Проценты', 'interest'],
                    ['Прибыль', 'net'],
                  ] as const
                ).map(([l, k]) => (
                  <tr key={k} className={cx('border-t border-line/50', k === 'net' && 'font-semibold')}>
                    <td className="py-1 pr-2">{l}</td>
                    {months.map((m, i) => (
                      <td key={i} className={cx('text-right px-2', k === 'net' && (m.net < 0 ? 'text-down' : 'text-up'))}>{money(k === 'revenue' || k === 'net' ? m[k] : -m[k], s.profile, { compact: Math.abs(m[k]) > 1e9 })}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {last && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <Stat label="Маржа" term="margin_biz">{last.revenue ? pct(last.net / last.revenue, 1) : '—'}</Stat>
              <Stat label="Точка безубыточности" term="breakeven"><M v={breakeven(last)} /></Stat>
              {T.archetype === 'base' && <Stat label="Клиенты" term="churn">{Math.round(b.customers)} / {T.maxCustomers}</Stat>}
              {T.archetype === 'base' && last.newCustomers !== undefined && <Stat label="Пришло / ушло за месяц">{Math.round(last.newCustomers)} / {Math.round(last.lostCustomers ?? 0)}</Stat>}
              <Stat label="Конкуренты рядом">{b.competitors}</Stat>
            </div>
          )}
          {!last && <div className="text-sm text-mute">Первый месяц ещё идёт. Выручка разгона: {Math.round((0.15 + 0.85 * b.ramp) * 100)}% от плана.</div>}
        </>
      )}
      {tab === 'ops' && !closed && <BizOps b={b} />}
      {tab === 'staff' && !closed && (
        <div className="space-y-3">
          {b.manager ? (
            <Row l={<>Управляющий: {b.manager.name}</>} sub={`навык ${b.manager.skill}/10 · лояльность ${Math.round(b.manager.loyalty)}`} r={<><M v={b.manager.salary} /> <Btn small kind="danger" onClick={() => act({ t: 'bizFire', id: b.id, employeeId: b.manager!.id })}>Уволить</Btn></>} />
          ) : (
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="text-mute">Ваше время на этот бизнес: {Math.round(ownerHours(s, b))} ч/нед. Управляющий снизит до 3 ч, но заберёт 5–10% эффективности.</span>
              <Btn small kind="soft" onClick={() => act({ t: 'bizHireManager', id: b.id })}>Нанять управляющего</Btn>
            </div>
          )}
          {b.staff.map((e) => (
            <Row key={e.id} l={<>{e.name} <span className="text-mute">· {e.role}</span></>} sub={<span className={cx(e.loyalty < 35 && 'text-down')}>навык {e.skill}/10 · лояльность {Math.round(e.loyalty)}</span>} r={<div className="flex items-center gap-1"><M v={e.salary} /><Btn small kind="soft" onClick={() => act({ t: 'bizRaise', id: b.id, employeeId: e.id, pct: 0.1 })}>+10%</Btn><Btn small kind="danger" onClick={() => act({ t: 'bizFire', id: b.id, employeeId: e.id })}>✕</Btn></div>} />
          ))}
          <div className="text-xs text-mute">Увольнение стоит месячного оклада. Сотрудник с низкой лояльностью может уйти сам, сильный — увести клиентов к конкуренту.</div>
          {b.candidates.length > 0 && <div className="text-sm font-medium mt-2">Кандидаты</div>}
          {b.candidates.map((e) => (
            <Row key={e.id} l={<>{e.name} <span className="text-mute">· {e.role}</span></>} sub={`навык ${e.skill}/10`} r={<div className="flex items-center gap-2"><M v={e.salary} /><Btn small kind="soft" onClick={() => act({ t: 'bizHire', id: b.id, candidateId: e.id })}>Нанять</Btn></div>} />
          ))}
        </div>
      )}
      {tab === 'money' && !closed && (
        <div className="space-y-3">
          <MoneyInput value={amt} onChange={setAmt} />
          <div className="flex flex-wrap gap-2">
            <Btn kind="soft" disabled={!amt} onClick={() => act({ t: 'bizTransfer', id: b.id, amt, dir: 'in' }).ok && setAmt(0)}>Пополнить с карты</Btn>
            <Btn disabled={!amt} onClick={() => act({ t: 'bizTransfer', id: b.id, amt, dir: 'out' }).ok && setAmt(0)}>Вывести на карту</Btn>
          </div>
          <div className="text-xs text-mute">{b.legal === 'llc' ? 'ООО: если вывести деньги при долгах, суд может сделать вас лично ответственным.' : 'ИП: долги бизнеса — ваши личные долги.'} Налог: {b.tax === 'npd' ? P.usn.labelNpd : b.tax === 'usn6' ? P.usn.label6 : P.usn.label15}.</div>
          <div className="border-t border-line pt-3 flex flex-wrap gap-2">
            {b.saleOffer ? (
              <Btn kind="primary" onClick={() => act({ t: 'bizAcceptSale', id: b.id })}>Продать за {money(b.saleOffer.price, s.profile)}</Btn>
            ) : b.saleSearchUntil ? (
              <span className="text-sm text-mute">Ищем покупателя…</span>
            ) : (
              <Btn kind="soft" onClick={() => act({ t: 'bizSell', id: b.id })}>Выставить на продажу</Btn>
            )}
            <Btn kind="danger" onClick={() => act({ t: 'bizClose', id: b.id })}>Закрыть и распродать оборудование</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

function breakeven(m: Biz['cur']) {
  const variable = m.cogs + m.fees + m.tax;
  const fixed = m.rent + m.payroll + m.marketing + m.other + m.interest;
  const share = m.revenue > 0 ? variable / m.revenue : 0.5;
  return Math.round(fixed / Math.max(0.05, 1 - share));
}

function BizOps({ b }: { b: Biz }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const T = TEMPLATE[b.templateId];
  const [price, setPrice] = useState(b.price);
  const ref = Math.round((T.price / PROFILES[s.profile].ppp) * 100 * s.macro.cpi);
  const chans = tickChannels(T);
  return (
    <div className="space-y-4">
      {!T.fixedPrice && (
        <Field label={`Цена ${T.archetype === 'base' ? 'в месяц' : 'среднего чека'}`} hint={<>Рыночная около {money(ref, s.profile)}. <Term id="elasticity">Эластичность</Term> {T.elasticity}: +10% к цене ≈ −{Math.round(T.elasticity * 10)}% продаж.</>}>
          <div className="flex gap-2">
            <div className="flex-1"><MoneyInput value={price} onChange={setPrice} /></div>
            <Btn kind="soft" onClick={() => act({ t: 'bizSet', id: b.id, price })}>Применить</Btn>
          </div>
        </Field>
      )}
      <Field label="Качество" hint="Выше качество — лучше конверсия, ниже отток, но дороже себестоимость">
        <Seg items={[1, 2, 3, 4, 5].map((q) => [q, '★'.repeat(q)] as [number, string])} value={b.quality} onChange={(q) => act({ t: 'bizSet', id: b.id, quality: q })} />
      </Field>
      {chans.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs text-mute">Реклама в неделю. {T.archetype === 'base' ? <>Каждый канал дорожает при насыщении: <Term id="cac">CAC</Term> растёт.</> : 'Больше рекламы — больше трафика с убывающей отдачей.'}</div>
          {chans.map((ch) => (
            <MarketingRow key={ch} b={b} ch={ch} />
          ))}
        </div>
      )}
      <div className="text-xs text-mute">Аренда {money(b.rent, s.profile)}/мес{b.propertyId ? ' (своё помещение)' : `, договор до ${monthStr(b.leaseEnd)}`}.</div>
    </div>
  );
}

function MarketingRow({ b, ch }: { b: Biz; ch: Channel }) {
  const act = useGame((x) => x.act);
  const [v, setV] = useState(b.marketing[ch]);
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)_auto] items-center gap-2">
      <span className="text-sm">{CHANNEL_LABEL[ch]}</span>
      <MoneyInput value={v} onChange={setV} />
      <Btn small kind="soft" onClick={() => act({ t: 'bizSet', id: b.id, marketing: { [ch]: v } })}>OK</Btn>
    </div>
  );
}

export { tr, inputCls };
