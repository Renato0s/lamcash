import { useMemo, useRef, useState } from 'react';
import { useGame } from '../store/game';
import { Btn, Card, Delta, M, Stat, Term, cx, Bar, Row } from './kit';
import { LineChart } from './charts';
import { breakdown, levelIndex, realNetWorth } from '../engine/valuation';
import { monthlyCashflow, cushion, attention } from '../engine/selectors';
import { LEVELS, PROFILES } from '../config/profiles';
import { MENTOR, passiveIncome } from '../engine/scoring';
import { money, tr, shortDate, pct } from '../i18n/format';
import { livingCost } from '../engine/player';
import type { AssetClass, Tx } from '../engine/types';
import { DreamCard } from './Shop';

const TIER = [
  { name: 'Classic', bg: 'linear-gradient(135deg,#2a2f37,#15181d)', ink: '#e8ebef' },
  { name: 'Gold', bg: 'linear-gradient(135deg,#6b5524,#2a2114 70%)', ink: '#f6e7c4' },
  { name: 'Platinum', bg: 'linear-gradient(135deg,#7d8590,#2c3138 70%)', ink: '#f3f5f8' },
  { name: 'Black', bg: 'linear-gradient(135deg,#0d0e10,#26282c 70%)', ink: '#d9dde3' },
  { name: 'Infinite', bg: 'linear-gradient(135deg,#0f3b33,#0a1714 70%)', ink: '#c8fbe9' },
];

