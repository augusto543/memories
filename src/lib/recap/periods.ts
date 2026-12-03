import { addCalendarDays, mondayOfWeek, validISODate } from "@/lib/calendar";
import type { RecapKind, RecapRequest } from "./types";

export const RECAP_KINDS: { kind: RecapKind; label: string }[] = [
  { kind: "month", label: "Mês" },
  { kind: "week", label: "Semana" },
  { kind: "year", label: "Ano" },
  { kind: "custom", label: "Período" },
  { kind: "anniversary", label: "Aniversário de namoro" },
  { kind: "all", label: "Toda a história" },
  { kind: "trip", label: "Viagem ou lugar" },
  { kind: "memory", label: "Memória especial" },
  { kind: "dreams", label: "Sonhos realizados" },
  { kind: "places", label: "Lugares visitados" },
];

const MONTHS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Query = Record<string, string | string[] | undefined>;
const str = (q: Query, k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);

/** Lê e valida os parâmetros da URL; valores inválidos voltam ao padrão. */
export function parseRecapRequest(q: Query, today: string): RecapRequest {
  const kind = (RECAP_KINDS.some((k) => k.kind === str(q, "kind")) || str(q, "kind") === "milestone"
    ? str(q, "kind") : "month") as RecapKind;
  const year = Number(str(q, "year"));
  const month = Number(str(q, "month"));
  const ty = Number(today.slice(0, 4));
  const okYear = Number.isInteger(year) && year >= 1950 && year <= ty + 1 ? year : ty;
  const okMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? month : Number(today.slice(5, 7));
  const date = str(q, "date");
  const from = str(q, "from");
  const to = str(q, "to");
  const n = Number(str(q, "n"));
  const id = str(q, "id");
  const place = str(q, "place")?.slice(0, 200);
  return {
    kind,
    year: okYear,
    month: okMonth,
    date: date && validISODate(date) ? date : today,
    from: from && validISODate(from) ? from : addCalendarDays(today, -30),
    to: to && validISODate(to) ? to : today,
    n: Number.isInteger(n) && n >= 1 && n <= 100 ? n : undefined,
    place: place || undefined,
    id: id && (UUID.test(id) || /^[a-z0-9-]{1,40}$/.test(id)) ? id : undefined,
  };
}

export function recapQueryString(r: RecapRequest): string {
  const p = new URLSearchParams({ kind: r.kind });
  if (r.kind === "week" && r.date) p.set("date", r.date);
  if (r.kind === "month") { p.set("year", String(r.year)); p.set("month", String(r.month)); }
  if (r.kind === "year" || r.kind === "dreams") p.set("year", String(r.year));
  if (r.kind === "custom") { p.set("from", r.from!); p.set("to", r.to!); }
  if (r.kind === "anniversary" && r.n) p.set("n", String(r.n));
  if (r.kind === "trip" && r.place) p.set("place", r.place);
  if ((r.kind === "memory" || r.kind === "milestone") && r.id) p.set("id", r.id);
  return p.toString();
}

function addYears(day: string, years: number): string {
  const y = Number(day.slice(0, 4)) + years;
  const md = day.slice(5);
  const candidate = `${y}-${md}`;
  return validISODate(candidate) ? candidate : `${y}-02-28`;
}

/** Intervalo [from, to] em dias (inclusivo) e rótulos do pedido. */
export function recapRange(r: RecapRequest, ctx: { today: string; startedOn: string | null }):
  { range: { from: string; to: string } | null; label: string; kindLabel: string } {
  switch (r.kind) {
    case "week": {
      const from = mondayOfWeek(r.date!);
      const to = addCalendarDays(from, 6);
      return { range: { from, to }, kindLabel: "Semana", label: `Semana de ${Number(from.slice(8))} de ${MONTHS[Number(from.slice(5, 7)) - 1]}` };
    }
    case "month": {
      const from = `${r.year}-${String(r.month).padStart(2, "0")}-01`;
      const last = new Date(Date.UTC(r.year!, r.month!, 0)).getUTCDate();
      const to = `${r.year}-${String(r.month).padStart(2, "0")}-${last}`;
      return { range: { from, to }, kindLabel: "Mês", label: `${MONTHS[r.month! - 1]} de ${r.year}` };
    }
    case "year":
      return { range: { from: `${r.year}-01-01`, to: `${r.year}-12-31` }, kindLabel: "Ano", label: `${r.year}` };
    case "custom": {
      const [from, to] = r.from! <= r.to! ? [r.from!, r.to!] : [r.to!, r.from!];
      return { range: { from, to }, kindLabel: "Período", label: "Um capítulo especial" };
    }
    case "anniversary": {
      if (!ctx.startedOn) return { range: null, kindLabel: "Aniversário", label: "Aniversário de relacionamento" };
      const n = r.n ?? Math.max(1, Number(ctx.today.slice(0, 4)) - Number(ctx.startedOn.slice(0, 4)));
      const from = addYears(ctx.startedOn, n - 1);
      const to = addCalendarDays(addYears(ctx.startedOn, n), -1);
      return { range: { from, to }, kindLabel: "Aniversário", label: n === 1 ? "Nosso primeiro ano" : `Nosso ${n}º ano juntos` };
    }
    case "dreams":
      return { range: null, kindLabel: "Sonhos", label: "Sonhos realizados" };
    case "places":
      return { range: null, kindLabel: "Lugares", label: "Lugares que visitamos" };
    case "trip":
      return { range: null, kindLabel: "Viagem", label: r.place ?? "Uma viagem" };
    case "memory":
      return { range: null, kindLabel: "Memória", label: "Uma memória especial" };
    case "milestone":
      return { range: null, kindLabel: "Marco", label: "Um marco da nossa história" };
    default:
      return { range: null, kindLabel: "História", label: "Toda a nossa história" };
  }
}
