import { useMemo, useState } from 'react';
import { useGame } from '../store/game';
import { Btn, Card, Empty, M, MoneyInput, Pill, Row, Stat, Tabs, Term, cx, Seg, Field, PreviewBox, Bar } from './kit';
import { savingsRate, depositRate, loanRate, dti, monthlyIncome, monthlyPayments, MFO } from '../engine/banking';
import { previewAction } from '../engine/actions';
import { PROFILES } from '../config/profiles';
import { money, pct, weeks } from '../i18n/format';
import type { Action, LoanKind } from '../engine/types';
import { personalDebt } from '../engine/bankruptcy';

type Sub = 'accounts' | 'loans' | 'credit' | 'rules';

export function Bank() {
  const sub = (useGame((x) => x.sub.bank) ?? 'accounts') as Sub;
  const setSub = useGame((x) => x.setSub);
  const s = useGame((x) => x.game!);
  return (
    <>
      <Tabs<Sub> value={sub} onChange={(v) => setSub('bank', v)} items={[['accounts', 'Счета и вклады'], ['loans', 'Кредиты'], ['credit', 'Кредитный рейтинг'], ['rules', 'Автоправила']]} />
      {(s.stats.bankruptcyOffer || s.bankruptcy) && <BankruptcyPanel />}
      {sub === 'accounts' && <Accounts />}
      {sub === 'loans' && <Loans />}
      {sub === 'credit' && <Credit />}
      {sub === 'rules' && <Rules />}
    </>
  );
}

const KIND_NAME: Record<string, string> = { card: 'Карта', savings: 'Накопительный', deposit: 'Вклад', broker: 'Брокерский', iis: 'Льготный', fx: 'Валютный', business: 'Бизнес', crypto: 'Крипто', alt: 'Прочее' };

function Accounts() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const card = s.accounts.find((a) => a.kind === 'card')!;
  const [amt, setAmt] = useState(0);
  const savings = s.accounts.filter((a) => a.kind === 'savings' && !a.closed);
  const [sv, setSv] = useState<string | null>(null);
  const target = savings.find((a) => a.id === sv) ?? savings[0];
  const P = PROFILES[s.profile];
  const perBank = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of s.accounts) if (!a.closed && a.bankId && (a.kind === 'savings' || a.kind === 'deposit' || a.kind === 'card')) m[a.bankId] = (m[a.bankId] ?? 0) + Math.max(0, a.bal);
    return m;
  }, [s]);
  return (
    <>
      <Card title="Счета">
        {s.accounts
          .filter((a) => !a.closed && a.kind !== 'business')
          .map((a) => (
            <Row
              key={a.id}
              l={<>{a.name} <span className="text-mute text-xs">{KIND_NAME[a.kind]}</span></>}
              sub={
                <>
                  {a.rate ? `${pct(a.rate, 1)} годовых` : ''}
                  {a.termEnd ? ` · до конца ${weeks(Math.max(0, a.termEnd - s.week))}` : ''}
                  {a.accrued >= 100 ? <> · начислено <M v={Math.floor(a.accrued)} /></> : ''}
                </>
              }
              r={
                <div className="flex items-center gap-2">
                  {a.kind === 'fx' ? <span className="num">{(a.bal / 100).toLocaleString('ru-RU')} {a.cur}</span> : <M v={a.bal} color={a.bal < 0} />}
                  {['savings', 'deposit', 'broker', 'iis'].includes(a.kind) && (
                    <Btn small kind="soft" onClick={() => act({ t: 'closeAccount', acc: a.id })} title={a.kind === 'deposit' ? 'Досрочно: проценты сгорят' : 'Закрыть'}>✕</Btn>
                  )}
                </div>
              }
            />
          ))}
      </Card>

      {savings.length > 0 && (
        <Card title="Перевод карта ↔ накопительный">
          <MoneyInput value={amt} onChange={setAmt} max={card.bal} />
          {savings.length > 1 && <div className="mt-2"><Seg items={savings.map((a) => [a.id, a.name] as [string, string])} value={target.id} onChange={setSv} /></div>}
          <div className="mt-2 flex gap-2">
            <Btn kind="soft" disabled={!amt} onClick={() => act({ t: 'transfer', from: card.id, to: target.id, amt }).ok && setAmt(0)}>На накопительный</Btn>
            <Btn disabled={!amt} onClick={() => act({ t: 'transfer', from: target.id, to: card.id, amt }).ok && setAmt(0)}>На карту</Btn>
          </div>
        </Card>
      )}

      <OpenDeposit perBank={perBank} />
      <div className="text-xs text-mute px-1">
        <Term id="insurance">Страховка вкладов</Term>: до {money(P.insurance * 100, s.profile)} на один банк. Сумма выше лимита при отзыве лицензии возвращается частично и через полгода.
      </div>
    </>
  );
}

