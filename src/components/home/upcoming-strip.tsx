"use client";

import Link from "next/link";
import { Cake, CalendarDays, Gift, Hourglass, Plane, Sparkles, Star, Users } from "lucide-react";
import { useServerClock, countdownTo } from "@/lib/hooks/use-server-clock";
import { formatDayShort, weekdayOf } from "@/lib/format";
import type { UpcomingItem, UpcomingKind } from "@/lib/queries/home";
import { cn } from "@/lib/utils";

const ICON: Record<UpcomingKind, React.ComponentType<{ className?: string }>> = {
  anniversary: Star,
  monthiversary: Sparkles,
  birthday: Cake,
  trip: Plane,
  plan: Gift,
  encounter: Users,
  event: CalendarDays,
  capsule: Hourglass,
};

/** Próximas datas especiais com contagem regressiva (relógio do servidor). */
export function UpcomingStrip({ items, serverNow }: { items: UpcomingItem[]; serverNow: string }) {
  const now = useServerClock(serverNow, 30_000);
  if (!items.length) return null;
  return (
    <section aria-labelledby="upcoming-title" className="space-y-4">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Em breve</p>
          <h2 id="upcoming-title" className="font-display text-3xl md:text-4xl">Próximas datas</h2>
        </div>
        <Link href="/calendar" className="text-sm text-primary underline-offset-4 hover:underline">Calendário</Link>
      </header>
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
        {items.map((it) => {
          const Icon = ICON[it.kind];
          const exact = it.at ? countdownTo(new Date(it.at).getTime(), now) : null;
          const today = it.daysUntil === 0;
          const big = exact && exact.days === 0 && !exact.done
            ? `${exact.hours}h ${String(exact.minutes).padStart(2, "0")}min`
            : today ? "Hoje" : String(it.daysUntil);
          const caption = exact && exact.days === 0 && !exact.done ? "para começar"
            : today ? weekdayOf(it.day) : it.daysUntil === 1 ? "dia" : "dias";
          const inner = (
            <div className={cn(
              "h-full rounded-2xl border bg-card p-4 space-y-3 transition",
              it.href && "hover:border-primary/40",
              today && "border-primary/40 bg-primary/5",
            )}>
              <div className="flex items-center justify-between gap-2 text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em]">
                  <Icon className="size-3.5 text-primary" /> {it.subtitle ?? "Data especial"}
                </span>
                <span className="text-xs">{formatDayShort(it.day)}</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-4xl tabular-nums leading-none">{big}</span>
                <span className="text-xs text-muted-foreground">{caption}</span>
              </div>
              <p className="text-sm font-medium leading-snug line-clamp-2 break-anywhere">{it.title}</p>
            </div>
          );
          return (
            <li key={it.id} className="w-[15rem] shrink-0 snap-start md:w-auto">
              {it.href ? <Link href={it.href} className="block h-full">{inner}</Link> : inner}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
