"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon, Loader2, NotebookText, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { restoreTrashItem } from "@/actions/storage";
import { formatDateTime } from "@/lib/format";
import type { TrashEntry } from "@/lib/queries/storage";
import { Button } from "@/components/ui/button";

/** Itens excluídos do espaço, com restauração dentro do prazo. */
export function TrashList({ spaceId, items }: { spaceId: string; items: TrashEntry[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (items.length === 0) {
    return <p className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">A lixeira está vazia.</p>;
  }

  function restore(item: TrashEntry) {
    setBusyId(item.id);
    start(async () => {
      const res = await restoreTrashItem({ kind: item.kind, id: item.id, spaceId });
      setBusyId(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(item.kind === "memory" ? "Memória restaurada." : "Foto restaurada.");
      router.refresh();
    });
  }

  const now = Date.now();
  return (
    <ul className="space-y-2">
      {items.map((item) => {
        const expired = new Date(item.restoreUntil).getTime() <= now;
        return (
          <li key={`${item.kind}-${item.id}`} className="flex items-center gap-3 rounded-2xl border bg-card p-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              {item.kind === "memory" ? <NotebookText className="size-4" /> : <ImageIcon className="size-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">
                {item.kind === "memory" ? item.title ?? "Memória" : `Foto de “${item.title ?? "memória"}”`}
              </p>
              <p className="text-xs text-muted-foreground">
                Excluída em {formatDateTime(item.deletedAt)}
                {item.deletedByName ? ` por ${item.deletedByName}` : ""} ·{" "}
                {expired ? "prazo de restauração encerrado" : `pode ser restaurada até ${formatDateTime(item.restoreUntil)}`}
              </p>
            </div>
            {item.canRestore && (
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => restore(item)}>
                {busyId === item.id ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}
                Restaurar
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