function OpenDeposit({ perBank }: { perBank: Record<string, number> }) {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const [kind, setKind] = useState<'savings' | 'deposit'>('savings');
  const [bank, setBank] = useState(s.banks[0].id);
  const [months, setMonths] = useState<3 | 6 | 12 | 36>(12);
  const [amt, setAmt] = useState(0);
  const card = s.accounts.find((a) => a.kind === 'card')!;
  const b = s.banks.find((x) => x.id === bank)!;
  const rate = kind === 'savings' ? savingsRate(s, b) : depositRate(s, b, months);
  const P = PROFILES[s.profile];
  const overInsured = (perBank[bank] ?? 0) + amt > P.insurance * 100;
  const income = Math.round(amt * rate * (kind === 'deposit' ? months / 12 : 1));
  return (
    <Card title="Открыть">
      <Seg items={[['savings', 'Накопительный счёт'], ['deposit', 'Вклад']]} value={kind} onChange={setKind} />
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {s.banks
          .filter((x) => x.status === 'active')
          .map((x) => {
            const r = kind === 'savings' ? savingsRate(s, x) : depositRate(s, x, months);
            return (
              <button key={x.id} onClick={() => setBank(x.id)} className={cx('rounded-xl border p-3 text-left', bank === x.id ? 'border-acc bg-acc/5' : 'border-line')}>
                <div className="flex justify-between"><b>{x.name}</b><span className="num font-semibold">{pct(r, 1)}</span></div>
                <div className="text-xs text-mute">{x.id === 'bank0' ? 'Ваш основной банк' : r > savingsRate(s, s.banks[0]) + 0.02 ? 'Ставка заметно выше рынка: почему?' : 'Средний банк'}</div>
              </button>
            );
          })}
      </div>
      {kind === 'deposit' && (
        <div className="mt-3">
          <Field label="Срок" hint="Длинный вклад фиксирует ставку: выгодно, если ставки будут снижаться. Закрыли раньше — проценты сгорают.">
            <Seg items={[[3, '3 мес'], [6, '6 мес'], [12, '1 год'], [36, '3 года']]} value={months} onChange={setMonths} />
          </Field>
        </div>
      )}
      <div className="mt-3"><MoneyInput value={amt} onChange={setAmt} max={card.bal} /></div>
      <div className="mt-2 text-sm text-mute">
        {amt > 0 && <>Доход {kind === 'deposit' ? `за ${months} мес.` : 'за год при текущей ставке'}: <M v={income} className="text-up" /> до налога. </>}
        {kind === 'savings' && 'Ставка плавает вслед за ключевой.'}
      </div>
      {overInsured && amt > 0 && <div className="mt-2 text-sm text-warn">⚠ В этом банке будет больше страхового лимита {money(P.insurance * 100, s.profile)}.</div>}
      <Btn kind="primary" className="mt-3 w-full" disabled={!amt} onClick={() => act(kind === 'savings' ? { t: 'openSavings', bankId: bank, amt } : { t: 'openDeposit', bankId: bank, amt, months }).ok && setAmt(0)}>
        Открыть под {pct(rate, 1)}
      </Btn>
    </Card>
  );
}

