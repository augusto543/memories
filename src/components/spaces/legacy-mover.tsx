"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { moveLegacyRecords } from "@/actions/spaces";
import { Button } from "@/components/ui/button";
import type { LegacyItems } from "@/lib/queries/spaces";

type Kind = "dates" | "notes" | "events";

function fmt(value: string, dateOnly = false) {
  return new Intl.DateTimeFormat("pt-BR", dateOnly ? { timeZone: "UTC" } : undefined)
    .format(new Date(dateOnly ? value + "T00:00:00Z" : value));
}

/**
 * Registros anteriores ao modelo de espaços ficam privados num espaço pessoal.
 * Aqui o autor escolhe, item a item, quais pertencem a um espaço
 * compartilhado. Nada é movido sem essa escolha explícita.
 */
export function LegacyMover({ sourceId, items, targets }: {
  sourceId: string;
  items: LegacyItems;
  targets: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const [selected, setSelected] = useState<Record<Kind, Set<string>>>({
    dates: new Set(), notes: new Set(), events: new Set(),
  });

  const total = items.dates.length + items.notes.length + items.events.length;
  const chosen = selected.dates.size + selected.notes.size + selected.events.size;

  function toggle(kind: Kind, id: string) {
    setSelected((prev) => {
      const next = new Set(prev[kind]);
      if (next.has(id)) next.delete(id); else next.add(id);
      return { ...prev, [kind]: next };
    });
  }
  function toggleAll(kind: Kind, ids: string[]) {
    setSelected((prev) => ({
      ...prev,
      [kind]: prev[kind].size === ids.length ? new Set() : new Set(ids),
    }));
  }

  function move() {
    const targetName = targets.find((t) => t.id === target)?.name ?? "o espaço escolhido";
    if (!window.confirm(`Mover ${chosen} item(ns) para "${targetName}"? Todas as pessoas desse espaço passarão a vê-los.`)) return;
    start(async () => {
      const res = await moveLegacyRecords({
        sourceId, targetId: target,
        dateIds: [...selected.dates], noteIds: [...selected.notes], eventIds: [...selected.events],
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Movidos: ${res.data.dates} encontro(s), ${res.data.notes} nota(s), ${res.data.events} data(s).`);
      setSelected({ dates: new Set(), notes: new Set(), events: new Set() });
      router.refresh();
    });
  }

  if (total === 0) {
    return <p className="text-sm text-muted-foreground">Não há registros anteriores pendentes neste espaço.</p>;
  }

  const groups: { kind: Kind; title: string; rows: { id: string; label: string; hint: string }[] }[] = [
    { kind: "dates", title: "Encontros", rows: items.dates.map((d) => ({ id: d.id, label: d.title, hint: fmt(d.happened_at) })) },
    { kind: "notes", title: "Notas", rows: items.notes.map((n) => ({ id: n.id, label: n.content, hint: fmt(n.created_at) })) },
    { kind: "events", title: "Datas especiais", rows: items.events.map((e) => ({ id: e.id, label: e.title, hint: fmt(e.event_date, true) })) },
  ];

  return (
    <section className="space-y-5 rounded-3xl border border-primary/20 bg-primary/5 p-5">
      <div className="space-y-1">
        <h2 className="font-display text-2xl">Organizar memórias anteriores</h2>
        <p className="text-sm text-muted-foreground">
          Estes registros foram criados antes dos espaços e continuam privados. Escolha quais pertencem a um
          espaço compartilhado — por exemplo, as memórias do relacionamento atual. O que não for escolhido
          continua só seu, aqui.
        </p>
      </div>

      {targets.length === 0 ? (
        <p className="text-sm">
          Você ainda não participa de outro espaço ativo. <Link href="/spaces" className="underline text-primary">Crie ou entre em um espaço</Link> para mover memórias.
        </p>
      ) : (
        <>
          {groups.filter((g) => g.rows.length).map((g) => (
            <fieldset key={g.kind} className="space-y-2">
              <legend className="flex w-full items-center justify-between text-sm font-medium">
                <span>{g.title} ({g.rows.length})</span>
                <button type="button" className="text-xs text-primary underline"
                  onClick={() => toggleAll(g.kind, g.rows.map((r) => r.id))}>
                  {selected[g.kind].size === g.rows.length ? "Desmarcar todos" : "Marcar todos"}
                </button>
              </legend>
              <ul className="max-h-72 space-y-1 overflow-y-auto rounded-2xl border bg-card p-2">
                {g.rows.map((r) => (
                  <li key={r.id}>
                    <label className="flex cursor-pointer items-start gap-3 rounded-xl p-2 hover:bg-muted/50">
                      <input type="checkbox" className="mt-1" checked={selected[g.kind].has(r.id)}
                        onChange={() => toggle(g.kind, r.id)} />
                      <span className="flex-1 min-w-0">
                        <span className="block truncate text-sm">{r.label}</span>
                        <span className="text-xs text-muted-foreground">{r.hint}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="flex items-center gap-2 text-sm">
              Mover para
              <select value={target} onChange={(e) => setTarget(e.target.value)}
                className="rounded-xl border bg-background p-2 text-sm">
                {targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <Button type="button" disabled={pending || chosen === 0 || !target} onClick={move}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
              Mover {chosen > 0 ? `${chosen} item(ns)` : ""}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
