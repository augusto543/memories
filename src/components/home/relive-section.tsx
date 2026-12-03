import Link from "next/link";
import { MapPin, MessageSquareQuote } from "lucide-react";
import { formatDayLong } from "@/lib/format";
import type { ReliveItem } from "@/lib/queries/home";

/** "Reviva nossa história": memórias reais escolhidas pela data de hoje. */
export function ReliveSection({ items, shared }: { items: ReliveItem[]; shared: boolean }) {
  if (!items.length) return null;
  const [first, ...rest] = items;
  return (
    <section aria-labelledby="relive-title" className="space-y-4">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Reviva</p>
          <h2 id="relive-title" className="font-display text-3xl md:text-4xl">
            {shared ? "Nossa história" : "Sua história"}
          </h2>
        </div>
        <Link href="/timeline" className="text-sm text-primary underline-offset-4 hover:underline">Ver tudo</Link>
      </header>

      <div className="grid gap-3 md:grid-cols-[1.4fr_1fr]">
        <ReliveCard item={first} large />
        {rest.length > 0 && (
          <div className="grid gap-3">
            {rest.slice(0, 3).map((it) => <ReliveCard key={it.id} item={it} />)}
          </div>
        )}
      </div>
    </section>
  );
}

function ReliveCard({ item, large }: { item: ReliveItem; large?: boolean }) {
  return (
    <Link href={`/dates/${item.id}`}
      className={
        "group relative isolate flex overflow-hidden rounded-3xl border bg-card transition hover:border-primary/40 "
        + (large ? "min-h-[18rem] md:min-h-[22rem] flex-col justify-end" : "min-h-[6.5rem] items-stretch")
      }>
      {large ? (
        <>
          {item.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.coverUrl} alt="" loading="lazy"
              className="absolute inset-0 -z-20 size-full object-cover transition duration-700 group-hover:scale-[1.03]" />
          ) : (
            <div aria-hidden className="absolute inset-0 -z-20 bg-[radial-gradient(100%_80%_at_0%_0%,hsl(var(--primary)/0.25),transparent_60%)]" />
          )}
          <div aria-hidden className={item.coverUrl ? "absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/20 to-transparent" : ""} />
          <div className={"p-5 md:p-6 space-y-1.5 " + (item.coverUrl ? "text-white" : "")}>
            <p className={"text-[11px] uppercase tracking-[0.18em] " + (item.coverUrl ? "text-white/75" : "text-primary")}>{item.label}</p>
            <h3 className="font-display text-3xl leading-tight break-anywhere">{item.title}</h3>
            <Meta item={item} light={!!item.coverUrl} />
          </div>
        </>
      ) : (
        <>
          <div className="relative w-28 shrink-0 bg-muted">
            {item.coverUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.coverUrl} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
            )}
          </div>
          <div className="min-w-0 flex-1 p-4 space-y-1">
            <p className="text-[10px] uppercase tracking-[0.16em] text-primary">{item.label}</p>
            <h3 className="font-display text-xl leading-tight truncate">{item.title}</h3>
            <Meta item={item} />
          </div>
        </>
      )}
    </Link>
  );
}

function Meta({ item, light }: { item: ReliveItem; light?: boolean }) {
  const muted = light ? "text-white/75" : "text-muted-foreground";
  return (
    <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${muted}`}>
      <time dateTime={item.day}>{formatDayLong(item.day)}</time>
      {item.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{item.location}</span>}
      {item.perspectives > 0 && (
        <span className="inline-flex items-center gap-1">
          <MessageSquareQuote className="size-3" />
          {item.perspectives === 1 ? "1 lembrança individual" : `${item.perspectives} lembranças individuais`}
        </span>
      )}
    </p>
  );
}