const LOAN_NAME: Record<LoanKind, string> = { consumer: 'Потребкредит', card: 'Кредитная карта', mortgage: 'Ипотека', business: 'Кредит бизнесу', micro: 'Микрозайм' };

function Loans() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const [pay, setPay] = useState<Record<string, number>>({});
  const loans = s.loans.filter((l) => !l.closed);
  return (
    <>
      <Card title="Ваши долги" right={<>платежи <M v={monthlyPayments(s)} /> / мес</>}>
        {loans.length === 0 && <div className="text-sm text-mute">Долгов нет.</div>}
        {loans.map((l) => {
          const bank = l.bankId === MFO ? PROFILES[s.profile].mfoName : s.banks.find((b) => b.id === l.bankId)?.name;
          const revolving = l.kind === 'card' || l.kind === 'micro';
          return (
            <div key={l.id} className="py-2.5 border-b border-line/50 last:border-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <b>{LOAN_NAME[l.kind]}</b> <span className="text-mute text-sm">{bank}</span> {l.overdueWeeks > 0 && <Pill tone="down">просрочка {l.overdueWeeks} нед.</Pill>}
                  {l.kind === 'card' && l.graceUntil && l.graceUntil >= s.week && l.balance > 0 && <Pill tone="warn">льготный ещё {weeks(l.graceUntil - s.week)}</Pill>}
                </div>
                <M v={-(l.balance + Math.round(l.accrued))} />
              </div>
              <div className="text-xs text-mute num">
                {pct(l.rate, 1)} годовых{l.kind === 'card' ? ` · лимит ${money(l.limit ?? 0, s.profile)}` : revolving ? '' : ` · платёж ${money(l.payment, s.profile)} · срок ${l.termMonths} мес`}
              </div>
              <div className="mt-2 flex flex-wrap gap-2 items-center">
                <div className="w-40"><MoneyInput value={pay[l.id] ?? 0} onChange={(v) => setPay({ ...pay, [l.id]: v })} /></div>
                {revolving ? (
                  <Btn small kind="soft" onClick={() => act({ t: 'cardRepay', loanId: l.id, amt: pay[l.id] || l.balance })}>{pay[l.id] ? 'Погасить' : 'Погасить всё'}</Btn>
                ) : (
                  <>
                    <Btn small kind="soft" disabled={!pay[l.id]} onClick={() => act({ t: 'loanPrepay', loanId: l.id, amt: pay[l.id], mode: 'term' })}>Досрочно: срок</Btn>
                    <Btn small kind="soft" disabled={!pay[l.id]} onClick={() => act({ t: 'loanPrepay', loanId: l.id, amt: pay[l.id], mode: 'payment' })}>Досрочно: платёж</Btn>
                  </>
                )}
              </div>
            </div>
          );
        })}
        <div className="text-xs text-mute mt-2"><Term id="prepay">Сократить срок</Term> выгоднее: меньше процентов в сумме.</div>
      </Card>
      <ApplyLoan />
    </>
  );
}

