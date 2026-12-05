import { useEffect, useRef } from 'react';
import { createChart, ColorType, type IChartApi, type UTCTimestamp, CrosshairMode } from 'lightweight-charts';
import { dateOf } from '../engine/calendar';

const css = (v: string) => {
  const raw = getComputedStyle(document.body).getPropertyValue(v).trim() || '128 128 128';
  return `rgb(${raw.split(' ').join(',')})`;
};
const ts = (w: number) => Math.floor(dateOf(w).getTime() / 1000) as UTCTimestamp;

export interface LineSpec {
  data: { w: number; v: number }[];
  color?: string;
  title?: string;
  area?: boolean;
  dashed?: boolean;
}

function base(el: HTMLDivElement, height: number, fmt?: (v: number) => string): IChartApi {
  return createChart(el, {
    height,
    width: el.clientWidth,
    layout: { attributionLogo: false, background: { type: ColorType.Solid, color: 'transparent' }, textColor: css('--mute'), fontFamily: 'Onest, system-ui', fontSize: 11 },
    grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(128,128,128,0.12)' } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
    crosshair: { mode: CrosshairMode.Magnet },
    localization: { locale: 'ru-RU', priceFormatter: fmt },
    handleScroll: false,
    handleScale: false,
  });
}

/** Линейный график по неделям. Значения уже в нужных единицах. */
export function LineChart({ lines, height = 200, fmt }: { lines: LineSpec[]; height?: number; fmt?: (v: number) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = lines.map((l) => l.data.length + ':' + (l.data[l.data.length - 1]?.v ?? 0)).join('|');
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chart = base(el, height, fmt);
    for (const l of lines) {
      const color = l.color ?? css('--acc');
      const data = dedupe(l.data).map((p) => ({ time: ts(p.w), value: p.v }));
      if (l.area) {
        const s = chart.addAreaSeries({ lineColor: color, topColor: color.replace('rgb', 'rgba').replace(')', ',0.25)'), bottomColor: 'rgba(0,0,0,0)', lineWidth: 2, title: l.title, priceLineVisible: false });
        s.setData(data);
      } else {
        const s = chart.addLineSeries({ color, lineWidth: 2, lineStyle: l.dashed ? 2 : 0, title: l.title, priceLineVisible: false, lastValueVisible: false });
        s.setData(data);
      }
    }
    chart.timeScale().fitContent();
    const ro = new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, height]);
  return <div ref={ref} className="w-full" style={{ height }} />;
}

/**
 * Свечи по недельным закрытиям: открытие = прошлое закрытие. Тени есть только у последней
 * недели (её путь цены известен), у истории тень = тело. Упрощение ради размера сохранения.
 */
export function Candles({ history, last, week, height = 240, fmt }: { history: number[]; last: { o: number; h: number; l: number; c: number }; week: number; height?: number; fmt?: (v: number) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = history.length + ':' + last.c;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chart = base(el, height, fmt);
    const s = chart.addCandlestickSeries({ upColor: css('--up'), downColor: css('--down'), borderVisible: false, wickUpColor: css('--up'), wickDownColor: css('--down'), priceLineVisible: false });
    const n = history.length;
    const start = week - (n - 1);
    const data = history.slice(-156).map((c, i, arr) => {
      const idx = n - arr.length + i;
      const o = idx > 0 ? history[idx - 1] : c;
      const isLast = i === arr.length - 1;
      return { time: ts(start + idx), open: (isLast ? last.o : o) / 100, close: c / 100, high: (isLast ? last.h : Math.max(o, c)) / 100, low: (isLast ? last.l : Math.min(o, c)) / 100 };
    });
    s.setData(data);
    chart.timeScale().fitContent();
    const ro = new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, height]);
  return <div ref={ref} className="w-full" style={{ height }} />;
}

function dedupe(d: { w: number; v: number }[]) {
  const out: { w: number; v: number }[] = [];
  for (const p of d) {
    if (!Number.isFinite(p.v)) continue;
    if (out.length && out[out.length - 1].w === p.w) out[out.length - 1] = p;
    else if (!out.length || p.w > out[out.length - 1].w) out.push(p);
  }
  return out;
}

/** Маленький спарклайн на SVG для списков */
export function Spark({ values, w = 72, h = 24 }: { values: number[]; w?: number; h?: number }) {
  if (values.length < 2) return <svg width={w} height={h} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / (max - min || 1)) * (h - 4)).toFixed(1)}`).join('');
  const up = values[values.length - 1] >= values[0];
  return (
    <svg width={w} height={h} aria-hidden>
      <path d={d} fill="none" stroke={up ? 'rgb(var(--up))' : 'rgb(var(--down))'} strokeWidth={1.5} />
    </svg>
  );
}
