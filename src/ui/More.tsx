import { useEffect, useMemo, useState } from 'react';
import { useGame } from '../store/game';
import { standalonePage, downloadText, canInstall, install, onInstallChange } from '../pwa';
import { Btn, Card, Empty, M, MoneyInput, Pill, Row, Stat, Term, cx, Seg, Field, inputCls, Bar } from './kit';
import { LineChart } from './charts';
import { PROFILES, BACKGROUNDS } from '../config/profiles';
import { GLOSSARY } from '../config/glossary';
import { ACHIEVEMENTS, passiveIncome } from '../engine/scoring';
import { SCENARIOS } from '../config/scenarios';
import { CRISES, CRISIS } from '../config/crises';
import { EVENTS } from '../config/events';
import { PROP_KIND, DISTRICT, marketRent } from '../engine/realestate';
import { livingCost, age, HOUSING_MULT, OTHER_MULT, nextCareerStep, careerStep, weeksToEligible, promotionChance, askChance } from '../engine/player';
import { LADDERS } from '../config/career';
import { timeUse } from '../engine/business';
import { unlocked, breakdown, realNetWorth } from '../engine/valuation';
import { annuity, compound } from '../engine/money';
import { money, pct, num, weeks, dateStr } from '../i18n/format';
import { SLOTS, listSlots, deleteSlot, storageKind, getPref, setPref, type SlotInfo } from '../persistence/save';
import type { SkillId, StatusItem } from '../engine/types';
import { holdingName } from './Invest';

type Sub = 'realty' | 'economy' | 'alt' | 'life' | 'analytics' | 'ach' | 'help' | 'calc' | 'records' | 'settings' | 'dev';

export function More() {
  const sub = (useGame((x) => x.sub.more) ?? 'life') as Sub;
  const setSub = useGame((x) => x.setSub);
  const dev = useGame((x) => x.prefs.dev);
  const setTab = useGame((x) => x.setTab);
  const items: [Sub, string][] = [
    ['life', 'Жизнь'],
    ['realty', 'Недвижимость'],
    ['alt', 'Альтернативы'],
    ['economy', 'Экономика'],
    ['analytics', 'Аналитика'],
    ['ach', 'Достижения'],
    ['calc', 'Калькуляторы'],
    ['help', 'Справка'],
    ['records', 'Сценарии'],
    ['settings', 'Настройки'],
    ...(dev ? [['dev', 'Dev'] as [Sub, string]] : []),
  ];
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => setTab('shop')} className="rounded-full border border-line px-3 min-h-[36px] text-sm text-mute hover:text-ink">
          Покупки
        </button>
        {items.map(([k, l]) => (
          <button key={k} onClick={() => setSub('more', k)} className={cx('rounded-full border px-3 min-h-[36px] text-sm', sub === k ? 'border-acc bg-acc/10' : 'border-line text-mute hover:text-ink')}>
            {l}
          </button>
        ))}
      </div>
      {sub === 'life' && <Life />}
      {sub === 'realty' && <Realty />}
      {sub === 'alt' && <Alt />}
      {sub === 'economy' && <Economy />}
      {sub === 'analytics' && <Analytics />}
      {sub === 'ach' && <Achievements />}
      {sub === 'calc' && <Calcs />}
      {sub === 'help' && <Help />}
      {sub === 'records' && <Records />}
      {sub === 'settings' && <Settings />}
      {sub === 'dev' && <Dev />}
    </>
  );
}

// ───────── жизнь ─────────
const LEVEL_NAME = ['', 'Экономно', 'Скромно', 'Комфортно', 'Состоятельно', 'Роскошно'];
const SKILL_NAME: Record<SkillId, string> = { finance: 'Финансы', sales: 'Продажи', management: 'Управление', it: 'IT', negotiation: 'Переговоры' };

function CareerBox() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const p = s.player;
  if (!p.job || p.retired) return null;
  const lad = LADDERS[p.background];
  if (p.background === 'student' && !s.stats.graduated) return <div className="mt-3 rounded-xl bg-panel2 p-3 text-sm text-mute">Карьера начнётся после диплома: с должности «Младший специалист».</div>;
  const next = nextCareerStep(s);
  const wait = weeksToEligible(s);
  const ch = promotionChance(s);
  const ask = askChance(s);
  const skill = p.skills[lad.skill];
  return (
    <div className="mt-3 rounded-xl bg-panel2 p-3 text-sm">
      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {lad.steps.map((st, i) => (
          <div key={st.title} className={cx('shrink-0 rounded-lg px-2 py-1 text-[11px]', i === p.career.rank ? 'bg-acc text-black font-semibold' : i < p.career.rank ? 'bg-acc/20' : 'bg-bg text-mute')}>
            {st.title} <span className="opacity-70">×{String(st.mult).replace('.', ',')}</span>
          </div>
        ))}
      </div>
      {next ? (
        <div className="mt-2 space-y-1">
          <div>Следующая ступень: <b>{next.title}</b>, оклад вырастет на {pct(next.mult / (careerStep(s)?.mult ?? 1) - 1, 0)}.</div>
          <div className="text-mute">
            {wait > 0 ? `Право на повышение через ${weeks(wait)}. ` : `Шанс повышения в этом квартале: ${pct(ch, 0)}. `}
            Решает навык «{SKILL_NAME[lad.skill]}»: у вас {skill.toFixed(1).replace('.', ',')}, для уверенного роста нужно {String(next.need).replace('.', ',')}. Курсы ниже поднимают его на 1.
          </div>
          <Btn small kind="soft" disabled={ask <= 0} onClick={() => act({ t: 'askPromotion' })}>Попросить повышение{ask > 0 ? ` · шанс ${pct(ask, 0)}` : ''}</Btn>
        </div>
      ) : (
        <div className="mt-2">Вы на вершине карьерной лестницы.</div>
      )}
    </div>
  );
}

