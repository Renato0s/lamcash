import { useEffect, useState } from 'react';
import { MotionConfig, AnimatePresence, motion } from 'framer-motion';
import { useGame, type Auto, type Tab } from '../store/game';
import { cx } from './kit';
import { dateStr, weeks } from '../i18n/format';
import { Onboarding } from './Onboarding';
import { Home, AttentionList, NewsFeed } from './Home';
import { Invest } from './Invest';
import { Business } from './Business';
import { Bank } from './Bank';
import { More } from './More';
import { Shop } from './Shop';
import { Modals } from './Modals';
import { getPref } from '../persistence/save';
import { CRISIS } from '../config/crises';
import { age } from '../engine/player';

const TABS: [Tab, string, string][] = [
  ['home', 'Главная', 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'],
  ['invest', 'Инвестиции', 'M4 19V5m0 14h16M8 15l4-4 3 3 5-6'],
  ['biz', 'Бизнес', 'M4 8h16v11H4zM9 8V5h6v3M4 13h16'],
  ['shop', 'Покупки', 'M5 13l1.6-4.8A2 2 0 0 1 8.5 7h7a2 2 0 0 1 1.9 1.2L19 13m-14 0h14v4a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zm2.5 2h.01m9 0h.01'],
  ['bank', 'Банк', 'M3 10l9-6 9 6M5 10v8m4-8v8m6-8v8m4-8v8M3 20h18'],
  ['more', 'Ещё', 'M5 12h.01M12 12h.01M19 12h.01'],
];

const SPEED: Record<Exclude<Auto, 'off'>, { ms: number; n: number }> = {
  x1: { ms: 1100, n: 1 },
  x3: { ms: 340, n: 1 },
  event: { ms: 90, n: 1 },
  month: { ms: 260, n: 4 },
};

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cx('font-extrabold tracking-tight select-none', className)}>
      Lam<span className="text-acc">Cash</span>
    </div>
  );
}

export function App() {
  const game = useGame((s) => s.game);
  const prefs = useGame((s) => s.prefs);
  const setPrefs = useGame((s) => s.setPrefs);
  useEffect(() => {
    void getPref('prefs', prefs).then((p) => setPrefs(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('reduced', prefs.reduced);
  }, [prefs.reduced]);
  return (
    <MotionConfig reducedMotion={prefs.reduced ? 'always' : 'user'}>
      {game ? <Shell /> : <Onboarding />}
      <Modals />
      <Toasts />
    </MotionConfig>
  );
}

function Shell() {
  const s = useGame((x) => x.game!);
  const tab = useGame((x) => x.tab);
  const setTab = useGame((x) => x.setTab);
  const auto = useGame((x) => x.auto);
  const step = useGame((x) => x.step);
  const crisis = s.macro.hidden.phase === 'crisis' && s.crisis;

  useEffect(() => {
    document.body.classList.toggle('crisis', !!crisis);
  }, [crisis]);

  // автоход
  useEffect(() => {
    if (auto === 'off') return;
    const sp = SPEED[auto];
    const id = setInterval(() => step(sp.n), sp.ms);
    return () => clearInterval(id);
  }, [auto, step]);

  // горячие клавиши: пробел — неделя
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space' && !useGame.getState().modal) {
        e.preventDefault();
        step(1);
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [step]);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[220px_minmax(0,1fr)_340px] xl:grid-cols-[240px_minmax(0,1fr)_380px]">
      {/* левая колонка: навигация на десктопе */}
      <aside className="hidden lg:flex flex-col gap-1 border-r border-line p-4 sticky top-0 h-screen">
        <Logo className="text-2xl mb-6 px-2" />
        {TABS.map(([k, l, d]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('flex items-center gap-3 rounded-xl px-3 min-h-[44px] text-left', tab === k ? 'bg-panel text-ink' : 'text-mute hover:text-ink')}>
            <Icon d={d} />
            {l}
          </button>
        ))}
        <div className="mt-auto text-xs text-mute px-2">Пробел — следующая неделя</div>
      </aside>

      <div className="min-w-0 pb-[148px] lg:pb-28">
        <TopBar />
        {crisis && (
          <div className="mx-4 mt-3 rounded-xl border border-down/40 bg-down/10 px-4 py-2 text-sm">
            <b className="text-down">Кризис: {CRISIS[s.crisis!.templateId].name}.</b> <span className="text-mute">Цены падают, банки осторожничают. Паника — главный враг: продают на дне.</span>
          </div>
        )}
        <main className="mx-auto max-w-3xl p-4 space-y-4">
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="space-y-4">
              {tab === 'home' && <Home />}
              {tab === 'invest' && <Invest />}
              {tab === 'biz' && <Business />}
              {tab === 'shop' && <Shop />}
              {tab === 'bank' && <Bank />}
              {tab === 'more' && <More />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* правая колонка: внимание и новости */}
      <aside className="hidden lg:block border-l border-line p-4 space-y-4 sticky top-0 h-screen overflow-y-auto">
        <AttentionList />
        <NewsFeed limit={30} />
      </aside>

      <TimeBar />
      {/* нижняя навигация на мобильном */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-6 border-t border-line bg-bg/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
        {TABS.map(([k, l, d]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('flex flex-col items-center gap-0.5 py-2 min-h-[56px] text-[11px]', tab === k ? 'text-acc' : 'text-mute')}>
            <Icon d={d} />
            {l}
          </button>
        ))}
      </nav>
    </div>
  );
}

