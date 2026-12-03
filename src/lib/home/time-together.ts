import { addCalendarDays, dayDifference, occurrenceInYear } from "@/lib/calendar";

/** Duração em anos, meses e dias entre duas datas (YYYY-MM-DD), como no calendário. */
export interface Duration {
  years: number;
  months: number;
  days: number;
  totalDays: number;
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export function durationBetween(from: string, to: string): Duration {
  const totalDays = Math.max(0, dayDifference(from, to));
  let y1 = Number(from.slice(0, 4));
  let m1 = Number(from.slice(5, 7));
  const d1 = Number(from.slice(8, 10));
  const y2 = Number(to.slice(0, 4));
  const m2 = Number(to.slice(5, 7));
  const d2 = Number(to.slice(8, 10));
  if (to < from) return { years: 0, months: 0, days: 0, totalDays: 0 };

  let months = (y2 - y1) * 12 + (m2 - m1);
  let days = d2 - d1;
  if (days < 0) {
    months -= 1;
    // Dias que faltavam no mês anterior ao "to".
    const prevMonth = m2 === 1 ? 12 : m2 - 1;
    const prevYear = m2 === 1 ? y2 - 1 : y2;
    days += daysInMonth(prevYear, prevMonth);
  }
  y1 = Math.floor(months / 12);
  m1 = months % 12;
  return { years: y1, months: m1, days: Math.max(0, days), totalDays };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "2 anos, 3 meses e 12 dias" (omite partes zeradas). */
export function formatDuration(d: Duration): string {
  const parts: string[] = [];
  if (d.years) parts.push(plural(d.years, "ano", "anos"));
  if (d.months) parts.push(plural(d.months, "mês", "meses"));
  if (d.days || parts.length === 0) parts.push(plural(d.days, "dia", "dias"));
  if (parts.length === 1) return parts[0];
  return parts.slice(0, -1).join(", ") + " e " + parts[parts.length - 1];
}

/** Próximo aniversário anual de uma data (hoje inclusive). */
export function nextAnniversary(start: string, today: string): { date: string; years: number } {
  const year = Number(today.slice(0, 4));
  let date = occurrenceInYear(start, year);
  if (date < today) date = occurrenceInYear(start, year + 1);
  return { date, years: Number(date.slice(0, 4)) - Number(start.slice(0, 4)) };
}

/** Próximo "mêsversário" (mesmo dia do mês), útil no primeiro ano. */
export function nextMonthiversary(start: string, today: string): { date: string; months: number } | null {
  const day = Number(start.slice(8, 10));
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  for (let i = 0; i < 3; i++) {
    const d = Math.min(day, daysInMonth(y, m));
    const candidate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (candidate >= today && candidate > start) {
      const months = (y - Number(start.slice(0, 4))) * 12 + (m - Number(start.slice(5, 7)));
      return months > 0 ? { date: candidate, months } : null;
    }
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return null;
}

/** Data N meses antes (preservando o fim do mês). */
export function monthsBefore(today: string, n: number): string {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7)) - n;
  while (m < 1) { m += 12; y -= 1; }
  const d = Math.min(Number(today.slice(8, 10)), daysInMonth(y, m));
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function withinDays(day: string, center: string, tolerance: number): boolean {
  return Math.abs(dayDifference(center, day)) <= tolerance;
}

export { addCalendarDays };
