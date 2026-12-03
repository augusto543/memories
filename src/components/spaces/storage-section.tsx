import Link from "next/link";
import { AlertTriangle, ChevronRight, Trash2 } from "lucide-react";
import { formatBytes } from "@/lib/capsules/model";
import { PLAN_LABEL } from "@/lib/storage/labels";
import type { StorageCategory, StorageOverview } from "@/lib/queries/storage";
import { cn } from "@/lib/utils";

const LABEL: Record<StorageCategory, string> = {
  photos: "Fotos",
  thumbnails: "Miniaturas",
  videos: "Vídeos",
  audios: "Áudios",
  trash: "Lixeira",
  temporary: "Envios temporários",
  protected: "Conteúdo protegido de cápsulas",
  other: "Capas e outros",
};

const HINT: Partial<Record<StorageCategory, string>> = {
  protected: "Cápsulas que você ainda não pode ver: só o tamanho entra na conta.",
  temporary: "Rascunhos e envios que ainda não viraram memória.",
  trash: "Itens excluídos que ainda podem ser restaurados.",
};

const TONE: Record<StorageCategory, string> = {
  photos: "bg-primary",
  thumbnails: "bg-primary/50",
  videos: "bg-sky-500",
  audios: "bg-amber-500",
  trash: "bg-muted-foreground/50",
  temporary: "bg-muted-foreground/30",
  protected: "bg-violet-500",
  other: "bg-emerald-500",
};

function bytes(n: number) {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1).replace(".", ",")} GB`;
  return formatBytes(n);
}

/** "Armazenamento do espaço": uso real por categoria, limite do plano e alertas. */
export function StorageSection({ spaceId, overview }: { spaceId: string; overview: StorageOverview }) {
  const { used, limit, ratio, alert, categories, largest, enforced } = overview;
  const pct = ratio === null ? null : Math.min(100, Math.round(ratio * 100));
  const scale = limit ?? Math.max(used, 1);

  return (
    <section className="space-y-4" aria-labelledby="storage-title">
      <div className="flex items-end justify-between gap-3">
        <h2 id="storage-title" className="font-display text-2xl">Armazenamento</h2>
        <span className="text-xs text-muted-foreground">Plano {PLAN_LABEL[overview.plan] ?? overview.plan}</span>
      </div>

      <div className="space-y-3 rounded-3xl border bg-card p-5">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-lg">
            <span className="font-medium">{bytes(used)}</span>
            {limit !== null && <span className="text-muted-foreground"> de {bytes(limit)}</span>}
          </p>
          {pct !== null && <span className="text-sm text-muted-foreground">{pct}%</span>}
        </div>

        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted" role="img"
          aria-label={`Uso: ${bytes(used)}${limit !== null ? ` de ${bytes(limit)}` : ""}`}>
          {categories.map((c) => (
            <div key={c.key} className={TONE[c.key]} style={{ width: `${Math.min(100, (c.bytes / scale) * 100)}%` }} />
          ))}
        </div>

        {alert && (
          <p className={cn("flex items-start gap-2 rounded-2xl p-3 text-sm",
            alert === 100 ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-700 dark:text-amber-400")}>
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {alert === 100
              ? "O espaço chegou ao limite do plano."
              : `O espaço já usa ${alert}% do limite do plano.`}
            {!enforced && " Por enquanto nada é bloqueado: o limite é apenas informativo."}
          </p>
        )}

        <ul className="grid gap-2 sm:grid-cols-2">
          {categories.map((c) => (
            <li key={c.key} className="flex items-start gap-2.5 text-sm">
              <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", TONE[c.key])} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-2">
                  <span>{LABEL[c.key]}</span>
                  <span className="tabular-nums text-muted-foreground">{bytes(c.bytes)}</span>
                </span>
                <span className="block text-xs text-muted-foreground">
                  {c.files} {c.files === 1 ? "arquivo" : "arquivos"}{HINT[c.key] ? ` · ${HINT[c.key]}` : ""}
                </span>
              </span>
            </li>
          ))}
          {categories.length === 0 && <li className="text-sm text-muted-foreground">Nenhum arquivo ainda.</li>}
        </ul>

        <p className="text-xs text-muted-foreground">
          Fotos novas são otimizadas para a web (até 1920 px, sem dados de localização) e ganham uma miniatura
          para carregar mais rápido. O arquivo original não é guardado. Fotos repetidas no mesmo espaço são
          guardadas uma vez só.
        </p>
      </div>

      <Link href={`/spaces/${spaceId}/trash`}
        className="flex items-center gap-3 rounded-2xl border bg-card p-3 transition-colors hover:border-primary/40">
        <Trash2 className="size-4 text-muted-foreground" />
        <span className="flex-1 text-sm">
          Lixeira
          <span className="block text-xs text-muted-foreground">
            Itens excluídos podem ser restaurados por {overview.trashRetentionDays} dias. Nada é apagado automaticamente.
          </span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground" />
      </Link>

      {largest.length > 0 && (
        <details className="rounded-2xl border bg-card p-3">
          <summary className="cursor-pointer text-sm">Fotos que mais ocupam espaço</summary>
          <ul className="mt-3 space-y-1.5">
            {largest.map((p) => (
              <li key={p.photoId} className="flex justify-between gap-3 text-sm">
                <Link href={`/dates/${p.dateId}`} className="min-w-0 truncate hover:underline">{p.dateTitle}</Link>
                <span className="shrink-0 tabular-nums text-muted-foreground">{bytes(p.bytes)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