function TopBar() {
  const s = useGame((x) => x.game!);
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-bg/90 backdrop-blur px-4 py-2.5">
      <Logo className="text-xl lg:hidden" />
      <div className="text-sm text-mute num">
        <span className="text-ink font-medium">{dateStr(s.week)}</span> · неделя {s.week} · {Math.floor(age(s))} лет
      </div>
    </header>
  );
}

function TimeBar() {
  const s = useGame((x) => x.game!);
  const auto = useGame((x) => x.auto);
  const setAuto = useGame((x) => x.setAuto);
  const step = useGame((x) => x.step);
  const open = useGame((x) => x.open);
  const pending = s.events.active.length > 0;
  const modes: [Auto, string][] = [
    ['x1', '▶ ×1'],
    ['x3', '▶▶ ×3'],
    ['event', 'До события'],
    ['month', 'Месяц'],
  ];
  return (
    <div className="fixed z-30 inset-x-0 bottom-[56px] lg:bottom-0 lg:left-[220px] xl:left-[240px] lg:right-[340px] xl:right-[380px] border-t border-line bg-panel/95 backdrop-blur px-3 py-2">
      <div className="mx-auto max-w-3xl flex items-center gap-2">
        <button
          onClick={() => (pending ? open({ k: 'event', iid: s.events.active[0].iid }) : step(1))}
          disabled={!!s.gameOver}
          className={cx('flex-1 min-w-[96px] min-h-[48px] rounded-2xl font-bold transition active:scale-[.98] disabled:opacity-40', pending ? 'bg-warn text-black' : 'bg-acc text-[#06120d]')}
        >
          {s.gameOver ? 'Игра окончена' : pending ? 'Нужно решение' : <><span className="sm:hidden">Ход →</span><span className="hidden sm:inline">Следующая неделя →</span></>}
        </button>
        <div className="flex gap-1 scroll-x no-scrollbar">
          {auto !== 'off' ? (
            <button onClick={() => setAuto('off')} className="min-h-[48px] rounded-2xl border border-acc px-4 text-sm font-semibold">❚❚ Пауза</button>
          ) : (
            modes.map(([k, l]) => (
              <button key={k} disabled={pending || !!s.gameOver} onClick={() => setAuto(k)} title={k === 'month' && s.week < 260 ? `Откроется через ${weeks(260 - s.week)}` : ''} className={cx('min-h-[48px] shrink-0 rounded-2xl border border-line px-2.5 sm:px-3 text-sm text-mute hover:text-ink disabled:opacity-40', k === 'month' && s.week < 260 && 'opacity-50 hidden sm:block')}>
                {l}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function Toasts() {
  const toasts = useGame((s) => s.toasts);
  const drop = useGame((s) => s.dropToast);
  return (
    <div className="fixed z-[60] top-3 inset-x-3 sm:left-auto sm:right-4 sm:w-[360px] space-y-2 pointer-events-none" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t, i) => (
          <motion.button
            key={t.id}
            layout
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ opacity: 0, x: 40 }}
            onClick={() => drop(t.id)}
            className={cx('pointer-events-auto w-full text-left rounded-2xl border border-line bg-panel2 px-4 py-3 shadow-2xl', i < toasts.length - 1 && 'hidden sm:block')}
          >
            <div className="flex items-center gap-2 text-xs text-mute">
              <span className={cx('h-2 w-2 rounded-full', t.tone === 'up' && 'bg-up', t.tone === 'down' && 'bg-down', t.tone === 'warn' && 'bg-warn', t.tone === 'info' && 'bg-acc')} />
              {t.title}
            </div>
            <div className="text-sm mt-0.5">{t.text}</div>
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Icon({ d, className }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cx('h-5 w-5', className)} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export function useNow() {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), 60000);
    return () => clearInterval(id);
  }, []);
}
