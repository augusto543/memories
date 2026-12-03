"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2, PenLine, Share2 } from "lucide-react";
import { toast } from "sonner";
import { saveMyPerspective, setPerspectiveExternalShare } from "@/actions/perspectives";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { initialsFrom } from "@/lib/utils";

export interface PerspectivePerson {
  userId: string;
  name: string;
  avatarUrl: string | null;
  /** Ainda participa do espaço (só membros ativos aparecem sem relato). */
  active: boolean;
}

export interface PerspectiveEntry {
  userId: string;
  content: string;
  updatedAt: string;
  /** A autora autorizou usar o relato em cards exportados. */
  allowExternalShare: boolean;
}

/**
 * "Lembranças individuais": cada pessoa conta o momento do seu jeito dentro da
 * mesma memória. Todos leem; cada um edita apenas o próprio relato (o banco
 * recusa qualquer outra escrita).
 */
export function PerspectivesSection({ dateId, viewerId, canWrite, people, entries }: {
  dateId: string;
  viewerId: string;
  canWrite: boolean;
  people: PerspectivePerson[];
  entries: PerspectiveEntry[];
}) {
  const byUser = new Map(entries.map((e) => [e.userId, e]));
  // Membros ativos sempre aparecem; quem saiu aparece só se deixou um relato.
  const shown = people.filter((p) => p.active || byUser.has(p.userId))
    .sort((a, b) => Number(b.userId === viewerId) - Number(a.userId === viewerId));

  return (
    <section className="space-y-4" aria-labelledby="perspectives-title">
      <div className="space-y-1">
        <h2 id="perspectives-title" className="font-display text-2xl">Lembranças individuais</h2>
        <p className="text-xs text-muted-foreground">
          Como cada um viveu este momento. Todos podem ler; cada pessoa escreve só a sua.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {shown.map((person) => person.userId === viewerId ? (
          <MyPerspective key={person.userId} dateId={dateId} person={person}
            entry={byUser.get(person.userId)} canWrite={canWrite} />
        ) : (
          <article key={person.userId} className="rounded-2xl border bg-card p-5 space-y-3">
            <PersonHeader person={person} />
            {byUser.get(person.userId) ? (
              <p className="whitespace-pre-wrap break-words font-display italic text-lg leading-snug">
                “{byUser.get(person.userId)!.content}”
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Ainda não registrou a própria lembrança deste momento.</p>
            )}
            {byUser.get(person.userId)?.allowExternalShare && (
              <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Share2 className="size-3" /> Pode aparecer em cards</p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function PersonHeader({ person, suffix }: { person: PerspectivePerson; suffix?: string }) {
  return (
    <div className="flex items-center gap-2">
      <Avatar className="size-8">
        {person.avatarUrl && <AvatarImage src={person.avatarUrl} alt={person.name} />}
        <AvatarFallback>{initialsFrom(person.name)}</AvatarFallback>
      </Avatar>
      <span className="text-sm font-medium">{person.name}{suffix}</span>
    </div>
  );
}

function MyPerspective({ dateId, person, entry, canWrite }: {
  dateId: string;
  person: PerspectivePerson;
  entry?: PerspectiveEntry;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(entry?.content ?? "");
  const [pending, start] = useTransition();
  const [allow, setAllow] = useState(entry?.allowExternalShare ?? false);

  function toggleShare(next: boolean) {
    setAllow(next);
    start(async () => {
      const res = await setPerspectiveExternalShare({ dateId, allow: next });
      if (!res.ok) { setAllow(!next); toast.error(res.error); return; }
      toast.success(next ? "Sua lembrança pode aparecer nos cards que vocês criarem." : "Sua lembrança fica só dentro do app.");
      router.refresh();
    });
  }

  function save() {
    start(async () => {
      const res = await saveMyPerspective({ dateId, content: text });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(text.trim() ? "Sua lembrança foi guardada 💗" : "Sua lembrança foi removida.");
      setEditing(false);
      router.refresh();
    });
  }

  return (
    <article className="rounded-2xl border border-primary/30 bg-primary/5 p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <PersonHeader person={person} suffix=" (você)" />
        {canWrite && !editing && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
            <PenLine className="size-4" /> {entry ? "Editar" : "Escrever"}
          </Button>
        )}
      </div>
      {editing ? (
        <div className="space-y-2">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={5000} autoFocus
            placeholder="Como você se sentiu? O que mais gostou? Que detalhe quer eternizar?" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={pending}
              onClick={() => { setText(entry?.content ?? ""); setEditing(false); }}>Cancelar</Button>
            <Button type="button" size="sm" disabled={pending} onClick={save}>
              {pending && <Loader2 className="size-4 animate-spin" />} Salvar
            </Button>
          </div>
        </div>
      ) : entry ? (
        <>
          <p className="whitespace-pre-wrap break-words font-display italic text-lg leading-snug">“{entry.content}”</p>
          {canWrite && (
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={allow}
                disabled={pending} onChange={(e) => toggleShare(e.target.checked)} />
              <span>Pode aparecer em cards exportados (por você ou por quem participa do espaço). Desmarcado, ela nunca sai do app.</span>
            </label>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {canWrite ? "Conte como foi este momento para você." : "Você não registrou uma lembrança deste momento."}
        </p>
      )}
    </article>
  );
}
