import Link from "next/link";

/** Indicadores discretos da história do espaço (dados reais). */
export function StorySummary({ stats, shared }: {
  stats: { memories: number; encounters: number; places: number; dreamsDone: number; upcoming: number };
  shared: boolean;
}) {
  const items = [
    { value: stats.memories, label: stats.memories === 1 ? "memória" : "memórias", href: "/timeline" },
    { value: stats.encounters, label: stats.encounters === 1 ? "encontro" : "encontros", href: "/timeline" },
    { value: stats.places, label: stats.places === 1 ? "lugar" : "lugares", href: "/dashboard" },
    { value: stats.dreamsDone, label: stats.dreamsDone === 1 ? "sonho realizado" : "sonhos realizados", href: "/dreams" },
    { value: stats.upcoming, label: stats.upcoming === 1 ? "data próxima" : "datas próximas", href: "/calendar" },
  ];
  return (
    <section aria-labelledby="story-summary" className="space-y-3">
      <h2 id="story-summary" className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        {shared ? "Resumo da nossa história" : "Resumo da sua história"}
      </h2>
      <ul className="grid grid-cols-3 sm:grid-cols-5 gap-px overflow-hidden rounded-2xl border bg-border">
        {items.map((it, i) => (
          <li key={it.label} className={i >= 3 ? "col-span-1 sm:col-span-1" : undefined}>
            <Link href={it.href} className="flex h-full flex-col gap-0.5 bg-card px-4 py-4 transition hover:bg-muted/40">
              <span className="font-display text-3xl md:text-4xl tabular-nums leading-none">{it.value.toLocaleString("pt-BR")}</span>
              <span className="text-xs text-muted-foreground">{it.label}</span>
            </Link>
          </li>
        ))}
        <li className="sm:hidden bg-card" aria-hidden />
      </ul>
    </section>
  );
}