function Life() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const setTab = useGame((x) => x.setTab);
  const p = s.player;
  const lc = livingCost(s);
  const time = timeUse(s);
  const P = PROFILES[s.profile];
  const itemPrice = (k: StatusItem['kind']) => Math.round(((k === 'car' ? 2_500_000 : k === 'watch' ? 600_000 : 1_500_000) / P.ppp) * 100 * s.macro.cpi);
  return (
    <>
      <Card title={`${p.name}, ${Math.floor(age(s))} лет`} right={BACKGROUNDS[p.background].label}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Stat label="Работа">{p.job ? <>{p.job.title}{p.job.fte < 1 ? ' (полставки)' : ''}</> : p.jobSearch ? 'Ищу работу' : p.retired ? 'Пенсия' : 'Нет'}</Stat>
          <Stat label="Зарплата до налога">{p.job ? <M v={Math.round(p.job.monthly * p.job.fte)} /> : '—'}</Stat>
          <Stat label="Время в неделю">{Math.round(time.total)} из 60 ч</Stat>
        </div>
        {p.job && <div className="text-xs text-mute mt-1">{p.job.employer}. Индексация раз в год примерно на инфляцию; настоящий рост — через повышения.</div>}
        <CareerBox />
        <div className="mt-3 flex flex-wrap gap-2">
          {p.job ? (
            <>
              <Btn small kind="danger" onClick={() => act({ t: 'jobQuit' })}>Уволиться</Btn>
              <Btn small kind="soft" onClick={() => act({ t: 'jobSearch', fte: p.job!.fte === 1 ? 0.5 : 1 })}>{p.job.fte === 1 ? 'Перейти на полставки' : 'Искать полную ставку'}</Btn>
            </>
          ) : (
            !p.jobSearch && !p.retired && (
              <>
                <Btn small kind="primary" onClick={() => act({ t: 'jobSearch', fte: 1 })}>Искать работу</Btn>
                <Btn small kind="soft" onClick={() => act({ t: 'jobSearch', fte: 0.5 })}>Полставки</Btn>
              </>
            )
          )}
          {p.jobSearch && <span className="text-sm text-mute">Поиск закончится через {weeks(Math.max(0, p.jobSearch.untilWeek - s.week))}</span>}
        </div>
      </Card>

      <Card title="Стресс" right={<span className={cx('num', p.stress > 70 ? 'text-down' : p.stress > 50 ? 'text-warn' : 'text-up')}>{Math.round(p.stress)}/100</span>}>
        <Bar v={p.stress} max={100} tone={p.stress > 70 ? 'down' : p.stress > 50 ? 'warn' : 'acc'} />
        <div className="mt-2 text-sm text-mute">Растёт от переработки, просрочек и проблемного бизнеса. 4 недели выше 80 — выгорание: 2 недели без сил, бизнес без управляющего проседает.</div>
        <Btn small kind="soft" className="mt-2" disabled={s.week < p.vacationUntil} onClick={() => act({ t: 'vacation' })}>Отпуск за {money(Math.round(lc.other * 0.6), s.profile)}: стресс −30</Btn>
      </Card>

      <Card title={<Term id="lifestyle">Уровень жизни</Term>} right={LEVEL_NAME[p.livingLevel]}>
        <div className="grid grid-cols-5 gap-1">
          {[1, 2, 3, 4, 5].map((l) => {
            const cost = Math.round(lc.total * (l === p.livingLevel ? 1 : (HOUSING_MULT[l] * 0.45 + OTHER_MULT[l] * 0.55) / (HOUSING_MULT[p.livingLevel] * 0.45 + OTHER_MULT[p.livingLevel] * 0.55)));
            return (
              <button key={l} onClick={() => act({ t: 'lifestyle', level: l })} className={cx('rounded-xl border p-2 text-center', l === p.livingLevel ? 'border-acc bg-acc/10' : 'border-line')}>
                <div className="text-xs">{LEVEL_NAME[l]}</div>
                <div className="text-[11px] text-mute num">{money(cost, s.profile, { compact: true })}</div>
              </button>
            );
          })}
        </div>
        <div className="mt-3 space-y-1 text-sm">
          <Row l={p.ownsHome ? 'Коммунальные (своё жильё)' : 'Аренда жилья'} r={<M v={lc.housing} />} />
          <Row l="Еда, транспорт, связь" r={<M v={lc.other} />} />
        </div>
        <div className="mt-2 text-xs text-mute">Выше уровень — ниже стресс, но меньше остаётся на инвестиции. Своя квартира убирает аренду, остаются коммунальные.</div>
      </Card>

      <Card title="Навыки" right="растут от практики и курсов">
        {(Object.keys(p.skills) as SkillId[]).map((k) => (
          <div key={k} className="grid grid-cols-[100px_minmax(0,1fr)_auto] items-center gap-3 py-1">
            <span className="text-sm">{SKILL_NAME[k]}</span>
            <Bar v={p.skills[k]} max={10} />
            <Btn small kind="soft" onClick={() => act({ t: 'course', skill: k })}>Курс +1</Btn>
          </div>
        ))}
        <div className="text-xs text-mute mt-1">Курс стоит {money(Math.round((25_000 / P.ppp) * 100 * s.macro.cpi), s.profile)}. Главный навык профессии ускоряет повышения. Продажи — выше конверсия, управление — команда работает лучше, переговоры — дешевле покупки бизнеса и проще просить повышение.</div>
      </Card>

      <Card title="Статусные вещи" right="деньги, которые дешевеют">
        {p.items.filter((it) => !it.model).map((it) => (
          <Row key={it.id} l={it.name} sub={`куплено ${dateStr(it.boughtWeek)}`} r={<div className="flex items-center gap-2"><M v={it.value} /><Btn small kind="soft" onClick={() => act({ t: 'sellItem', id: it.id })}>Продать</Btn></div>} />
        ))}
        <div className="mt-2 flex flex-wrap gap-2">
          {(['watch', 'art'] as const).map((k) => (
            <Btn key={k} small kind="soft" onClick={() => act({ t: 'buyItem', kind: k })}>
              {k === 'watch' ? 'Часы' : 'Картина'} · {money(itemPrice(k), s.profile, { compact: true })}
            </Btn>
          ))}
          <Btn small kind="primary" onClick={() => setTab('shop')}>Машины, дома, яхты →</Btn>
        </div>
      </Card>
    </>
  );
}