function ApplyLoan() {
  const s = useGame((x) => x.game!);
  const open = useGame((x) => x.open);
  const P = PROFILES[s.profile];
  const [kind, setKind] = useState<LoanKind>('consumer');
  const [bank, setBank] = useState(s.banks[0].id);
  const [amt, setAmt] = useState(Math.round((100_000 / P.ppp) * 100));
  const [months, setMonths] = useState(24);
  const bizs = s.businesses.filter((b) => b.stage !== 'closed');
  const [biz, setBiz] = useState(bizs[0]?.id);
  const action: Action = { t: 'loanApply', bankId: kind === 'micro' ? MFO : bank, kind, amt, months: kind === 'micro' ? 1 : months, businessId: kind === 'business' ? biz : undefined };
  const pv = useMemo(() => (amt > 0 ? previewAction(s, action) : null), [s, kind, bank, amt, months, biz]); // eslint-disable-line react-hooks/exhaustive-deps
  const rate = loanRate(s, kind, kind === 'micro' ? MFO : bank);
  const lines: [string, string][] = [
    ['Продукт', LOAN_NAME[kind]],
    ['Банк', kind === 'micro' ? P.mfoName : s.banks.find((b) => b.id === bank)!.name],
    ['Сумма', money(amt, s.profile)],
    ['Ставка', pct(rate, 1) + ' годовых'],
    ...(kind === 'card' || kind === 'micro' ? [] : [['Срок', months + ' мес.'] as [string, string]]),
    ['Платёж в месяц', pv && !pv.error ? money(pv.paymentDelta, s.profile) : '—'],
    ['Долговая нагрузка после', pv ? Math.round(pv.dti * 100) + '%' : '—'],
  ];
  return (
    <Card title="Взять кредит">
      <Seg items={[['consumer', 'Потребкредит'], ['card', 'Кредитка'], ...(bizs.length ? [['business', 'Бизнесу'] as [LoanKind, string]] : []), ['micro', 'Микрозайм']]} value={kind} onChange={setKind} />
      {kind === 'micro' && <div className="mt-3 rounded-xl bg-down/10 border border-down/30 p-3 text-sm"><b className="text-down"><Term id="mfo">МФО</Term>: 0,8% в день.</b> 100 000 через месяц превращаются в 127 000, через 3 месяца — в 200 000. Выдают всем, потому что зарабатывают на тех, кто не вернёт.</div>}
      {kind === 'card' && <div className="mt-3 text-sm text-mute">Если на карте не хватает денег, платежи автоматически пойдут с кредитки. 8 недель без процентов, потом {pct(rate, 0)} годовых на весь долг.</div>}
      {kind !== 'micro' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {s.banks.filter((b) => b.status === 'active').map((b) => (
            <button key={b.id} onClick={() => setBank(b.id)} className={cx('rounded-xl border px-3 py-2 text-sm', bank === b.id ? 'border-acc' : 'border-line text-mute')}>
              {b.name} <span className="num">{pct(loanRate(s, kind, b.id), 1)}</span>
            </button>
          ))}
        </div>
      )}
      {kind === 'business' && bizs.length > 1 && <div className="mt-3"><Seg items={bizs.map((b) => [b.id, b.name] as [string, string])} value={biz!} onChange={setBiz} /></div>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label={kind === 'card' ? 'Лимит' : 'Сумма'}><MoneyInput value={amt} onChange={setAmt} /></Field>
        {kind !== 'card' && kind !== 'micro' && (
          <Field label={`Срок: ${months} мес.`}>
            <input type="range" min={6} max={kind === 'business' ? 84 : 60} step={6} value={months} onChange={(e) => setMonths(Number(e.target.value))} className="w-full h-11" />
          </Field>
        )}
      </div>
      <div className="mt-3"><PreviewBox pv={pv} /></div>
      <Btn kind={kind === 'micro' ? 'danger' : 'primary'} className="mt-3 w-full" disabled={!amt || !!pv?.error} onClick={() => open({ k: 'contract', title: 'Кредитный договор', lines, action, okText: 'Подписать' })}>
        Перейти к договору
      </Btn>
    </Card>
  );
}

