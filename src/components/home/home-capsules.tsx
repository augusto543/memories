"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { Hourglass, PackageOpen, PenLine } from "lucide-react";
import { useServerClock, countdownTo } from "@/lib/hooks/use-server-clock";
import type { CapsuleCard } from "@/lib/queries/capsules";

/** Cápsulas na Home: adapta-se ao que existe no espaço. */
export function HomeCapsules({ ready, soon, preparing, total, canWrite, serverNow, shared }: {
  ready: CapsuleCard[];
  soon: CapsuleCard[];
  preparing: CapsuleCard[];
  total: number;
  canWrite: boolean;
  serverNow: string;
  shared: boolean;
}) {
  const now = useServerClock(serverNow, 1000);
  if (!ready.length && !soon.length && !preparing.length && !canWrite) return null;

  return (
    <section aria-labelledby="capsules-title" className="space-y-4">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Para o futuro</p>
          <h2 id="capsules-title" className="font-display text-3xl md:text-4xl">Cápsulas do tempo</h2>
        </div>
        {total > 0 && <Link href="/capsules" className="text-sm text-primary underline-offset-4 hover:underline">Ver todas</Link>}
      </header>

      {ready.map((c) => (
        <motion.div key={c.id} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
          <Link href={`/capsules/${c.id}`}
            className="group relative flex items-center gap-4 overflow-hidden rounded-3xl border border-primary/40 bg-gradient-to-br from-primary/20 via-primary/5 to-transparent p-5 md:p-6">
            <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-glow animate-float">
              <PackageOpen className="size-7" />
            </span>
            <span className="min-w-0 space-y-0.5">
              <span className="block text-[11px] uppercase tracking-[0.18em] text-primary">Disponível para abrir</span>
              <span className="block font-display text-2xl leading-tight truncate">
                {c.isRecipient ? "Uma surpresa para você" : c.title}
              </span>
              <span className="block text-xs text-muted-foreground">Chegou a hora. Abra com calma.</span>
            </span>
          </Link>
        </motion.div>
      ))}

      {soon.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {soon.slice(0, 4).map((c) => {
            const cd = countdownTo(new Date(c.opensAt).getTime(), now);
            return (
              <li key={c.id}>
                <Link href={`/capsules/${c.id}`} className="flex items-center gap-3 rounded-2xl border bg-card p-4 hover:border-primary/40">
                  <Hourglass className="size-5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.isRecipient ? "Uma surpresa para você" : c.title}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      abre em {cd.days > 0 ? `${cd.days}d ` : ""}{cd.hours}h {String(cd.minutes).padStart(2, "0")}min {String(cd.seconds).padStart(2, "0")}s
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {preparing.length > 0 && (
        <Link href="/capsules" className="flex items-center gap-3 rounded-2xl border border-dashed p-4 text-sm hover:border-primary/40">
          <PenLine className="size-4 text-primary" />
          {preparing.length === 1
            ? "Uma cápsula está em preparação. Continue de onde parou."
            : `${preparing.length} cápsulas estão em preparação.`}
        </Link>
      )}

      {canWrite && (
        <Link href="/capsules/new"
          className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 transition hover:border-primary/40">
          <span>
            <span className="block font-display text-xl">Guardar algo para o futuro</span>
            <span className="block text-xs text-muted-foreground">
              {shared ? "Cartas, fotos, vídeos e áudios para abrir numa data especial." : "Uma carta para você mesmo, para abrir daqui a um tempo."}
            </span>
          </span>
          <Hourglass className="size-5 shrink-0 text-primary" />
        </Link>
      )}
    </section>
  );
}