export function BankCard() {
  const s = useGame((x) => x.game!);
  const reduced = useGame((x) => x.prefs.reduced);
  const ref = useRef<HTMLDivElement>(null);
  const card = s.accounts.find((a) => a.kind === 'card')!;
  const lvl = Math.max(levelIndex(s), s.stats.maxLevel ?? 0);
  const tier = TIER[lvl];
  const move = (e: React.PointerEvent) => {
    if (reduced || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    ref.current.style.transform = `perspective(900px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg)`;
    ref.current.style.setProperty('--sx', `${(x + 0.5) * 100}%`);
  };
  const leave = () => ref.current && (ref.current.style.transform = '');
  return (
    <div
      ref={ref}
      onPointerMove={move}
      onPointerLeave={leave}
      className="relative aspect-[1.586] w-full max-w-[420px] rounded-[22px] p-5 shadow-2xl transition-transform duration-200 overflow-hidden select-none"
      style={{ background: tier.bg, color: tier.ink }}
    >
      <div className="absolute inset-0 card-shine opacity-60 pointer-events-none" style={{ backgroundPosition: 'var(--sx,50%) 0' }} />
      <div className="relative flex h-full flex-col">
        <div className="flex items-start justify-between">
          <div className="font-bold tracking-tight">{s.banks[0].name}</div>
          <div className="text-xs opacity-80">{tier.name}</div>
        </div>
        <div className="mt-3 h-8 w-11 rounded-md" style={{ background: 'linear-gradient(135deg,#d9c38a,#9c8547)' }} aria-hidden />
        <div className="mt-auto">
          <div className="text-xs opacity-70">Баланс карты</div>
          <div className={cx('text-[26px] sm:text-[30px] font-bold num', card.bal < 0 && 'text-down')}>{money(card.bal, s.profile)}</div>
          <div className="mt-2 flex items-end justify-between text-xs opacity-80">
            <span className="tracking-widest">•••• {String(4000 + (s.seed % 6000)).slice(-4)}</span>
            <span className="uppercase tracking-wide truncate max-w-[55%]">{s.player.nameLatin}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

const CLS_LABEL: Record<AssetClass, string> = {
  cash: 'Деньги', deposits: 'Вклады', stocks: 'Акции', bonds: 'Облигации', funds: 'Фонды', fx: 'Валюта', gold: 'Золото', crypto: 'Крипта', realEstate: 'Недвижимость', business: 'Бизнес', alt: 'Альтернативы', items: 'Вещи',
};
const CLS_COLOR: Record<AssetClass, string> = {
  cash: '#8d94a0', deposits: '#5aa9e6', stocks: '#36d1a0', bonds: '#7c8cf8', funds: '#2bb3a3', fx: '#c9a227', gold: '#e5b94e', crypto: '#e07b39', realEstate: '#b57edc', business: '#ef6f6c', alt: '#9aa35f', items: '#6d7380',
};

export function Home() {
  const s = useGame((x) => x.game!);
  const report = useGame((x) => x.report);
  const open = useGame((x) => x.open);
  const setTab = useGame((x) => x.setTab);
  const act = useGame((x) => x.act);
  const b = breakdown(s);
  const real = realNetWorth(s);
  const cf = monthlyCashflow(s);
  const cu = cushion(s);
  const lvl = Math.max(levelIndex(s), s.stats.maxLevel ?? 0);
  const next = LEVELS[lvl + 1];
  const P = PROFILES[s.profile];
  const nextMin = next ? Math.round((next.min / P.ppp) * 100) : 0;
  const passive = passiveIncome(s);
  const need = livingCost(s).total;
  const hist = s.history;
  const lastWeek = report ? report.nwEnd - report.nwStart : 0;
  const classes = (Object.keys(b.cls) as AssetClass[]).filter((k) => b.cls[k] > 0);
  const total = classes.reduce((a, k) => a + b.cls[k], 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,420px)_minmax(0,1fr)] items-stretch">
        <BankCard />
        <Card className="flex flex-col justify-between">
          <div>
            <div className="text-xs text-mute"><Term id="networth">Капитал</Term></div>
            <div className={cx('text-[34px] font-bold leading-tight num', b.nw < 0 && 'text-down')}>{money(b.nw, s.profile, { compact: Math.abs(b.nw) > 1e10 })}</div>
            {report && (
              <button onClick={() => open({ k: 'week' })} className="mt-1 text-sm hover:underline">
                <Delta v={lastWeek} base={report.nwStart} /> <span className="text-mute">за неделю · почему?</span>
              </button>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Stat label="В ценах старта" term="realnw" hint={`инфляция ×${s.macro.cpi.toFixed(2)}`}>
              <M v={real} />
            </Stat>
            <Stat label="Долги">
              <M v={-b.debt} />
            </Stat>
          </div>
          <div className="mt-3">
            <div className="flex justify-between text-xs text-mute">
              <span>{LEVELS[lvl].label}</span>
              {next && <span>до «{next.label}» {money(Math.max(0, nextMin - real), s.profile, { compact: true })}</span>}
            </div>
            {next && <Bar v={real} max={nextMin} />}
          </div>
        </Card>
      </div>

      <MentorCard />

      <DreamCard compact />

      <div className="grid gap-4 sm:grid-cols-2">
        <Card title={<Term id="cashflow">Денежный поток в месяц</Term>} right={<M v={cf.net} sign color />}>
          {cf.parts.map((p, i) => (
            <Row key={i} l={<span className="text-sm">{p.label}</span>} r={<M v={p.amt} sign className={p.amt < 0 ? 'text-mute' : 'text-up'} />} />
          ))}
          <div className="mt-2 text-xs text-mute">Без бизнеса и сделок. Пассивный доход: <M v={passive} /> из <M v={need} /> расходов ({pct(passive / Math.max(1, need), 0)})</div>
        </Card>
        <Card title={<Term id="cushion">Подушка безопасности</Term>} right={<span className={cx('num font-semibold', cu < 1 ? 'text-down' : cu < 3 ? 'text-warn' : 'text-up')}>{cu.toFixed(1)} мес.</span>}>
          <Bar v={cu} max={6} tone={cu < 1 ? 'down' : cu < 3 ? 'warn' : 'acc'} />
          <div className="mt-2 text-sm text-mute">Ликвидные деньги ÷ (расходы + платежи). Цель — 3–6 месяцев. Без подушки любая поломка превращается в микрозайм.</div>
          <div className="mt-3 flex gap-2">
            <Btn small kind="soft" onClick={() => setTab('bank', 'accounts')}>Накопительный счёт</Btn>
            <Btn small kind="soft" onClick={() => setTab('more', 'life')}>Расходы</Btn>
          </div>
        </Card>
      </div>

      <div className="lg:hidden">
        <AttentionList />
      </div>

      <OpsFeed />

      <Card title="Капитал во времени" right={<span className="text-xs">— вы · — соперник {s.rival.name.split(' ')[0]} · - - в ценах старта</span>}>
        <LineChart
          height={210}
          fmt={(v) => money(Math.round(v * 100), s.profile, { compact: true })}
          lines={[
            { data: hist.map((h) => ({ w: h.w, v: h.nw / 100 })), area: true },
            { data: hist.map((h) => ({ w: h.w, v: h.rival / 100 })), color: 'rgb(141,148,160)' },
            { data: hist.map((h) => ({ w: h.w, v: h.real / 100 })), color: 'rgb(245,184,65)', dashed: true },
          ]}
        />
      </Card>

      {total > 0 && (
        <Card title="Из чего состоит капитал">
          <div className="flex h-3 w-full overflow-hidden rounded-full">
            {classes.map((k) => (
              <div key={k} style={{ width: (b.cls[k] / total) * 100 + '%', background: CLS_COLOR[k] }} title={CLS_LABEL[k]} />
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-sm">
            {classes.map((k) => (
              <div key={k} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 truncate"><i className="h-2 w-2 rounded-full shrink-0" style={{ background: CLS_COLOR[k] }} />{CLS_LABEL[k]}</span>
                <M v={b.cls[k]} compact className="text-mute" />
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="lg:hidden">
        <NewsFeed limit={8} />
      </div>

      {s.deals.some((d) => d.bought === null) && (
        <Card title="Сделка недели" right="перепродажа партии">
          {s.deals.filter((d) => d.bought === null).slice(0, 1).map((d) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-medium">{d.name}</div>
                <div className="text-sm text-mute">Вложить <M v={d.cost} />, обещают +{Math.round(d.expectedReturn * 100)}% за {d.weeks} нед. Бывает, что партия зависает.</div>
              </div>
              <Btn kind="soft" onClick={() => act({ t: 'dealBuy', id: d.id })}>Вложиться</Btn>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

function MentorCard() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  if (s.mentor.skipped || s.week > 12 || s.mentor.done.length >= MENTOR.length) return null;
  const P = PROFILES[s.profile];
  return (
    <Card title="Наставник: первые шаги" right={<button className="text-xs underline" onClick={() => act({ t: 'mentorSkip' })}>Скрыть</button>}>
      <div className="text-sm text-mute mb-2">За каждое задание {money(Math.round((3000 / P.ppp) * 100), s.profile)}. Задания открыты первые 12 недель.</div>
      {MENTOR.map((m) => {
        const done = s.mentor.done.includes(m.id);
        return (
          <div key={m.id} className={cx('flex items-center gap-2 py-1 text-sm', done && 'text-mute line-through')}>
            <span className={cx('h-4 w-4 rounded-full border grid place-items-center text-[10px]', done ? 'bg-acc border-acc text-black' : 'border-line')}>{done ? '✓' : ''}</span>
            {m.title}
          </div>
        );
      })}
    </Card>
  );
}

export function AttentionList() {
  const s = useGame((x) => x.game!);
  const open = useGame((x) => x.open);
  const setTab = useGame((x) => x.setTab);
  const items = attention(s);
  const go = (to?: string) => {
    if (!to) return;
    if (to.startsWith('event:')) open({ k: 'event', iid: to.slice(6) });
    else if (to.startsWith('biz:')) open({ k: 'biz', id: to.slice(4) });
    else if (to === 'economy') setTab('more', 'economy');
    else setTab(to as never);
  };
  return (
    <Card title="Требует внимания" right={items.length ? items.length : ''}>
      {items.length === 0 ? (
        <div className="text-sm text-mute">Всё спокойно. Хорошее время подумать о стратегии.</div>
      ) : (
        <div className="space-y-1.5">
          {items.map((a, i) => (
            <button key={i} onClick={() => go(a.to)} className={cx('w-full text-left rounded-xl px-3 py-2 text-sm border', a.level === 'danger' ? 'border-down/40 bg-down/10' : a.level === 'warn' ? 'border-warn/30 bg-warn/5' : 'border-line')}>
              {tr(a.text, s.profile)}
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

const NEWS_TONE: Record<string, string> = { crisis: 'text-down', rate: 'text-warn', macro: 'text-warn', player: 'text-acc', rival: 'text-mute', bank: 'text-warn', company: 'text-ink', sector: 'text-ink' };
const NEWS_LABEL: Record<string, string> = { crisis: 'Кризис', rate: 'ЦБ', macro: 'Экономика', player: 'Вы', rival: 'Соперник', bank: 'Банк', company: 'Биржа', sector: 'Отрасль' };

export function NewsFeed({ limit = 10 }: { limit?: number }) {
  const s = useGame((x) => x.game!);
  const open = useGame((x) => x.open);
  return (
    <Card title="Новости">
      {s.news.length === 0 && <div className="text-sm text-mute">Пока тихо.</div>}
      <div className="space-y-2">
        {s.news.slice(0, limit).map((n) => {
          const co = n.kind === 'company' && n.refId ? s.companies.find((c) => c.id === n.refId) : null;
          return (
            <button key={n.id} disabled={!co} onClick={() => co && open({ k: 'stock', id: co.id })} className="block w-full text-left text-sm disabled:cursor-default">
              <span className={cx('text-xs mr-2', NEWS_TONE[n.kind])}>{NEWS_LABEL[n.kind]} · {shortDate(n.week)}</span>
              <br />
              {tr(n.text, s.profile)}
            </button>
          );
        })}
      </div>
    </Card>
  );
}

// ───────── лента операций по карте: как в банковском приложении ─────────
const OP_ICON: Record<Tx['kind'], [string, string]> = {
  salary: ['₽', '#36d1a0'], living: ['🏠', '#8d94a0'], tax: ['%', '#ef6f6c'], interest: ['%', '#5aa9e6'], dividend: ['◆', '#36d1a0'],
  coupon: ['◇', '#7c8cf8'], trade: ['↕', '#2bb3a3'], fee: ['·', '#8d94a0'], business: ['▣', '#ef6f6c'], rent: ['⌂', '#b57edc'],
  loan: ['⇄', '#e07b39'], event: ['!', '#e5b94e'], transfer: ['→', '#8d94a0'], fx: ['$', '#c9a227'], property: ['⌂', '#b57edc'], deal: ['▤', '#9aa35f'],
};

export function OpsFeed() {
  const s = useGame((x) => x.game!);
  const ledger = useGame((x) => x.ledger);
  const open = useGame((x) => x.open);
  const [sel, setSel] = useState<string | null>(null);
  const cardId = s.accounts.find((a) => a.kind === 'card')!.id;
  const names = useMemo(() => Object.fromEntries(s.accounts.map((a) => [a.id, a.name])), [s.accounts]);
  const days = useMemo(() => {
    const out: { week: number; items: { tx: Tx; amt: number }[] }[] = [];
    for (let i = ledger.length - 1; i >= 0 && out.length <= 3; i--) {
      const tx = ledger[i];
      const p = tx.postings.find((x) => x.acc === cardId);
      if (!p || p.amt === 0) continue;
      if (!out.length || out[out.length - 1].week !== tx.week) {
        if (out.length === 3) break;
        out.push({ week: tx.week, items: [] });
      }
      out[out.length - 1].items.push({ tx, amt: p.amt });
    }
    return out;
  }, [ledger, cardId]);
  if (!days.length) return null;
  return (
    <Card title="Операции по карте" right={<button className="text-xs hover:underline" onClick={() => open({ k: 'ledger' })}>все операции</button>}>
      {days.map((d) => (
        <div key={d.week} className="mb-2 last:mb-0">
          <div className="text-[11px] uppercase tracking-wide text-mute">{shortDate(d.week)}</div>
          {d.items.slice(0, 8).map(({ tx, amt }) => {
            const [ic, col] = OP_ICON[tx.kind];
            const on = sel === tx.id;
            return (
              <button key={tx.id} className="block w-full text-left" onClick={() => setSel(on ? null : tx.id)} aria-expanded={on}>
                <div className="flex items-center gap-3 py-1.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm" style={{ background: col + '26', color: col }} aria-hidden>{ic}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{tr(tx.reason, s.profile)}</span>
                    {tx.cp && tx.cp !== tr(tx.reason, s.profile) && <span className="block truncate text-[11px] text-mute">{tx.cp}</span>}
                  </span>
                  <M v={amt} sign color className="text-sm" />
                </div>
                {on && (
                  <div className="mb-1 ml-11 rounded-lg bg-bg p-2 text-[11px] text-mute num">
                    {tx.postings.map((p, i) => (
                      <div key={i} className="flex justify-between gap-2"><span className="truncate">{p.acc.startsWith('ext:') ? (tx.cp ?? 'внешний мир') : names[p.acc] ?? p.acc}</span><span>{money(p.amt, s.profile, { sign: true })}</span></div>
                    ))}
                    <div className="mt-1">Проводка сходится: сумма по всем сторонам = 0</div>
                  </div>
                )}
              </button>
            );
          })}
          {d.items.length > 8 && <div className="text-[11px] text-mute">и ещё {d.items.length - 8}</div>}
        </div>
      ))}
    </Card>
  );
}