// ───────── недвижимость ─────────
function Realty() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const open = useGame((x) => x.open);
  const [mortgage, setMortgage] = useState(true);
  const [downPct, setDownPct] = useState(0.2);
  const [years, setYears] = useState(20);
  const [living, setLiving] = useState(false);
  const can = unlocked(s, 'realEstate');
  const rate = s.macro.keyRate + 0.01;
  return (
    <>
      {s.properties.length > 0 && (
        <Card title="Ваша недвижимость">
          {s.properties.map((p) => {
            const gross = marketRent(s, p) * 12;
            return (
              <div key={p.id} className="py-2.5 border-b border-line/50 last:border-0">
                <div className="flex justify-between gap-2">
                  <b>{p.name}</b>
                  <M v={p.value} />
                </div>
                <div className="text-xs text-mute">
                  {p.living ? 'Живёте сами' : p.businessId ? 'Занято вашим бизнесом' : p.tenant ? <>Арендатор платит <M v={p.tenant.rent} />/мес до {dateStr(p.tenant.until)}</> : <span className="text-warn">Пустует {p.vacantSince !== null ? weeks(s.week - p.vacantSince) : ''}</span>}
                  {' · '}куплено за <M v={p.bought} /> · доходность аренды {pct(gross / p.value, 1)}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {p.sale ? (
                    <><Pill tone="warn">{p.sale.urgent ? 'срочная продажа' : 'на продаже'}</Pill><Btn small kind="soft" onClick={() => act({ t: 'propSell', id: p.id, urgent: false })}>Снять с продажи</Btn></>
                  ) : (
                    <>
                      <Btn small kind="soft" onClick={() => act({ t: 'propSell', id: p.id, urgent: false })}>Продать по рынку (1–4 мес.)</Btn>
                      <Btn small kind="danger" onClick={() => act({ t: 'propSell', id: p.id, urgent: true })}>Срочно −10–25%</Btn>
                    </>
                  )}
                  {['retail', 'warehouse'].includes(p.kind) && s.businesses.some((b) => b.stage !== 'closed') && (
                    <select className={inputCls + ' w-auto min-h-[36px] text-sm'} value={p.businessId ?? ''} onChange={(e) => act({ t: 'propToBusiness', id: p.id, businessId: e.target.value || null })}>
                      <option value="">Не для бизнеса</option>
                      {s.businesses.filter((b) => b.stage !== 'closed').map((b) => <option key={b.id} value={b.id}>Под «{b.name}»</option>)}
                    </select>
                  )}
                </div>
              </div>
            );
          })}
        </Card>
      )}
      <Card title="Покупка" right={<Term id="mortgage">ипотека от {pct(rate, 1)}</Term>}>
        {!can && <div className="mb-3 text-sm text-warn">Инвестиционная недвижимость откроется на уровне «Предприниматель». Жильё для себя можно купить сейчас.</div>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Оплата"><Seg items={[['m', 'Ипотека'], ['c', 'Сразу']] as ['m' | 'c', string][]} value={mortgage ? 'm' : 'c'} onChange={(v) => setMortgage(v === 'm')} /></Field>
          {mortgage && <Field label={`Взнос ${Math.round(downPct * 100)}%`}><input type="range" min={0.2} max={0.9} step={0.05} value={downPct} onChange={(e) => setDownPct(Number(e.target.value))} className="w-full h-11" /></Field>}
          {mortgage && <Field label={`Срок ${years} лет`}><input type="range" min={5} max={30} step={1} value={years} onChange={(e) => setYears(Number(e.target.value))} className="w-full h-11" /></Field>}
        </div>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={living} onChange={(e) => setLiving(e.target.checked)} className="h-5 w-5 accent-[rgb(var(--acc))]" />Для себя: перестану платить аренду жилья</label>
        <div className="mt-3 space-y-2">
          {s.propertyOffers.map((o) => {
            const down = Math.round(o.price * downPct);
            const pay = annuity(o.price - down, rate, years * 12);
            const rent = Math.round((o.price * PROP_KIND[o.kind].yieldG) / 12);
            const commercial = PROP_KIND[o.kind].commercial;
            return (
              <div key={o.id} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <div><b>{PROP_KIND[o.kind].label}, {o.area} м²</b> <span className="text-mute text-sm">{DISTRICT[o.district]}</span></div>
                  <M v={o.price} className="font-semibold" />
                </div>
                <div className="text-xs text-mute num">аренда около <M v={rent} />/мес · {mortgage ? <>взнос <M v={down} /> + 1% сборы · платёж <M v={pay} />/мес</> : <>+1% сборы</>} · ещё {weeks(o.expires - s.week)}</div>
                {mortgage && rent < pay && !living && <div className="text-xs text-warn mt-1">Аренда не покрывает платёж: разницу платите из своего кармана.</div>}
                <Btn
                  small
                  kind="primary"
                  className="mt-2"
                  disabled={(!can && !living) || (living && commercial)}
                  onClick={() =>
                    mortgage
                      ? open({ k: 'contract', title: 'Ипотечный договор', okText: 'Подписать', action: { t: 'propBuy', offerId: o.id, mortgage: true, down, years, living }, lines: [['Объект', `${PROP_KIND[o.kind].label}, ${o.area} м²`], ['Цена', money(o.price, s.profile)], ['Первый взнос', money(down, s.profile)], ['Кредит', money(o.price - down, s.profile)], ['Ставка', pct(rate, 1)], ['Срок', years + ' лет'], ['Платёж', money(pay, s.profile) + ' в месяц'], ['Переплата', money(pay * years * 12 - (o.price - down), s.profile)]] })
                      : act({ t: 'propBuy', offerId: o.id, mortgage: false, living })
                  }
                >
                  Купить
                </Btn>
              </div>
            );
          })}
        </div>
        <div className="mt-2 text-xs text-mute">Квартира дорожает примерно на инфляцию плюс 1%, продаётся месяцами. Налог на имущество 0,2% в год, налог с прибыли при продаже раньше 5 лет.</div>
      </Card>
    </>
  );
}

