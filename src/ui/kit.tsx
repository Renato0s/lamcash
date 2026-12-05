import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Money, Preview } from '../engine/types';
import { useGame } from '../store/game';
import { money, pct, tr } from '../i18n/format';
import { TERM } from '../config/glossary';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

export function useP() {
  return useGame((s) => s.game!.profile);
}

export function M({ v, sign, compact, className, color }: { v: Money; sign?: boolean; compact?: boolean; className?: string; color?: boolean }) {
  const p = useP();
  return <span className={cx('num', color && (v > 0 ? 'text-up' : v < 0 ? 'text-down' : ''), className)}>{money(v, p, { sign, compact })}</span>;
}

export function Delta({ v, base, className }: { v: Money; base?: Money; className?: string }) {
  const p = useP();
  const r = base && base !== 0 ? v / Math.abs(base) : null;
  return (
    <span className={cx('num', v > 0 ? 'text-up' : v < 0 ? 'text-down' : 'text-mute', className)}>
      {v > 0 ? '▲' : v < 0 ? '▼' : '•'} {money(v, p, { sign: true, compact: Math.abs(v) >= 1e8 })}
      {r !== null && Math.abs(r) >= 0.0005 && <span className="opacity-80"> ({pct(r, 1, true)})</span>}
    </span>
  );
}

