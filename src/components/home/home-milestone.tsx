import Link from "next/link";
import { Award, WandSparkles } from "lucide-react";
import { formatDayLong } from "@/lib/format";
import type { Milestone } from "@/lib/recap/types";

/** Marco alcançado recentemente (dados reais), com atalho para o card. */
export function HomeMilestone({ milestone }: { milestone: Milestone | null }) {
  if (!milestone) return null;
  return (
    <section aria-label="Marco recente"
      className="relative overflow-hidden rounded-3xl border bg-card p-5 md:p-6">
      <div aria-hidden className="absolute -right-10 -top-10 size-40 rounded-full bg-primary/10 blur-2xl" />
      <div className="relative flex flex-wrap items-center gap-5">
        <div className="font-display text-6xl leading-none tabular-nums">
          {milestone.big}<span className="ml-1.5 text-base text-muted-foreground">{milestone.bigLabel}</span>
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="inline-flex items-center gap-1 text-[11px] uppercase tracking-[0.18em] text-primary"><Award className="size-3.5" /> Marco alcançado</p>
          <p className="font-medium">{milestone.title}</p>
          <p className="text-xs text-muted-foreground">{formatDayLong(milestone.day)}</p>
        </div>
        <Link href={`/retrospectives/cards?kind=milestone&id=${milestone.id}`}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm text-primary-foreground">
          <WandSparkles className="size-4" /> Criar card
        </Link>
      </div>
    </section>
  );
}