// ───────── альтернативы ─────────
function Alt() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const [amt, setAmt] = useState<Record<string, number>>({});
  const hs = s.holdings.filter((h) => h.kind === 'p2p' || h.kind === 'venture');
  return (
    <>
      <Card title="Перепродажа партий" right="2–4 недели">
        {s.deals.length === 0 && <div className="text-sm text-mute">Новые предложения появляются раз в несколько недель.</div>}
        {s.deals.map((d) => (
          <Row key={d.id} l={d.name} sub={d.bought !== null ? `в работе, расчёт через ${weeks(Math.max(0, d.bought + d.weeks - s.week))}` : `обещают +${Math.round(d.expectedReturn * 100)}% · предложение ещё ${weeks(d.expires - s.week)}`} r={d.bought === null ? <Btn small kind="soft" onClick={() => act({ t: 'dealBuy', id: d.id })}>Вложить {money(d.cost, s.profile)}</Btn> : <M v={d.cost} />} />
        ))}
        <div className="text-xs text-mute mt-1">Каждая пятая партия зависает: вдвое дольше и в минус.</div>
      </Card>
      <Card title="P2P-займы и венчур">
        {s.altOffers.length === 0 && <div className="text-sm text-mute">Предложений нет. Они появляются раз в квартал.</div>}
        {s.altOffers.map((o) => (
          <div key={o.id} className="py-2.5 border-b border-line/50 last:border-0">
            <div className="flex justify-between gap-2"><b>{o.name}</b><Pill>{o.kind === 'p2p' ? 'P2P' : 'венчур'}</Pill></div>
            <div className="text-xs text-mute">
              {o.kind === 'p2p' ? <>Обещают {pct(o.rate ?? 0.2, 0)} годовых. Часть заёмщиков не вернёт, в кризис втрое больше. Выйти досрочно можно с потерей 10%.</> : <>70% стартапов закрываются в ноль, 20% возвращают 1–3×, 10% дают 10× и больше. Выход через 5–10 лет, продать раньше нельзя.</>}
            </div>
            <div className="mt-2 flex flex-wrap gap-2 items-center">
              <div className="w-44"><MoneyInput value={amt[o.id] ?? o.min} onChange={(v) => setAmt({ ...amt, [o.id]: v })} /></div>
              <Btn small kind="soft" onClick={() => act({ t: 'altInvest', id: o.id, amt: amt[o.id] ?? o.min })}>Вложить (мин. {money(o.min, s.profile)})</Btn>
            </div>
          </div>
        ))}
        {!unlocked(s, 'venture') && <div className="text-xs text-mute mt-2">Венчур откроется на уровне «Инвестор».</div>}
      </Card>
      {hs.length > 0 && (
        <Card title="Ваши вложения">
          {hs.map((h) => (
            <Row key={h.id} l={holdingName(s, h)} sub={h.kind === 'venture' ? `выход примерно ${dateStr(s.stats['vexit_' + h.id] ?? s.week)}` : `ставка ${pct(s.stats['p2p_rate_' + h.id] ?? 0.2, 0)}`} r={<div className="flex items-center gap-2"><M v={h.cost} />{h.kind === 'p2p' && <Btn small kind="soft" onClick={() => act({ t: 'sell', holdingId: h.id, qty: h.qty })}>Выйти</Btn>}</div>} />
          ))}
        </Card>
      )}
    </>
  );
}

// ───────── экономика ─────────
const SIGNAL: Record<string, string> = { yieldInversion: 'Инверсия доходностей', peHigh: 'Акции дорогие (высокий P/E)', delinquency: 'Растёт просрочка по кредитам', commodityDrop: 'Сырьё дешевеет' };

