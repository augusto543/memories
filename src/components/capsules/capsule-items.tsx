"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2, PenLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { removeCapsuleItem, setItemMemoryUse, updateCapsuleText } from "@/actions/capsules";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatBytes, KIND_LABEL } from "@/lib/capsules/model";
import { formatDayLong } from "@/lib/format";
import { encounterLocalDay } from "@/lib/calendar";
import type { CapsuleItemView } from "@/lib/queries/capsules";
import { cn } from "@/lib/utils";

/** Apresenta o conteúdo legível de uma cápsula, com o autor de cada item. */
export function CapsuleItems({ capsuleId, items, names, viewerId, editable, opened }: {
  capsuleId: string;
  items: CapsuleItemView[];
  names: Map<string, string>;
  viewerId: string;
  /** Rascunho: o autor edita e remove o que é seu. */
  editable: boolean;
  /** Aberta: o autor decide se o item pode virar memória. */
  opened: boolean;
}) {
  if (!items.length) return null;
  const photos = items.filter((i) => i.kind === "photo");
  const others = items.filter((i) => i.kind !== "photo");

  return (
    <div className="space-y-4">
      {others.map((item) => (
        <ItemCard key={item.id} item={item} capsuleId={capsuleId} author={names.get(item.authorId) ?? "Alguém"}
          mine={item.authorId === viewerId} editable={editable} opened={opened} />
      ))}
      {photos.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {photos.map((p) => (
            <figure key={p.id} className="group relative overflow-hidden rounded-2xl border bg-muted">
              {p.mediaUrl ? (
                <a href={p.mediaUrl} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.thumbUrl ?? p.mediaUrl} alt={`Foto guardada por ${names.get(p.authorId) ?? "alguém"}`}
                    loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
                </a>
              ) : <div className="aspect-square" />}
              <figcaption className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/70 to-transparent p-2 text-[11px] text-white">
                <span>{names.get(p.authorId) ?? "Alguém"}</span>
                <ItemActions item={p} capsuleId={capsuleId} mine={p.authorId === viewerId} editable={editable} opened={opened} light />
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}

function ItemCard({ item, capsuleId, author, mine, editable, opened }: {
  item: CapsuleItemView;
  capsuleId: string;
  author: string;
  mine: boolean;
  editable: boolean;
  opened: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.body ?? "");
  const [pending, start] = useTransition();

  function save() {
    start(async () => {
      const res = await updateCapsuleText({ itemId: item.id, body: text });
      if (!res.ok) { toast.error(res.error); return; }
      setEditing(false);
      router.refresh();
    });
  }

  return (
    <article className={cn(
      "rounded-2xl border bg-card p-5 space-y-3",
      item.kind === "letter" && "bg-[linear-gradient(transparent_1.7rem,hsl(var(--border)/0.6)_1.75rem)] bg-[length:100%_1.75rem]",
    )}>
      <header className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{KIND_LABEL[item.kind]} · {author}{mine ? " (você)" : ""}</span>
        <span className="flex items-center gap-1">
          {editable && mine && (item.kind === "text" || item.kind === "letter") && !editing && (
            <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Editar" onClick={() => setEditing(true)}>
              <PenLine className="size-3.5" />
            </Button>
          )}
          <ItemActions item={item} capsuleId={capsuleId} mine={mine} editable={editable} opened={opened} />
        </span>
      </header>

      {(item.kind === "text" || item.kind === "letter") && (
        editing ? (
          <div className="space-y-2">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} maxLength={20000} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => { setText(item.body ?? ""); setEditing(false); }}>Cancelar</Button>
              <Button type="button" size="sm" onClick={save} disabled={pending || !text.trim()}>
                {pending && <Loader2 className="size-4 animate-spin" />} Salvar
              </Button>
            </div>
          </div>
        ) : (
          <p className={cn("text-user leading-relaxed",
            item.kind === "letter" ? "font-display text-xl leading-[1.75rem]" : "text-sm")}>{item.body}</p>
        )
      )}
      {item.kind === "video" && item.mediaUrl && (
        <video controls preload={item.thumbUrl ? "none" : "metadata"} playsInline className="max-h-[70dvh] w-full rounded-xl bg-black object-contain"
          src={item.mediaUrl} poster={item.thumbUrl ?? undefined} />
      )}
      {item.kind === "audio" && item.mediaUrl && (
        <audio controls preload="metadata" className="w-full" src={item.mediaUrl} />
      )}
      {(item.kind === "video" || item.kind === "audio") && (
        <p className="text-[11px] text-muted-foreground">
          {item.durationSeconds ? `${Math.floor(item.durationSeconds / 60)}:${String(Math.round(item.durationSeconds % 60)).padStart(2, "0")} · ` : ""}
          {item.sizeBytes ? formatBytes(item.sizeBytes) : ""}
        </p>
      )}
      {item.kind === "memory" && item.memory && (
        <Link href={`/dates/${item.memory.id}`} className="flex items-center gap-2 rounded-xl border p-3 text-sm hover:border-primary/40">
          <Link2 className="size-4 text-primary" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{item.memory.title}</span>
            <span className="block text-xs text-muted-foreground">{formatDayLong(encounterLocalDay(item.memory.happenedAt))}</span>
          </span>
        </Link>
      )}
    </article>
  );
}

function ItemActions({ item, capsuleId, mine, editable, opened, light }: {
  item: CapsuleItemView;
  capsuleId: string;
  mine: boolean;
  editable: boolean;
  opened: boolean;
  light?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!mine) {
    return opened && item.allowMemoryUse
      ? <span className={cn("text-[10px]", light ? "text-white/80" : "text-muted-foreground")}>pode virar memória</span>
      : null;
  }
  if (editable) {
    return (
      <Button type="button" variant="ghost" size="icon" className={cn("size-7", light && "text-white hover:bg-white/20")}
        aria-label="Remover da cápsula" disabled={pending}
        onClick={() => start(async () => {
          const res = await removeCapsuleItem({ itemId: item.id, capsuleId });
          if (!res.ok) toast.error(res.error);
          router.refresh();
        })}>
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
      </Button>
    );
  }
  if (opened && item.kind !== "memory") {
    return (
      <label className={cn("inline-flex items-center gap-1 text-[10px] cursor-pointer", light ? "text-white" : "text-muted-foreground")}>
        <input type="checkbox" checked={item.allowMemoryUse} disabled={pending}
          onChange={(e) => start(async () => {
            const res = await setItemMemoryUse({ itemId: item.id, capsuleId, allow: e.target.checked });
            if (!res.ok) toast.error(res.error);
            router.refresh();
          })} />
        pode virar memória
      </label>
    );
  }
  return null;
}