export function Card({ children, className, title, right, onClick }: { children?: React.ReactNode; className?: string; title?: React.ReactNode; right?: React.ReactNode; onClick?: () => void }) {
  return (
    <section onClick={onClick} className={cx('rounded-2xl border border-line bg-panel p-4', onClick && 'cursor-pointer hover:border-acc/50 transition-colors', className)}>
      {(title || right) && (
        <header className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-[15px] font-semibold">{title}</h3>
          {right && <div className="text-sm text-mute">{right}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Btn({ children, onClick, kind = 'ghost', className, disabled, small, title }: { children: React.ReactNode; onClick?: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'soft'; className?: string; disabled?: boolean; small?: boolean; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[.98] disabled:opacity-40 disabled:pointer-events-none',
        small ? 'min-h-[36px] px-3 text-sm' : 'min-h-[44px] px-4',
        kind === 'primary' && 'bg-acc text-[#06120d] hover:brightness-110',
        kind === 'ghost' && 'border border-line hover:border-acc/60 bg-transparent',
        kind === 'soft' && 'bg-panel2 hover:bg-line',
        kind === 'danger' && 'bg-down/15 text-down border border-down/40 hover:bg-down/25',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Stat({ label, children, hint, term }: { label: React.ReactNode; children: React.ReactNode; hint?: React.ReactNode; term?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-mute">{term ? <Term id={term}>{label}</Term> : label}</div>
      <div className="mt-0.5 text-[17px] font-semibold">{children}</div>
      {hint && <div className="text-xs text-mute mt-0.5">{hint}</div>}
    </div>
  );
}

/** Термин с подсказкой: нажатие открывает объяснение */
export function Term({ id, children }: { id: string; children?: React.ReactNode }) {
  const open = useGame((s) => s.open);
  const t = TERM[id];
  if (!t) return <>{children}</>;
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); open({ k: 'term', id }); }} className="underline decoration-dotted decoration-mute/60 underline-offset-2 hover:text-acc text-left" title={t.short}>
      {children ?? t.term}
    </button>
  );
}

export function Tabs<T extends string>({ items, value, onChange, className }: { items: [T, string][]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx('scroll-x no-scrollbar flex gap-1 rounded-xl bg-panel p-1 border border-line', className)} role="tablist">
      {items.map(([k, l]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)} className={cx('min-h-[36px] shrink-0 rounded-lg px-3 text-sm font-medium transition', value === k ? 'bg-panel2 text-ink' : 'text-mute hover:text-ink')}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1 text-xs text-mute">{label}</div>
      {children}
      {hint && <div className="mt-1 text-xs text-mute">{hint}</div>}
    </label>
  );
}

export const inputCls = 'w-full min-h-[44px] rounded-xl border border-line bg-bg px-3 outline-none focus:border-acc';

/** Ввод суммы в целых единицах, хранится в минорных */
export function MoneyInput({ value, onChange, max }: { value: Money; onChange: (v: Money) => void; max?: Money }) {
  const p = useP();
  const [txt, setTxt] = useState(value ? String(Math.round(value / 100)) : '');
  useEffect(() => {
    if (Math.round(value / 100) !== Number(txt.replace(/\s/g, ''))) setTxt(value ? String(Math.round(value / 100)) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <input inputMode="numeric" className={inputCls + ' pr-8 num'} value={txt} onChange={(e) => { const t = e.target.value.replace(/[^\d]/g, ''); setTxt(t); onChange(Number(t || 0) * 100); }} />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-mute">{p === 'RUB' ? '₽' : '$'}</span>
      </div>
      {max !== undefined && max > 0 && <Btn small kind="soft" onClick={() => onChange(Math.floor(max / 100) * 100)}>Всё</Btn>}
    </div>
  );
}

export function Bar({ v, max, tone = 'acc' }: { v: number; max: number; tone?: 'acc' | 'down' | 'warn' | 'mute' }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0;
  return (
    <div className="h-2 w-full rounded-full bg-line/60 overflow-hidden">
      <div className={cx('h-full rounded-full', tone === 'acc' && 'bg-acc', tone === 'down' && 'bg-down', tone === 'warn' && 'bg-warn', tone === 'mute' && 'bg-mute')} style={{ width: w + '%' }} />
    </div>
  );
}

export function Pill({ children, tone = 'mute' }: { children: React.ReactNode; tone?: 'acc' | 'down' | 'warn' | 'mute' | 'up' }) {
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium border', tone === 'mute' && 'border-line text-mute', tone === 'acc' && 'border-acc/40 text-acc', tone === 'up' && 'border-up/40 text-up', tone === 'down' && 'border-down/40 text-down', tone === 'warn' && 'border-warn/40 text-warn')}>{children}</span>;
}

export function Row({ l, r, sub }: { l: React.ReactNode; r: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 border-b border-line/50 last:border-0">
      <div className="min-w-0"><div className="truncate">{l}</div>{sub && <div className="text-xs text-mute">{sub}</div>}</div>
      <div className="shrink-0 text-right">{r}</div>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-mute">{children}</div>;
}

export function Sheet({ open, onClose, children, title, wide }: { open: boolean; onClose: () => void; children: React.ReactNode; title?: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            ref={ref}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            className={cx('w-full max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-line bg-panel p-5 outline-none', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <h2 className="text-lg font-bold leading-tight">{title}</h2>
              <button onClick={onClose} className="-mr-2 -mt-1 h-10 w-10 shrink-0 rounded-full text-mute hover:text-ink hover:bg-panel2" aria-label="Закрыть">✕</button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Предпросмотр последствий действия */
export function PreviewBox({ pv }: { pv: (Preview & { error?: string }) | null }) {
  const p = useP();
  if (!pv) return null;
  if (pv.error) return <div className="rounded-xl bg-down/10 border border-down/30 p-3 text-sm text-down">{pv.error}</div>;
  return (
    <div className="rounded-xl bg-panel2 p-3 text-sm space-y-1">
      <div className="flex justify-between"><span className="text-mute">Карта</span><span className={cx('num', pv.cashDelta < 0 ? 'text-down' : pv.cashDelta > 0 ? 'text-up' : '')}>{money(pv.cashDelta, p, { sign: true })}</span></div>
      {pv.paymentDelta !== 0 && <div className="flex justify-between"><span className="text-mute">Платежи в месяц</span><span className="num">{money(pv.paymentDelta, p, { sign: true })}</span></div>}
      <div className="flex justify-between"><span className="text-mute"><Term id="cushion">Подушка после</Term></span><span className="num">{pv.cushion.toFixed(1)} мес.</span></div>
      <div className="flex justify-between"><span className="text-mute"><Term id="dti">Долговая нагрузка</Term></span><span className={cx('num', pv.dti > 0.5 ? 'text-down' : pv.dti > 0.3 ? 'text-warn' : '')}>{Math.round(pv.dti * 100)}%</span></div>
      {pv.warnings.map((w, i) => (
        <div key={i} className="text-warn">⚠ {tr(w, p)}</div>
      ))}
    </div>
  );
}

export function Seg<T extends string | number>({ items, value, onChange }: { items: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map(([k, l]) => (
        <button key={String(k)} type="button" onClick={() => onChange(k)} className={cx('min-h-[40px] rounded-xl border px-3 text-sm', value === k ? 'border-acc bg-acc/10 text-ink' : 'border-line text-mute hover:text-ink')}>
          {l}
        </button>
      ))}
    </div>
  );
}