function Economy() {
  const s = useGame((x) => x.game!);
  const m = s.macro;
  const P = PROFILES[s.profile];
  const h = s.history;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card><Stat label="Ключевая ставка" term="keyrate">{pct(m.keyRate, 2)}</Stat></Card>
        <Card><Stat label="Инфляция за год" term="inflation">{pct(m.inflationYoY, 1)}</Stat></Card>
        <Card><Stat label="Цены с начала игры" term="cpi">×{m.cpi.toFixed(2)}</Stat></Card>
        <Card><Stat label="Безработица">{pct(m.unemployment, 1)}</Stat></Card>
      </div>
      <Card title="Следующее заседание ЦБ" right={dateStr(m.nextMeetingWeek)}>
        <div className="text-sm">{m.rateForecast !== null ? <>Аналитики ждут <b>{pct(m.rateForecast, 2)}</b>.</> : 'Прогноз появится за 2 недели до заседания.'} Высокая инфляция — ставку поднимут, вклады выгоднее, акции и облигации дешевеют.</div>
      </Card>
      <Card title="Тревожные сигналы" right={m.signals.length ? <span className="text-warn">{m.signals.length}</span> : 'нет'}>
        {m.signals.length === 0 ? <div className="text-sm text-mute">Сигналов нет. Это не гарантия: кризис может начаться и без них.</div> : m.signals.map((x) => <Row key={x.kind} l={SIGNAL[x.kind]} r={<span className="text-xs text-mute">с {dateStr(x.since)}</span>} />)}
        <div className="mt-2 text-xs text-mute">Сигналы появляются за 4–12 недель до кризиса, но бывают ложные тревоги. Один сигнал — шум, три — повод проверить подушку и плечо.</div>
      </Card>
      <Card title="Ставка и инфляция">
        <LineChart height={180} fmt={(v) => v.toFixed(1) + '%'} lines={[{ data: h.map((x) => ({ w: x.w, v: x.rate * 100 })), color: 'rgb(54,209,160)', title: 'ставка' }, { data: h.map((x) => ({ w: x.w, v: x.infl * 100 })), color: 'rgb(255,92,92)', title: 'инфляция' }]} />
      </Card>
      <Card title="Индекс акций">
        <LineChart height={160} fmt={(v) => num(v)} lines={[{ data: s.market.indexHistory.map((v, i, a) => ({ w: s.week - a.length + 1 + i, v })), area: true }]} />
      </Card>
      {P.foreign.length > 0 && (
        <Card title={`Курс ${P.foreign[0]}`} right={money(Math.round(m.fx[P.foreign[0]] * 100), s.profile, { cents: true })}>
          <LineChart height={140} lines={[{ data: h.map((x) => ({ w: x.w, v: x.fx })), color: 'rgb(201,162,39)' }]} />
        </Card>
      )}
      <Card title="Спрос по отраслям" right="1,00 = норма">
        {Object.entries(m.demand).map(([k, v]) => (
          <div key={k} className="grid grid-cols-[120px_minmax(0,1fr)_48px] items-center gap-2 py-0.5 text-sm">
            <span>{({ essentials: 'Продукты', cafe: 'Кафе', services: 'Услуги', luxury: 'Люкс', discount: 'Дискаунтеры', online: 'Онлайн', b2b: 'B2B', auto: 'Авто' } as Record<string, string>)[k]}</span>
            <Bar v={v} max={1.6} tone={v < 0.85 ? 'down' : v > 1.1 ? 'acc' : 'mute'} />
            <span className="num text-right">{v.toFixed(2)}</span>
          </div>
        ))}
      </Card>
      {s.crisesDone.length > 0 && (
        <Card title="Пережитые кризисы">
          {s.crisesDone.map((id, i) => (
            <Row key={i} l={CRISIS[id].name} sub={CRISIS[id].proto} r="" />
          ))}
        </Card>
      )}
    </>
  );
}

// ───────── аналитика ─────────
function Analytics() {
  const s = useGame((x) => x.game!);
  const open = useGame((x) => x.open);
  const b = breakdown(s);
  const h = s.history;
  const first = h[0];
  const years = s.week / 52;
  const realCagr = years >= 1 && first.real > 0 && realNetWorth(s) > 0 ? Math.pow(realNetWorth(s) / first.real, 1 / years) - 1 : null;
  const idxCagr = years >= 1 ? Math.pow(s.market.index / 1000, 1 / years) - 1 : null;
  const passive = passiveIncome(s);
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card><Stat label="Реальный рост в год">{realCagr === null ? '—' : pct(realCagr, 1, true)}</Stat></Card>
        <Card><Stat label="Индекс в год" term="index">{idxCagr === null ? '—' : pct(idxCagr, 1, true)}</Stat></Card>
        <Card><Stat label="Пассивный доход" term="passive"><M v={passive} /></Stat></Card>
        <Card><Stat label="Соперник">{s.rival.name}<div className="text-sm"><M v={s.rival.netWorth} compact /></div></Stat></Card>
      </div>
      <Card title="Капитал против индекса и инфляции" right="старт = 100">
        <LineChart
          height={220}
          fmt={(v) => num(v)}
          lines={[
            { data: h.map((x) => ({ w: x.w, v: first.nw > 0 ? (x.nw / first.nw) * 100 : 0 })), title: 'вы' },
            { data: h.map((x) => ({ w: x.w, v: x.idx / 10 })), color: 'rgb(124,140,248)', title: 'индекс' },
            { data: h.map((x) => ({ w: x.w, v: x.cpi * 100 })), color: 'rgb(255,92,92)', dashed: true, title: 'цены' },
          ]}
        />
        <div className="text-xs text-mute">Ваш капитал включает сбережения из зарплаты, поэтому растёт быстрее индекса и без инвестиций. Честное сравнение — годовые отчёты.</div>
      </Card>
      <Card title="Долги и активы">
        <Row l="Активы" r={<M v={b.assets} />} />
        <Row l="Долги" r={<M v={-b.debt} />} />
        <Row l="Капитал" r={<M v={b.nw} className="font-semibold" />} />
      </Card>
      <Card title="Годовые отчёты">
        {s.yearReports.length === 0 ? (
          <div className="text-sm text-mute">Первый отчёт — через {weeks(52 - (s.week % 52))}.</div>
        ) : (
          [...s.yearReports].reverse().map((r) => (
            <button key={r.year} onClick={() => open({ k: 'year' })} className="w-full text-left">
              <Row l={`${r.year} год`} sub={`инфляция ${pct(r.inflation, 1)} · индекс ${pct(r.indexReturn, 1, true)} · налоги ${money(r.taxes, s.profile)}`} r={<span className={cx('num', r.realReturn >= 0 ? 'text-up' : 'text-down')}>{pct(r.realReturn, 1, true)} реально</span>} />
            </button>
          ))
        )}
      </Card>
      {s.reviews.length > 0 && (
        <Card title="Разборы полётов">
          {s.reviews.map((r, i) => (
            <button key={i} onClick={() => open({ k: 'review' })} className="w-full text-left"><Row l={r.kind === 'bankruptcy' ? 'Банкротство' : 'Потеря'} sub={dateStr(r.week)} r={<M v={-r.loss} />} /></button>
          ))}
        </Card>
      )}
      <Card title="Журнал операций" right={<button className="underline" onClick={() => open({ k: 'ledger' })}>открыть</button>}>
        <div className="text-sm text-mute">Каждая копейка с причиной и контрагентом. Последние 2 года подробно, раньше — помесячные итоги.</div>
      </Card>
    </>
  );
}