function Credit() {
  const s = useGame((x) => x.game!);
  const c = s.player.credit;
  const d = dti(s);
  const recentApps = c.apps.filter((w) => s.week - w < 26).length;
  return (
    <Card title={<Term id="score">Кредитный рейтинг</Term>} right={<span className={cx('text-2xl font-bold num', c.score >= 700 ? 'text-up' : c.score >= 600 ? 'text-warn' : 'text-down')}>{c.score}</span>}>
      <Bar v={c.score - 300} max={550} tone={c.score >= 700 ? 'acc' : c.score >= 600 ? 'warn' : 'down'} />
      <div className="mt-1 flex justify-between text-xs text-mute num"><span>300</span><span>600 потреб</span><span>650 ипотека</span><span>850</span></div>
      <div className="mt-4 space-y-1 text-sm">
        <Row l="Платежей вовремя" r={<span className="num">{c.onTime}</span>} />
        <Row l="Просрочек" r={<span className={cx('num', c.late > 0 && 'text-down')}>{c.late}</span>} />
        <Row l="Дефолтов" r={<span className={cx('num', c.defaults > 0 && 'text-down')}>{c.defaults}</span>} />
        <Row l="Заявок за полгода" sub="Каждая заявка немного снижает рейтинг" r={<span className="num">{recentApps}</span>} />
        <Row l={<Term id="dti">Долговая нагрузка</Term>} r={<span className={cx('num', d > 0.5 ? 'text-down' : d > 0.3 ? 'text-warn' : '')}>{Math.round(d * 100)}%</span>} />
        <Row l="Доход для банка" sub="Зарплата после налога, аренда, половина прибыли бизнеса" r={<M v={monthlyIncome(s)} />} />
        {c.badUntil && c.badUntil > s.week && <Row l="Плохая история после банкротства" r={<span className="text-down">ещё {weeks(c.badUntil - s.week)}</span>} />}
      </div>
    </Card>
  );
}

function Rules() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  const r = s.autoRules;
  const set = (p: Partial<typeof r>) => act({ t: 'autoRules', rules: { ...r, ...p } }, true);
  return (
    <Card title="Автоправила" right="работают каждую неделю">
      <div className="space-y-4">
        <label className="flex items-center justify-between gap-3">
          <span><b>Реинвестировать дивиденды</b><div className="text-sm text-mute">Дивиденды сразу докупают ту же акцию</div></span>
          <input type="checkbox" className="h-6 w-6 accent-[rgb(var(--acc))]" checked={r.reinvestDividends} onChange={(e) => set({ reinvestDividends: e.target.checked })} />
        </label>
        <Field label={`Часть зарплаты на накопительный: ${Math.round(r.salaryToSavingsPct * 100)}%`} hint={s.accounts.some((a) => a.kind === 'savings' && !a.closed) ? 'Платите сначала себе' : 'Сначала откройте накопительный счёт'}>
          <input type="range" min={0} max={0.5} step={0.05} value={r.salaryToSavingsPct} onChange={(e) => set({ salaryToSavingsPct: Number(e.target.value) })} className="w-full h-11" />
        </Field>
        <Field label="Мелкие события" hint="Автоматически выбирается осторожный вариант. Крупные события всегда останавливают время">
          <Seg items={[['auto', 'Решать автоматически'], ['ask', 'Спрашивать меня']]} value={r.minorPolicy} onChange={(v) => set({ minorPolicy: v })} />
        </Field>
      </div>
    </Card>
  );
}

function BankruptcyPanel() {
  const s = useGame((x) => x.game!);
  const act = useGame((x) => x.act);
  if (s.bankruptcy)
    return (
      <Card title="Реструктуризация долгов">
        <div className="text-sm">Платёж <M v={s.bankruptcy.monthly} /> в месяц до {weeks(Math.max(0, s.bankruptcy.until - s.week))}. Три пропуска — и суд переведёт в реализацию имущества.</div>
      </Card>
    );
  return (
    <Card title={<Term id="bankruptcy">Личное банкротство</Term>} className="border-down/50">
      <div className="text-sm text-mute mb-3">Личный долг <M v={personalDebt(s)} />. Есть два пути. Оба портят кредитную историю на 5 лет.</div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Btn onClick={() => act({ t: 'bankruptcyFile', mode: 'restructuring' })}>Реструктуризация: платить 3 года</Btn>
        <Btn kind="danger" onClick={() => act({ t: 'bankruptcyFile', mode: 'liquidation' })}>Реализация имущества</Btn>
      </div>
      {s.difficulty === 'hardcore' && <div className="mt-2 text-xs text-down">Хардкор: реализация имущества завершает игру.</div>}
    </Card>
  );
}

export { Stat, Empty };
