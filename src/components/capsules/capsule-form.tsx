"use client";

import { useMemo, useState, useTransition } from "react";
import { useUnsavedChanges } from "@/lib/hooks/use-unsaved-changes";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createCapsule, updateCapsule } from "@/actions/capsules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  MODE_DESCRIPTION, MODE_LABEL, openDateSuggestions, type CapsuleMode,
} from "@/lib/capsules/model";
import { encounterLocalDay } from "@/lib/calendar";
import { formatDayLong } from "@/lib/format";
import { cn } from "@/lib/utils";

const TZ_OFFSET = "-03:00"; // fuso do app (America/Belem, sem horário de verão)

function localTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/Belem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(iso));
}

export interface CapsuleFormInitial {
  id: string;
  title: string;
  description: string | null;
  mode: CapsuleMode;
  opensAt: string;
  secret: boolean;
  notifyDaysBefore: number;
  notifyOnContribution: boolean;
  hasOthersContributions: boolean;
}

export function CapsuleForm({ today, nextAnniversary, partners, initial }: {
  today: string;
  nextAnniversary: string | null;
  partners: { userId: string; name: string }[];
  initial?: CapsuleFormInitial;
}) {
  const router = useRouter();
  const editing = !!initial;
  const [pending, start] = useTransition();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [mode, setMode] = useState<CapsuleMode>(initial?.mode ?? (partners.length ? "together" : "self"));
  const [recipientId, setRecipientId] = useState(partners[0]?.userId ?? "");
  const [day, setDay] = useState(initial ? encounterLocalDay(initial.opensAt) : "");
  const [time, setTime] = useState(initial ? localTime(initial.opensAt) : "09:00");
  const [secret, setSecret] = useState(initial?.secret ?? true);
  const [notifyDays, setNotifyDays] = useState(initial?.notifyDaysBefore ?? 7);
  const [notifyContrib, setNotifyContrib] = useState(initial?.notifyOnContribution ?? true);
  // Ao criar: avisa antes de sair com título, descrição ou data já preenchidos.
  useUnsavedChanges(!editing && !pending && !!(title.trim() || description.trim() || day));

  const suggestions = useMemo(() => openDateSuggestions(today, nextAnniversary), [today, nextAnniversary]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!day) {
      toast.error("Escolha a data de abertura.");
      return;
    }
    const opensAt = new Date(`${day}T${time || "09:00"}:00${TZ_OFFSET}`).toISOString();
    start(async () => {
      if (editing) {
        const res = await updateCapsule({
          id: initial!.id, title, description, opensAt,
          notifyDaysBefore: notifyDays, notifyOnContribution: notifyContrib,
          ...(initial!.mode === "together" ? { secret } : {}),
        });
        if (!res.ok) { toast.error(res.error); return; }
        toast.success("Cápsula atualizada.");
        router.refresh();
        return;
      }
      const res = await createCapsule({
        title, description, mode, opensAt,
        recipientId: mode === "partner" ? recipientId : null,
        secret, notifyDaysBefore: notifyDays, notifyOnContribution: notifyContrib,
      });
      if (!res.ok) { toast.error(res.error); return; }
      toast.success(mode === "together" ? "Cápsula criada. A outra pessoa foi convidada a contribuir." : "Cápsula criada. Agora adicione o conteúdo.");
      router.push(`/capsules/${res.data.id}`);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      {!editing && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium mb-2">Para quem é</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {(["self", "partner", "together"] as const).map((m) => {
              const disabled = m !== "self" && partners.length === 0;
              return (
                <label key={m} className={cn(
                  "cursor-pointer rounded-2xl border p-4 transition",
                  mode === m ? "border-primary bg-primary/5" : "hover:border-primary/40",
                  disabled && "cursor-not-allowed opacity-50",
                )}>
                  <input type="radio" name="mode" value={m} className="sr-only" checked={mode === m}
                    disabled={disabled} onChange={() => setMode(m)} />
                  <span className="block font-medium text-sm">{MODE_LABEL[m]}</span>
                  <span className="block text-xs text-muted-foreground">{MODE_DESCRIPTION[m]}</span>
                </label>
              );
            })}
          </div>
          {partners.length === 0 && (
            <p className="text-xs text-muted-foreground">Convide alguém para o espaço para preparar surpresas ou cápsulas a dois.</p>
          )}
        </fieldset>
      )}

      {!editing && mode === "partner" && partners.length > 1 && (
        <div className="space-y-2">
          <Label htmlFor="recipient">Destinatário</Label>
          <select id="recipient" value={recipientId} onChange={(e) => setRecipientId(e.target.value)}
            className="w-full rounded-xl border bg-background p-3 text-sm">
            {partners.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
          </select>
        </div>
      )}
      {!editing && mode === "partner" && partners.length === 1 && (
        <p className="text-sm">Destinatário: <strong>{partners[0].name}</strong></p>
      )}

      <div className="space-y-2">
        <Label htmlFor="title">Título</Label>
        <Input id="title" value={title} maxLength={120} required onChange={(e) => setTitle(e.target.value)}
          placeholder="Ex.: Para abrirmos no nosso próximo aniversário" />
        {mode === "partner" && (
          <p className="text-xs text-muted-foreground">O título e a capa aparecem para o destinatário antes da abertura. O conteúdo, não.</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Descrição (opcional)</Label>
        <Textarea id="description" value={description} maxLength={2000} rows={2}
          onChange={(e) => setDescription(e.target.value)} placeholder="Uma pista do que está guardado, se quiser." />
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Quando poderá ser aberta</legend>
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s.id} type="button" onClick={() => setDay(s.date)}
              className={cn("rounded-full border px-3 py-1.5 text-xs transition",
                day === s.date ? "border-primary bg-primary/10 text-primary" : "hover:border-primary/40")}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Input type="date" value={day} min={today} required onChange={(e) => setDay(e.target.value)} aria-label="Data de abertura" />
          <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Horário de abertura" className="w-28" />
        </div>
        {day && (
          <p className="text-xs text-muted-foreground">
            Abre em {formatDayLong(day)}, às {time || "09:00"} (horário de Brasília/Belém). Criada em {formatDayLong(today)}.
          </p>
        )}
      </fieldset>

      {mode === "together" && (
        <fieldset className="space-y-3 rounded-2xl border p-4">
          <legend className="px-1 text-sm font-medium">Participação</legend>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={secret} className="mt-1"
              disabled={editing && initial!.secret && initial!.hasOthersContributions}
              onChange={(e) => setSecret(e.target.checked)} />
            <span>
              <span className="block font-medium">Contribuições secretas</span>
              <span className="block text-xs text-muted-foreground">
                Ninguém vê o que o outro guardou até a abertura. Depois que alguém contribuir, não dá para desligar.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={notifyContrib} className="mt-1" onChange={(e) => setNotifyContrib(e.target.checked)} />
            <span>
              <span className="block font-medium">Avisar sobre novas contribuições</span>
              <span className="block text-xs text-muted-foreground">Só quando as contribuições não são secretas. O aviso nunca mostra o conteúdo.</span>
            </span>
          </label>
        </fieldset>
      )}

      <div className="space-y-2">
        <Label htmlFor="notify">Avisar antes da abertura</Label>
        <select id="notify" value={notifyDays} onChange={(e) => setNotifyDays(Number(e.target.value))}
          className="w-full rounded-xl border bg-background p-3 text-sm">
          <option value={0}>Só quando estiver disponível</option>
          <option value={1}>1 dia antes</option>
          <option value={3}>3 dias antes</option>
          <option value={7}>1 semana antes</option>
          <option value={30}>1 mês antes</option>
        </select>
      </div>

      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending && <Loader2 className="size-4 animate-spin" />}
        {editing ? "Salvar alterações" : "Criar e adicionar conteúdo"}
      </Button>
    </form>
  );
}