function Achievements() {
  const s = useGame((x) => x.game!);
  return (
    <Card title="Достижения" right={`${s.achievements.length} из ${ACHIEVEMENTS.length}`}>
      <div className="grid gap-2 sm:grid-cols-2">
        {ACHIEVEMENTS.map((a) => {
          const got = s.achievements.includes(a.id);
          return (
            <div key={a.id} className={cx('rounded-xl border p-3', got ? 'border-acc/50 bg-acc/5' : 'border-line opacity-60')}>
              <div className="font-medium text-sm">{got ? '★ ' : ''}{a.hidden && !got ? 'Скрытое достижение' : a.title}</div>
              <div className="text-xs text-mute">{a.hidden && !got ? 'Откроется само' : a.desc}</div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ───────── калькуляторы ─────────
function Calcs() {
  const s = useGame((x) => x.game!);
  const P = PROFILES[s.profile];
  const [sum, setSum] = useState(Math.round((1_000_000 / P.ppp) * 100));
  const [rate, setRate] = useState(Math.round(s.macro.keyRate * 1000) / 10);
  const [years, setYears] = useState(10);
  const [monthly, setMonthly] = useState(Math.round((10_000 / P.ppp) * 100));
  const [infl, setInfl] = useState(Math.round(s.macro.inflationYoY * 1000) / 10);
  const pay = annuity(sum, rate / 100, years * 12);
  const fv = compound(sum, rate / 100, years);
  const r = rate / 100 / 12;
  const fvContrib = r > 0 ? Math.round(monthly * ((Math.pow(1 + r, years * 12) - 1) / r)) : monthly * years * 12;
  const real = (fv + fvContrib) / Math.pow(1 + infl / 100, years);
  const need = livingCost(s).total * 12 * 25;
  return (
    <>
      <Card title="Параметры">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Сумма"><MoneyInput value={sum} onChange={setSum} /></Field>
          <Field label="Пополнение в месяц"><MoneyInput value={monthly} onChange={setMonthly} /></Field>
          <Field label={`Ставка ${rate}% годовых`}><input type="range" min={0} max={40} step={0.5} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="w-full h-11" /></Field>
          <Field label={`Срок ${years} лет`}><input type="range" min={1} max={40} value={years} onChange={(e) => setYears(Number(e.target.value))} className="w-full h-11" /></Field>
          <Field label={`Инфляция ${infl}%`}><input type="range" min={0} max={30} step={0.5} value={infl} onChange={(e) => setInfl(Number(e.target.value))} className="w-full h-11" /></Field>
        </div>
      </Card>
      <div className="grid gap-3 sm:grid-cols-3">
        <Card title={<Term id="compound">Сложный процент</Term>}><M v={fv + fvContrib} className="text-xl font-bold" /><div className="text-xs text-mute">из них внесено <M v={sum + monthly * years * 12} /></div></Card>
        <Card title="В ценах сегодня"><M v={Math.round(real)} className="text-xl font-bold" /><div className="text-xs text-mute">после инфляции {infl}% в год</div></Card>
        <Card title={<Term id="annuity">Кредит</Term>}><M v={pay} className="text-xl font-bold" /><div className="text-xs text-mute">в месяц, переплата <M v={pay * years * 12 - sum} /></div></Card>
      </div>
      <Card title={<Term id="fire">Сколько нужно для независимости</Term>}>
        <div className="text-sm">При ваших расходах <M v={livingCost(s).total} /> в месяц нужно около <M v={need} className="font-semibold" /> (25 годовых расходов).</div>
      </Card>
    </>
  );
}

function Help() {
  const [q, setQ] = useState('');
  const list = GLOSSARY.filter((t) => !q || (t.term + t.short + (t.long ?? '')).toLowerCase().includes(q.toLowerCase()));
  const groups = [...new Set(list.map((t) => t.group))];
  return (
    <>
      <input className={inputCls} placeholder="Поиск по справке" value={q} onChange={(e) => setQ(e.target.value)} />
      {groups.map((g) => (
        <Card key={g} title={g}>
          {list.filter((t) => t.group === g).map((t) => (
            <details key={t.id} className="py-2 border-b border-line/50 last:border-0">
              <summary className="cursor-pointer font-medium">{t.term}</summary>
              <div className="mt-1 text-sm">{t.short}</div>
              {t.long && <div className="mt-1 text-sm text-mute">{t.long}</div>}
            </details>
          ))}
        </Card>
      ))}
      <Card title="Как устроена модель">
        <div className="text-sm text-mute space-y-2">
          <p>Экономика ходит по циклу: рост, перегрев, спад, кризис, восстановление. Решение о кризисе принимается при входе в перегрев, поэтому сигналы появляются заранее.</p>
          <p>Цена акции = справедливая стоимость (прибыль × P/E, который зависит от ставки) × настроение рынка × настроение отрасли × случайность × новости. В карточке акции видно, какая часть сколько дала за неделю.</p>
          <p>Рынок в игре проще настоящего: распределения доходностей с толстыми хвостами, но без микроструктуры, налоги и законы упрощены, сделаны по мотивам реальных.</p>
          <p>Одинаковый seed — одинаковая экономика: случайность привязана к неделе, а не к вашим действиям. Перезагрузка не меняет будущее.</p>
          <p>Графики: TradingView Lightweight Charts (лицензия Apache 2.0).</p>
          <p>Кризисы сделаны по мотивам: {CRISES.map((c) => c.proto).join('; ')}.</p>
        </div>
      </Card>
    </>
  );
}

// ───────── сценарии и рекорды ─────────
interface Rec { id: string; name: string; value: number; label: string; win: boolean; date: string; profile: 'RUB' | 'USD' }

function Records() {
  const s = useGame((x) => x.game!);
  const [recs, setRecs] = useState<Rec[]>([]);
  useEffect(() => {
    void getPref<Rec[]>('records', []).then(setRecs);
  }, []);
  const sc = SCENARIOS.find((x) => x.id === s.scenarioId);
  const res = sc ? sc.score(s) : null;
  const done = sc && s.week >= sc.weeks;
  const save = async () => {
    if (!sc || !res) return;
    const next = [...recs, { id: sc.id, name: s.player.name, value: res.value, label: res.label, win: res.win, date: new Date().toLocaleDateString('ru-RU'), profile: s.profile }];
    setRecs(next);
    await setPref('records', next);
  };
  return (
    <>
      {sc && res && (
        <Card title={`Сценарий: ${sc.title}`} right={done ? 'завершён' : `осталось ${weeks(sc.weeks - s.week)}`}>
          <div className="text-sm text-mute">{sc.desc}</div>
          <div className="mt-2">{res.label}: <M v={res.value} className="font-semibold" /> {res.win ? <Pill tone="up">цель достигнута</Pill> : <Pill>пока нет</Pill>}</div>
          {done && <Btn kind="primary" className="mt-3" onClick={() => void save()}>Записать результат</Btn>}
        </Card>
      )}
      {SCENARIOS.map((x) => {
        const list = recs.filter((r) => r.id === x.id).sort((a, b) => b.value - a.value).slice(0, 5);
        return (
          <Card key={x.id} title={x.title} right={`${x.weeks / 52 >= 1 ? (x.weeks / 52).toFixed(0) + ' г.' : weeks(x.weeks)}`}>
            <div className="text-sm text-mute mb-2">{x.desc}</div>
            {list.length === 0 ? <div className="text-xs text-mute">Рекордов пока нет. Начните сценарий с экрана новой игры.</div> : list.map((r, i) => <Row key={i} l={`${i + 1}. ${r.name}`} sub={r.date} r={<>{money(r.value, r.profile)} {r.win && '★'}</>} />)}
          </Card>
        );
      })}
    </>
  );
}

// ───────── настройки ─────────
function Settings() {
  const s = useGame((x) => x.game!);
  const save = useGame((x) => x.save);
  const loadSlot = useGame((x) => x.loadSlot);
  const exportText = useGame((x) => x.exportText);
  const prefs = useGame((x) => x.prefs);
  const setPrefs = useGame((x) => x.setPrefs);
  const quit = useGame((x) => x.quit);
  const toast = useGame((x) => x.toast);
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [kind, setKind] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const refresh = () => void listSlots().then(setSlots);
  useEffect(() => {
    refresh();
    void storageKind().then(setKind);
  }, []);
  const text = useMemo(() => (copied ? exportText() : ''), [copied, exportText]);
  return (
    <>
      <Card title="Сохранения" right={kind === 'idb' ? 'IndexedDB' : kind === 'local' ? 'localStorage' : 'только эта вкладка'}>
        {kind === 'memory' && <div className="mb-3 text-sm text-warn">Браузер не даёт сохранять данные на этой странице. Используйте «Скопировать сохранение» и храните текст у себя.</div>}
        {SLOTS.map((k) => {
          const x = slots.find((y) => y.slot === k);
          return (
            <Row
              key={k}
              l={k === 'auto' ? 'Автосохранение (каждые 4 недели)' : `Слот ${k.slice(-1)}`}
              sub={x ? `${x.label} · неделя ${x.week} · ${new Date(x.savedAt).toLocaleString('ru-RU')}` : 'пусто'}
              r={
                <div className="flex gap-1">
                  {k !== 'auto' && <Btn small kind="soft" onClick={() => void save(k).then(() => { refresh(); toast({ title: 'Сохранено', text: `Слот ${k.slice(-1)}`, tone: 'info' }); })}>Сохранить</Btn>}
                  {x && <Btn small onClick={() => void loadSlot(k)}>Загрузить</Btn>}
                  {x && k !== 'auto' && <Btn small kind="danger" onClick={() => void deleteSlot(k).then(refresh)}>✕</Btn>}
                </div>
              }
            />
          );
        })}
      </Card>
      <Card title="Экспорт и импорт">
        <div className="flex flex-wrap gap-2">
          <Btn
            kind="soft"
            onClick={async () => {
              const t = exportText();
              try {
                await navigator.clipboard.writeText(t);
                toast({ title: 'Скопировано', text: `${Math.round(t.length / 1024)} КБ в буфере обмена`, tone: 'info' });
              } catch {
                setCopied(true);
              }
            }}
          >
            Скопировать сохранение
          </Btn>
          {standalonePage && (
            <Btn
              kind="soft"
              onClick={() => {
                const s = useGame.getState().game;
                const ok = downloadText(`lamcash-${s ? 'week' + s.week : 'save'}.json`, exportText());
                if (!ok) toast({ title: 'Не получилось', text: 'Браузер запретил загрузку — используйте копирование', tone: 'warn' });
              }}
            >
              Скачать файлом
            </Btn>
          )}
          <InstallButton />
        </div>
        {copied && <textarea readOnly className={inputCls + ' mt-2 h-32 font-mono text-xs'} value={text} onFocus={(e) => e.target.select()} />}
        <div className="mt-3"><ImportBox /></div>
      </Card>
      <Card title="Интерфейс">
        {(
          [
            ['sound', 'Звуки'],
            ['haptics', 'Вибрация на телефоне'],
            ['reduced', 'Меньше анимации'],
            ['dev', 'Dev-панель (для отладки)'],
          ] as const
        ).map(([k, l]) => (
          <label key={k} className="flex items-center justify-between py-2">
            <span>{l}</span>
            <input type="checkbox" className="h-6 w-6 accent-[rgb(var(--acc))]" checked={prefs[k]} onChange={(e) => setPrefs({ [k]: e.target.checked })} />
          </label>
        ))}
      </Card>
      <Card title="Партия">
        <div className="text-sm text-mute">Seed мира: <span className="num text-ink">{s.seed}</span> · сложность {({ easy: 'лёгкая', realistic: 'реалистичная', hardcore: 'хардкор' } as const)[s.difficulty]} · экономика {s.profile}</div>
        {confirmQuit ? (
          <div className="mt-3 flex gap-2"><Btn kind="danger" onClick={quit}>Да, в главное меню</Btn><Btn onClick={() => setConfirmQuit(false)}>Отмена</Btn></div>
        ) : (
          <Btn className="mt-3" onClick={() => { void save('auto', 'Автосохранение'); setConfirmQuit(true); }}>Выйти в меню</Btn>
        )}
      </Card>
    </>
  );
}

export function ImportBox() {
  const importText = useGame((x) => x.importText);
  const [txt, setTxt] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const load = (t: string) => setErr(importText(t));
  return (
    <div className="space-y-2">
      <input
        type="file"
        accept=".json,application/json,text/plain"
        className="block w-full text-sm text-mute file:mr-3 file:rounded-lg file:border-0 file:bg-panel2 file:px-3 file:py-2 file:text-ink"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) load(await f.text());
        }}
      />
      <textarea className={inputCls + ' h-24 font-mono text-xs py-2'} placeholder="…или вставьте текст сохранения" value={txt} onChange={(e) => setTxt(e.target.value)} />
      <Btn small kind="soft" disabled={!txt} onClick={() => load(txt)}>Загрузить из текста</Btn>
      {err && <div className="text-sm text-down">{err}</div>}
    </div>
  );
}

// ───────── dev ─────────
function Dev() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const step = useGame((x) => x.step);
  const tickMs = useGame((x) => x.tickMs);
  const [ev, setEv] = useState(EVENTS[0].id);
  const [cr, setCr] = useState(CRISES[0].id);
  const P = PROFILES[s.profile];
  return (
    <Card title="Dev-панель" right={`тик ${tickMs.toFixed(1)} мс`}>
      <div className="space-y-3 text-sm">
        <div>Фаза: <b>{s.macro.hidden.phase}</b> с недели {s.macro.hidden.phaseStart}, длина {s.macro.hidden.phaseLen}. Кризис: {s.crisis ? `${s.crisis.templateId}, сигналы с ${s.crisis.signalsFrom}, удар ${s.crisis.impact}, дно ${s.crisis.bottom}` : 'не запланирован'}</div>
        <div className="flex flex-wrap gap-2">
          <Btn small kind="soft" onClick={() => act({ t: 'dev', cmd: 'money', amt: Math.round((1_000_000 / P.ppp) * 100) })}>+1 млн</Btn>
          <Btn small kind="soft" onClick={() => step(52)}>+1 год</Btn>
          <Btn small kind="soft" onClick={() => step(13)}>+13 недель</Btn>
        </div>
        <div className="flex flex-wrap gap-2">
          <select className={inputCls + ' w-auto'} value={ev} onChange={(e) => setEv(e.target.value)}>{EVENTS.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select>
          <Btn small kind="soft" onClick={() => act({ t: 'dev', cmd: 'event', id: ev })}>Вызвать событие</Btn>
        </div>
        <div className="flex flex-wrap gap-2">
          <select className={inputCls + ' w-auto'} value={cr} onChange={(e) => setCr(e.target.value)}>{CRISES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <Btn small kind="soft" onClick={() => act({ t: 'dev', cmd: 'crisis', id: cr })}>Кризис через 8 недель</Btn>
        </div>
        <div className="text-xs text-mute">Скрытые параметры: надёжность банков {s.banks.map((b) => `${b.name} ${b.hidden.reliability.toFixed(2)}`).join(', ')}.</div>
      </div>
    </Card>
  );
}

export { Empty };

function InstallButton() {
  const [, force] = useState(0);
  useEffect(() => onInstallChange(() => force((x) => x + 1)), []);
  if (!canInstall()) return null;
  return <Btn kind="soft" onClick={() => void install()}>Установить приложение</Btn>;
}
