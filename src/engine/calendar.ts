import type { Week } from './types';

const DAY = 86400000;
export const START_MS = Date.UTC(2026, 0, 5); // понедельник

export function dateOf(week: Week): Date {
  return new Date(START_MS + week * 7 * DAY);
}
export function monthOf(week: Week): number {
  const d = dateOf(week);
  return (d.getUTCFullYear() - 2026) * 12 + d.getUTCMonth();
}
export function yearOf(week: Week): number {
  return dateOf(week).getUTCFullYear();
}
export function calMonth(week: Week): number {
  return dateOf(week).getUTCMonth();
}
/** Первая неделя месяца: месячные платежи. */
export function isMonthStart(week: Week): boolean {
  return week === 0 || monthOf(week) !== monthOf(week - 1);
}
export function isYearStart(week: Week): boolean {
  return week > 0 && yearOf(week) !== yearOf(week - 1);
}
export function weeksToYears(w: number): number {
  return w / 52;
}
/** Заседания ЦБ: 8 раз в год, недели внутри года */
export const MEETING_WEEKS = [6, 12, 19, 25, 32, 38, 45, 51];
export function weekOfYear(week: Week): number {
  const d = dateOf(week);
  const y0 = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((d.getTime() - y0) / (7 * DAY));
}
export function nextMeeting(week: Week): Week {
  for (let w = week + 1; w < week + 60; w++) if (MEETING_WEEKS.includes(weekOfYear(w)) && weekOfYear(w) !== weekOfYear(w - 1)) return w;
  return week + 6;
}
