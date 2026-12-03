import { APP_TIME_ZONE } from "@/lib/calendar";

/** "14 de fevereiro de 2022" a partir de YYYY-MM-DD (sem deslocar o dia). */
export function formatDayLong(day: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" })
    .format(new Date(day + "T00:00:00Z"));
}

/** "14 fev" ou "14 fev 2022". */
export function formatDayShort(day: string, withYear = false): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}),
  }).format(new Date(day + "T00:00:00Z")).replace(/\./g, "");
}

/** "14 de fevereiro de 2026, 20:30" no fuso do app. */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIME_ZONE, day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso));
}

export function weekdayOf(day: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long" }).format(new Date(day + "T00:00:00Z"));
}

/** "em 3 dias", "amanhã", "hoje". */
export function daysUntilLabel(days: number): string {
  if (days <= 0) return "hoje";
  if (days === 1) return "amanhã";
  return `em ${days} dias`;
}
