import { useEffect, useState } from 'react';
import { useGame } from '../store/game';
import { Btn, Card, Field, Seg, cx, inputCls } from './kit';
import { Logo } from './App';
import { PROFILES, BACKGROUNDS, DIFFICULTY } from '../config/profiles';
import { SCENARIOS } from '../config/scenarios';
import type { BackgroundId, CityType, Difficulty, GoalId, ProfileId } from '../engine/types';
import { listSlots, type SlotInfo } from '../persistence/save';
import { money } from '../i18n/format';
import { ImportBox } from './More';

const GOALS: [GoalId, string, string][] = [
  ['independence', 'Финансовая независимость', 'Пассивный доход покрывает расходы'],
  ['firstMillion', 'Первый миллион', 'Капитал 1 млн как можно быстрее'],
  ['tenPoints', 'Десятка', 'Реальный капитал ×10 за 20 лет'],
  ['sandbox', 'Песочница', 'Без цели, просто жить'],
];

/** Онбординг: быстрый старт за 30 секунд и подробная настройка по желанию. */
export function Onboarding() {
  const newGame = useGame((s) => s.newGame);
  const loadSlot = useGame((s) => s.loadSlot);
  const [name, setName] = useState('');
  const [profile, setProfile] = useState<ProfileId>('RUB');
  const [bg, setBg] = useState<BackgroundId>('office');
  const [more, setMore] = useState(false);
  const [city, setCity] = useState<CityType>('million');
  const [diff, setDiff] = useState<Difficulty>('realistic');
  const [goal, setGoal] = useState<GoalId>('independence');
  const [seed, setSeed] = useState('');
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [imp, setImp] = useState(false);
  useEffect(() => {
    void listSlots().then(setSlots);
  }, []);
  const P = PROFILES[profile];

  const start = () => newGame({ name: name.trim() || 'Игрок', profile, background: bg, city, difficulty: diff, goal, seed: seed ? Number(seed) || hash(seed) : undefined });

  return (
    <div className="min-h-screen px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <Logo className="text-4xl sm:text-5xl" />
          <h1 className="mt-4 text-[28px] sm:text-[38px] font-bold leading-[1.1] [text-wrap:balance]">
            {money(P.startCapital * 100, profile)} и 40 лет впереди. Сколько из них станет капиталом?
          </h1>
          <p className="mt-3 text-mute max-w-xl">Неделя за неделей: работа, вклады, биржа, бизнес, кредиты и кризисы. Каждая цифра объясняется, каждая ошибка разбирается.</p>
        </div>

        {slots.length > 0 && (
          <Card title="Продолжить">
            <div className="flex flex-wrap gap-2">
              {slots
                .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
                .map((x) => (
                  <Btn key={x.slot} kind={x.slot === 'auto' ? 'primary' : 'ghost'} onClick={() => void loadSlot(x.slot)}>
                    {x.label} · нед. {x.week}
                  </Btn>
                ))}
            </div>
          </Card>
        )}

        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Как вас зовут">
              <input className={inputCls} value={name} maxLength={24} placeholder="Например, Алекс" onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Экономика" hint={profile === 'RUB' ? 'Высокая инфляция и ставки, резкие кризисы, вклады работают' : 'Низкая инфляция, дешёвые кредиты, выигрывает фондовый рынок'}>
              <Seg items={[['RUB', 'Рубли'], ['USD', 'Доллары']]} value={profile} onChange={setProfile} />
            </Field>
          </div>

          <div className="mt-5 mb-2 text-xs text-mute">Кем вы начинаете</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(BACKGROUNDS) as BackgroundId[]).map((k) => {
              const b = BACKGROUNDS[k];
              const inc = P.salaries[k] * 100;
              const exp = P.expenses[k] * 100;
              const net = Math.round(inc * (1 - P.incomeTax.rate)) - exp;
              return (
                <button key={k} onClick={() => setBg(k)} className={cx('rounded-2xl border p-4 text-left transition', bg === k ? 'border-acc bg-acc/5' : 'border-line hover:border-mute')}>
                  <div className="flex items-baseline justify-between gap-2">
                    <b>{b.label}</b>
                    <span className="text-xs text-mute">{b.age} лет</span>
                  </div>
                  <div className="mt-1 text-sm num">
                    {money(inc, profile)} − {money(exp, profile)} → <span className="text-up">{money(net, profile, { sign: true })}</span>
                    <span className="text-mute"> в мес.</span>
                  </div>
                  <div className="mt-2 text-xs text-up/90">+ {b.strength}</div>
                  <div className="text-xs text-down/90">− {b.limit}</div>
                </button>
              );
            })}
          </div>

          <button className="mt-4 text-sm text-mute hover:text-ink underline underline-offset-4" onClick={() => setMore(!more)}>
            {more ? 'Скрыть настройки' : 'Город, сложность, цель, seed'}
          </button>
          {more && (
            <div className="mt-4 grid gap-4">
              <Field label="Город">
                <Seg items={(Object.keys(P.city) as CityType[]).map((c) => [c, P.city[c].label])} value={city} onChange={setCity} />
              </Field>
              <Field label="Сложность" hint={diff === 'hardcore' ? 'Банкротство = конец игры, кризисы чаще, подсказок почти нет' : diff === 'easy' ? 'Кризисы мягче, событий меньше, подсказки чаще' : 'Как в жизни'}>
                <Seg items={[['easy', 'Лёгкая'], ['realistic', 'Реалистичная'], ['hardcore', 'Хардкор']]} value={diff} onChange={setDiff} />
              </Field>
              <Field label="Цель">
                <div className="grid gap-2 sm:grid-cols-2">
                  {GOALS.map(([k, l, d]) => (
                    <button key={k} onClick={() => setGoal(k)} className={cx('rounded-xl border p-3 text-left', goal === k ? 'border-acc bg-acc/5' : 'border-line')}>
                      <div className="font-medium text-sm">{l}</div>
                      <div className="text-xs text-mute">{d}</div>
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Seed (одинаковый seed — одинаковая экономика)" hint="Пусто — случайный мир">
                <input className={inputCls} value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="например 42" />
              </Field>
            </div>
          )}
          <Btn kind="primary" className="mt-5 w-full text-lg min-h-[52px]" onClick={start}>
            Начать
          </Btn>
          <div className="mt-2 text-center text-xs text-mute">{DIFFICULTY[diff].allowRestart ? 'Ошибаться можно: каждое банкротство разбирается' : 'Хардкор: одна жизнь'}</div>
        </Card>

        <Card title="Сценарии" right="фиксированный мир, рекорды">
          <div className="grid gap-2 sm:grid-cols-2">
            {SCENARIOS.map((sc) => (
              <button key={sc.id} onClick={() => newGame({ name: name.trim() || 'Игрок', profile: sc.profile, background: sc.background, city: sc.city, difficulty: 'realistic', goal: sc.goal, seed: sc.seed, scenarioId: sc.id, rules: sc.rules, startCapital: sc.startCapital })} className="rounded-xl border border-line p-3 text-left hover:border-acc/60">
                <div className="font-medium">{sc.title}</div>
                <div className="text-xs text-mute mt-1">{sc.desc}</div>
              </button>
            ))}
          </div>
        </Card>

        <div className="text-center">
          <button className="text-sm text-mute underline underline-offset-4" onClick={() => setImp(!imp)}>Загрузить сохранение из файла или текста</button>
          {imp && <div className="mt-3 text-left"><ImportBox /></div>}
        </div>
      </div>
    </div>
  );
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
