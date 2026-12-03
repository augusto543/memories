"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Camera, CalendarHeart, Loader2, PenLine } from "lucide-react";
import { toast } from "sonner";
import { setSpaceStartedOn, uploadSpaceCover } from "@/actions/spaces";
import { prepareImageForUpload } from "@/lib/images/prepare-image";
import { PHOTO_ACCEPT } from "@/lib/media/config";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { durationBetween, formatDuration } from "@/lib/home/time-together";
import { formatDayLong } from "@/lib/format";
import { cn, initialsFrom } from "@/lib/utils";

export interface HeroMember {
  userId: string;
  name: string;
  firstName: string;
  avatarUrl: string | null;
}

export function SpaceHero({
  spaceId, name, coverUrl, members, shared, canWrite, today, greeting, phrase, together, startedOn, viewerFirstName,
}: {
  spaceId: string;
  name: string;
  coverUrl: string | null;
  members: HeroMember[];
  shared: boolean;
  canWrite: boolean;
  today: string;
  greeting: string;
  phrase: string;
  together: { since: string; source: "started_on" | "first_memory" } | null;
  startedOn: string | null;
  viewerFirstName: string;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [dateValue, setDateValue] = useState(startedOn ?? "");
  const [saving, startSaving] = useTransition();

  const duration = together ? durationBetween(together.since, today) : null;
  const names = members.map((m) => m.firstName);

  async function onCover(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const prepared = await prepareImageForUpload(file);
      if (!prepared.ok) {
        toast.error(prepared.error);
        return;
      }
      const fd = new FormData();
      fd.set("spaceId", spaceId);
      fd.set("file", prepared.file);
      const res = await uploadSpaceCover(fd);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Capa atualizada.");
      router.refresh();
    } catch {
      toast.error("Não foi possível enviar a capa. Verifique sua conexão e tente de novo.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function saveDate() {
    startSaving(async () => {
      const res = await setSpaceStartedOn({ spaceId, startedOn: dateValue || null });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setDateOpen(false);
      toast.success(dateValue ? "Data de início guardada." : "Data de início removida.");
      router.refresh();
    });
  }

  return (
    <section aria-label={`Espaço ${name}`} className="relative -mx-4 md:mx-0">
      <div className="relative isolate overflow-hidden md:rounded-[2rem] min-h-[22rem] md:min-h-[26rem] flex flex-col justify-end">
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverUrl} alt="" className="absolute inset-0 -z-20 size-full object-cover" />
        ) : (
          <div aria-hidden className="absolute inset-0 -z-20 bg-[radial-gradient(120%_80%_at_20%_0%,hsl(var(--primary)/0.35),transparent_60%),radial-gradient(90%_70%_at_100%_100%,hsl(var(--mood-calm)/0.25),transparent_60%)] bg-card" />
        )}
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/35 to-black/10" />

        {canWrite && (
          <div className="absolute right-3 top-3 md:right-5 md:top-5">
            <input ref={fileRef} type="file" accept={PHOTO_ACCEPT} className="sr-only"
              onChange={(e) => onCover(e.target.files?.[0])} aria-label="Escolher foto de capa" />
            <Button type="button" size="sm" variant="secondary" disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="rounded-full bg-black/35 text-white backdrop-blur-md hover:bg-black/50 border border-white/15">
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
              <span className="text-xs">{coverUrl ? "Trocar capa" : "Adicionar capa"}</span>
            </Button>
          </div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          className="px-5 pb-7 pt-24 md:px-10 md:pb-10 text-white space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="flex -space-x-2">
              {members.slice(0, 4).map((m) => (
                <Avatar key={m.userId} className="size-10 ring-2 ring-black/40">
                  {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt={m.name} />}
                  <AvatarFallback className="bg-white/20 text-white text-xs">{initialsFrom(m.name)}</AvatarFallback>
                </Avatar>
              ))}
            </div>
            <p className="text-xs uppercase tracking-[0.2em] text-white/75">
              {greeting}, {viewerFirstName}
            </p>
          </div>

          <div className="space-y-1">
            <h1 className="font-display text-4xl md:text-6xl leading-[0.95] tracking-tight break-anywhere">{name}</h1>
            {shared && names.length > 1 && (
              <p className="text-sm text-white/80">{names.join(" & ")}</p>
            )}
          </div>

          {duration && together ? (
            <div className="space-y-0.5">
              <p className="font-display italic text-2xl md:text-3xl text-white">
                {shared && together.source === "started_on" ? "juntos há " : "guardando memórias há "}
                {formatDuration(duration)}
              </p>
              <p className="text-xs text-white/70 flex items-center gap-2 flex-wrap">
                <span>
                  {together.source === "started_on"
                    ? `desde ${formatDayLong(together.since)}`
                    : `desde a primeira memória, em ${formatDayLong(together.since)}`}
                  {" · "}{duration.totalDays.toLocaleString("pt-BR")} dias
                </span>
                {canWrite && shared && (
                  <button type="button" onClick={() => setDateOpen(true)}
                    className="inline-flex items-center gap-1 underline-offset-2 hover:underline text-white/85">
                    <PenLine className="size-3" /> {together.source === "started_on" ? "editar data" : "quando tudo começou?"}
                  </button>
                )}
              </p>
            </div>
          ) : canWrite && shared ? (
            <button type="button" onClick={() => setDateOpen(true)}
              className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-sm backdrop-blur-md hover:bg-white/20">
              <CalendarHeart className="size-4" /> Quando a história de vocês começou?
            </button>
          ) : null}

          <p className={cn("max-w-xl text-sm md:text-base text-white/85 leading-relaxed")}>{phrase}</p>
        </motion.div>
      </div>

      <Dialog open={dateOpen} onOpenChange={setDateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Início do relacionamento</DialogTitle>
            <DialogDescription>
              Usada para contar o tempo juntos e lembrar os aniversários. Todas as pessoas do espaço podem alterar.
            </DialogDescription>
          </DialogHeader>
          <Input type="date" value={dateValue} max={today} onChange={(e) => setDateValue(e.target.value)}
            aria-label="Data de início do relacionamento" />
          <DialogFooter className="gap-2">
            {startedOn && (
              <Button type="button" variant="ghost" disabled={saving} onClick={() => { setDateValue(""); }}>
                Limpar
              </Button>
            )}
            <Button type="button" onClick={saveDate} disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
