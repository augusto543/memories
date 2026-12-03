import { addCalendarDays } from "@/lib/calendar";
import type { Milestone } from "./types";

function addMonths(day: string, n: number): string {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7)) - 1 + n;
  const d = Number(day.slice(8, 10));
  const target = new Date(Date.UTC(y + Math.floor(m / 12), ((m % 12) + 12) % 12, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/**
 * Marcos alcançados, calculados só com dados reais do espaço. Um marco
 * só aparece depois de a data dele ter chegado.
 */
export function computeMilestones(input: {
  today: string;
  startedOn: string | null;
  /** Encontros passados em ordem cronológica (dia + tags). */
  dates: { day: string; title: string; tags: string[] }[];
  shared: boolean;
}): Milestone[] {
  const { today, startedOn, dates, shared } = input;
  const out: Milestone[] = [];
  const push = (m: Milestone) => { if (m.day <= today) out.push(m); };
  const us = shared ? "juntos" : "de história";

  if (startedOn) {
    push({ id: "first-month", title: "Primeiro mês", subtitle: shared ? "de relacionamento" : "desta história",
      big: "1", bigLabel: "mês", day: addMonths(startedOn, 1) });
    push({ id: "100-days", title: `100 dias ${us}`, subtitle: "Cada um deles contou",
      big: "100", bigLabel: "dias", day: addCalendarDays(startedOn, 100) });
    push({ id: "365-days", title: `365 dias ${us}`, subtitle: "Uma volta inteira ao redor do sol",
      big: "365", bigLabel: "dias", day: addCalendarDays(startedOn, 365) });
    push({ id: "first-anniversary", title: "Primeiro aniversário", subtitle: shared ? "de namoro" : "",
      big: "1", bigLabel: "ano", day: addMonths(startedOn, 12) });
    push({ id: "1000-days", title: `1000 dias ${us}`, subtitle: "E contando",
      big: "1000", bigLabel: "dias", day: addCalendarDays(startedOn, 1000) });
  }
  if (dates[0]) {
    push({ id: "first-date", title: shared ? "Nosso primeiro encontro" : "Primeira memória",
      subtitle: dates[0].title, big: "1º", bigLabel: "encontro", day: dates[0].day });
  }
  const trip = dates.find((d) => d.tags.some((t) => /viage|trip|férias/i.test(t)));
  if (trip) {
    push({ id: "first-trip", title: shared ? "Nossa primeira viagem" : "Primeira viagem",
      subtitle: trip.title, big: "1ª", bigLabel: "viagem", day: trip.day });
  }
  if (dates.length >= 50) {
    push({ id: "50-memories", title: "50 memórias registradas", subtitle: "Uma história que merece ser guardada",
      big: "50", bigLabel: "memórias", day: dates[49].day });
  }
  if (dates.length >= 100) {
    push({ id: "100-memories", title: "100 memórias registradas", subtitle: "Cem momentos guardados",
      big: "100", bigLabel: "memórias", day: dates[99].day });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}
