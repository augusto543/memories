"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive, ArrowLeft, Camera, Check, Hourglass, Loader2, Lock, PackageOpen, PenLine, Settings2, Sparkles, XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  addCapsuleItem, archiveCapsule, cancelCapsule, capsuleToMemory, openCapsule, sealCapsule,
  setCapsuleCover, setCapsuleFeeling, withdrawMyContributions,
} from "@/actions/capsules";
import { prepareImageForUpload } from "@/lib/images/prepare-image";
import { PHOTO_ACCEPT } from "@/lib/media/config";
import { useServerClock, countdownTo } from "@/lib/hooks/use-server-clock";
import { capsuleStage, keptFor, MODE_LABEL, STAGE_LABEL } from "@/lib/capsules/model";
import { formatDateTime, formatDayLong } from "@/lib/format";
import { encounterLocalDay } from "@/lib/calendar";
import type { CapsuleDetail } from "@/lib/queries/capsules";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { CapsuleItems } from "./capsule-items";
import { KindBadges } from "./capsule-card";
import { MediaUploader } from "./media-uploader";
import { CapsuleForm } from "./capsule-form";
import { cn } from "@/lib/utils";

export function CapsuleDetailView({ data, today, nextAnniversary }: {
  data: CapsuleDetail;
  today: string;
  nextAnniversary: string | null;
}) {
  const { capsule, space } = data;
  const now = useServerClock(data.serverNow, 1000);
  const myOpening = data.openings.find((o) => o.userId === space.viewerId);
  const stage = capsuleStage({ status: capsule.status, opens_at: capsule.opensAt, notify_days_before: capsule.notifyDaysBefore }, now, !!myOpening);
  const names = useMemo(() => new Map(data.members.map((m) => [m.userId, m.name.split(" ")[0]])), [data.members]);
  const author = names.get(capsule.createdBy) ?? "Alguém";

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <Link href="/capsules" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Cápsulas do tempo
      </Link>

      {(stage === "draft" || stage === "collecting") && (
        <Preparing data={data} names={names} today={today} nextAnniversary={nextAnniversary} />
      )}
      {(stage === "sealed" || stage === "soon") && <Sealed data={data} names={names} now={now} author={author} />}
      {stage === "ready" && <Opening data={data} author={author} />}
      {(stage === "opened" || stage === "archived") && <Opened data={data} names={names} author={author} />}
      {stage === "cancelled" && <Cancelled data={data} names={names} />}
    </div>
  );
}

/* ------------------------------------------------------------------------ */

function Envelope({ data, children, dim }: { data: CapsuleDetail; children: React.ReactNode; dim?: boolean }) {
  const c = data.capsule;
  return (
    <section className="relative isolate overflow-hidden rounded-[2rem] border min-h-[16rem] flex flex-col justify-end">
      {c.coverUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={c.coverUrl} alt="" className={cn("absolute inset-0 -z-20 size-full object-cover", dim && "blur-sm scale-105")} />
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/45 to-black/15" />
        </>
      ) : (
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(120%_90%_at_100%_0%,hsl(var(--primary)/0.28),transparent_60%),radial-gradient(90%_80%_at_0%_100%,hsl(var(--mood-longing)/0.2),transparent_60%)] bg-card" />
      )}
      <div className={cn("p-6 md:p-8 space-y-3", c.coverUrl && "text-white")}>{children}</div>
    </section>
  );
}

function Participants({ data, names }: { data: CapsuleDetail; names: Map<string, string> }) {
  const c = data.capsule;
  const people = c.mode === "partner"
    ? `De ${names.get(c.createdBy) ?? "alguém"} para ${names.get(c.recipientId ?? "") ?? "alguém"}`
    : c.mode === "self" ? `De ${names.get(c.createdBy) ?? "alguém"} para si`
    : [...new Set([c.createdBy, ...c.contributors])].map((id) => names.get(id) ?? "Alguém").join(" & ");
  return <span>{people}</span>;
}

/* ---------------------------- Em preparação ------------------------------- */

function Preparing({ data, names, today, nextAnniversary }: {
  data: CapsuleDetail;
  names: Map<string, string>;
  today: string;
  nextAnniversary: string | null;
}) {
  const router = useRouter();
  const c = data.capsule;
  const viewer = data.space.viewerId;
  const isAuthor = c.isAuthor;
  const [tab, setTab] = useState<"write" | "media" | "memory">("write");
  const [kind, setKind] = useState<"letter" | "text">("letter");
  const [text, setText] = useState("");
  const [memoryId, setMemoryId] = useState("");
  const [sealOpen, setSealOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pending, start] = useTransition();
  const coverRef = useRef<HTMLInputElement>(null);
  const [coverBusy, setCoverBusy] = useState(false);

  const mine = data.items.filter((i) => i.authorId === viewer);
  const visibleOthers = data.items.filter((i) => i.authorId !== viewer);
  const secretOthers = c.kinds.length
    ? c.contributors.filter((id) => id !== viewer && !visibleOthers.some((i) => i.authorId === id))
    : [];
  const totalItems = c.kinds.reduce((s, k) => s + k.count, 0);

  function addText() {
    start(async () => {
      const res = await addCapsuleItem({ capsuleId: c.id, kind, body: text });
      if (!res.ok) { toast.error(res.error); return; }
      setText("");
      toast.success(kind === "letter" ? "Carta guardada." : "Texto guardado.");
      router.refresh();
    });
  }
  function addMemory() {
    if (!memoryId) return;
    start(async () => {
      const res = await addCapsuleItem({ capsuleId: c.id, kind: "memory", dateId: memoryId });
      if (!res.ok) { toast.error(res.error); return; }
      setMemoryId("");
      toast.success("Memória adicionada.");
      router.refresh();
    });
  }
  async function onCover(file?: File) {
    if (!file) return;
    setCoverBusy(true);
    try {
      const prepared = await prepareImageForUpload(file);
      if (!prepared.ok) { toast.error(prepared.error); return; }
      const fd = new FormData();
      fd.set("capsuleId", c.id);
      fd.set("file", prepared.file);
      const res = await setCapsuleCover(fd);
      if (!res.ok) toast.error(res.error); else router.refresh();
    } finally {
      setCoverBusy(false);
      if (coverRef.current) coverRef.current.value = "";
    }
  }
  function seal() {
    start(async () => {
      const res = await sealCapsule({ capsuleId: c.id });
      if (!res.ok) { toast.error(res.error); return; }
      setSealOpen(false);
      toast.success("Cápsula selada. Agora é esperar.");
      router.refresh();
    });
  }
  function cancel() {
    start(async () => {
      const res = isAuthor ? await cancelCapsule({ capsuleId: c.id }) : await withdrawMyContributions({ capsuleId: c.id });
      if (!res.ok) { toast.error(res.error); return; }
      setConfirmCancel(false);
      toast.success(isAuthor ? "Cápsula cancelada." : "Suas contribuições foram retiradas.");
      router.refresh();
    });
  }

  return (
    <>
      <Envelope data={data}>
        <p className={cn("text-[11px] uppercase tracking-[0.18em]", c.coverUrl ? "text-white/80" : "text-primary")}>
          {STAGE_LABEL[c.status === "collecting" ? "collecting" : "draft"]} · {MODE_LABEL[c.mode]}
        </p>
        <h1 className="font-display text-4xl md:text-5xl leading-tight break-words">{c.title}</h1>
        {c.description && <p className="text-sm opacity-85 whitespace-pre-wrap">{c.description}</p>}
        <p className="text-xs opacity-80">
          Abre em {formatDateTime(c.opensAt)} · <Participants data={data} names={names} />
        </p>
        {isAuthor && data.space.canWrite && (
          <div className="flex flex-wrap gap-2 pt-1">
            <input ref={coverRef} type="file" accept={PHOTO_ACCEPT} className="sr-only"
              aria-label="Escolher capa" onChange={(e) => onCover(e.target.files?.[0])} />
            <Button type="button" size="sm" variant="secondary" disabled={coverBusy} onClick={() => coverRef.current?.click()}>
              {coverBusy ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />} {c.coverUrl ? "Trocar capa" : "Capa"}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="size-4" /> Configurações
            </Button>
          </div>
        )}
      </Envelope>

      {data.canContribute ? (
        <section className="space-y-4 rounded-3xl border bg-card p-5 md:p-6">
          <h2 className="font-display text-2xl">Adicionar à cápsula</h2>
          <div role="tablist" className="inline-flex rounded-full border p-1 text-sm">
            {([["write", "Escrever"], ["media", "Fotos, vídeos e áudios"], ["memory", "Memória"]] as const).map(([k, label]) => (
              <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
                className={cn("rounded-full px-3 py-1.5 transition", tab === k ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
                {label}
              </button>
            ))}
          </div>
          {tab === "write" && (
            <div className="space-y-3">
              <div className="flex gap-3 text-sm">
                <label className="flex items-center gap-1.5"><input type="radio" checked={kind === "letter"} onChange={() => setKind("letter")} /> Carta</label>
                <label className="flex items-center gap-1.5"><input type="radio" checked={kind === "text"} onChange={() => setKind("text")} /> Texto curto</label>
              </div>
              <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={kind === "letter" ? 10 : 4} maxLength={20000}
                className={kind === "letter" ? "font-display text-lg leading-relaxed" : undefined}
                placeholder={kind === "letter" ? "Querido futuro…" : "Um pensamento, uma promessa, uma lista…"} />
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{text.length.toLocaleString("pt-BR")}/20.000</span>
                <Button type="button" onClick={addText} disabled={pending || !text.trim()}>
                  {pending && <Loader2 className="size-4 animate-spin" />} Guardar
                </Button>
              </div>
            </div>
          )}
          {tab === "media" && <MediaUploader capsuleId={c.id} />}
          {tab === "memory" && (
            <div className="space-y-3">
              {data.memories.length === 0 ? (
                <p className="text-sm text-muted-foreground">Ainda não há memórias neste espaço.</p>
              ) : (
                <>
                  <select value={memoryId} onChange={(e) => setMemoryId(e.target.value)}
                    className="w-full rounded-xl border bg-background p-3 text-sm" aria-label="Escolher memória">
                    <option value="">Escolha uma memória do espaço…</option>
                    {data.memories.map((m) => (
                      <option key={m.id} value={m.id}>{m.title} · {formatDayLong(encounterLocalDay(m.happenedAt))}</option>
                    ))}
                  </select>
                  <Button type="button" onClick={addMemory} disabled={pending || !memoryId}>Adicionar referência</Button>
                </>
              )}
            </div>
          )}
        </section>
      ) : (
        <p className="rounded-2xl border p-4 text-sm text-muted-foreground">
          {data.space.canWrite ? "Só quem criou esta cápsula pode adicionar conteúdo." : "Espaço arquivado: esta cápsula ficou congelada."}
        </p>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-2xl">O que já está guardado</h2>
        {mine.length === 0 && visibleOthers.length === 0 && secretOthers.length === 0 && (
          <p className="text-sm text-muted-foreground">Nada ainda. Comece por uma carta.</p>
        )}
        <CapsuleItems capsuleId={c.id} items={[...mine, ...visibleOthers]} names={names} viewerId={viewer}
          editable={data.canContribute} opened={false} />
        {secretOthers.map((id) => (
          <p key={id} className="flex items-center gap-2 rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
            <Lock className="size-4" /> {names.get(id) ?? "Alguém"} guardou contribuições em segredo. Você verá na abertura.
          </p>
        ))}
      </section>

      <section className="flex flex-col gap-3 rounded-3xl border bg-card p-5 md:flex-row md:items-center md:justify-between">
        {isAuthor ? (
          <>
            <div className="text-sm">
              <p className="font-medium">Pronta para guardar?</p>
              <p className="text-xs text-muted-foreground">{totalItems} {totalItems === 1 ? "item" : "itens"} na cápsula.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" onClick={() => setConfirmCancel(true)}>Cancelar cápsula</Button>
              <Button type="button" onClick={() => setSealOpen(true)} disabled={!data.space.canWrite || totalItems === 0}>
                <Lock className="size-4" /> Selar cápsula
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Quem criou a cápsula decide quando selar.</p>
            {mine.length > 0 && <Button type="button" variant="ghost" onClick={() => setConfirmCancel(true)}>Retirar minhas contribuições</Button>}
          </>
        )}
      </section>

      <Dialog open={sealOpen} onOpenChange={setSealOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Selar a cápsula?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Depois de selada:</p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>ninguém adiciona, edita ou troca conteúdo, nem a data de abertura ({formatDateTime(c.opensAt)});</li>
                  <li>nem você consegue ver o conteúdo antes da data. O servidor guarda a chave;</li>
                  {c.mode !== "self" && <li>a outra pessoa recebe um aviso, sem nenhum conteúdo revelado;</li>}
                  <li>por privacidade, cada pessoa ainda pode retirar o que ela mesma guardou, e você pode cancelar a cápsula.</li>
                </ul>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setSealOpen(false)}>Voltar</Button>
            <Button type="button" onClick={seal} disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />} Selar agora
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmCancel open={confirmCancel} onOpenChange={setConfirmCancel} isAuthor={isAuthor} pending={pending} onConfirm={cancel} />

      {isAuthor && (
        <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader><DialogTitle>Configurações da cápsula</DialogTitle></DialogHeader>
            <CapsuleForm today={today} nextAnniversary={nextAnniversary} partners={[]}
              initial={{
                id: c.id, title: c.title, description: c.description, mode: c.mode, opensAt: c.opensAt,
                secret: c.secret, notifyDaysBefore: c.notifyDaysBefore, notifyOnContribution: c.notifyOnContribution,
                hasOthersContributions: c.contributors.some((id) => id !== viewer),
              }} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function ConfirmCancel({ open, onOpenChange, isAuthor, pending, onConfirm }: {
  open: boolean; onOpenChange: (v: boolean) => void; isAuthor: boolean; pending: boolean; onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isAuthor ? "Cancelar a cápsula?" : "Retirar suas contribuições?"}</DialogTitle>
          <DialogDescription>
            {isAuthor
              ? "Ela nunca será aberta. O conteúdo das outras pessoas continua ilegível para você, e cada um continua vendo só o que guardou. Não dá para desfazer."
              : "Tudo o que você guardou nesta cápsula será retirado e os arquivos apagados. Ninguém verá esse conteúdo na abertura. Não dá para desfazer."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Voltar</Button>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending && <Loader2 className="size-4 animate-spin" />} {isAuthor ? "Cancelar cápsula" : "Retirar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------- Selada ----------------------------------- */

function Sealed({ data, names, now, author }: { data: CapsuleDetail; names: Map<string, string>; now: number; author: string }) {
  const router = useRouter();
  const c = data.capsule;
  const cd = countdownTo(new Date(c.opensAt).getTime(), now);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const contributed = c.contributors.includes(data.space.viewerId);
  const surprise = c.isRecipient;

  function act() {
    start(async () => {
      const res = c.isAuthor ? await cancelCapsule({ capsuleId: c.id }) : await withdrawMyContributions({ capsuleId: c.id });
      if (!res.ok) { toast.error(res.error); return; }
      setConfirm(false);
      router.refresh();
    });
  }

  return (
    <>
      <Envelope data={data} dim>
        <p className={cn("inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em]", c.coverUrl ? "text-white/80" : "text-primary")}>
          <Lock className="size-3.5" /> Selada · {MODE_LABEL[c.mode]}
        </p>
        <h1 className="font-display text-4xl md:text-5xl leading-tight break-words">
          {surprise ? `Uma surpresa de ${author}` : c.title}
        </h1>
        {surprise && <p className="text-sm opacity-85">“{c.title}”</p>}
        <div className="flex flex-wrap items-end gap-x-5 gap-y-2 pt-2 font-display tabular-nums" aria-label="Tempo até a abertura">
          {[[cd.days, "dias"], [cd.hours, "horas"], [cd.minutes, "min"], [cd.seconds, "seg"]].map(([v, l]) => (
            <span key={l as string} className="flex items-baseline gap-1">
              <span className="text-5xl md:text-6xl leading-none">{String(v).padStart(l === "dias" ? 1 : 2, "0")}</span>
              <span className="text-xs uppercase tracking-widest opacity-70">{l}</span>
            </span>
          ))}
        </div>
        <p className="text-xs opacity-80">
          Abre em {formatDateTime(c.opensAt)} · selada em {c.sealedAt ? formatDayLong(encounterLocalDay(c.sealedAt)) : "—"} · <Participants data={data} names={names} />
        </p>
        <KindBadges kinds={c.kinds} light={!!c.coverUrl} />
      </Envelope>

      <p className="flex items-start gap-2 rounded-2xl border p-4 text-sm text-muted-foreground">
        <Hourglass className="mt-0.5 size-4 shrink-0 text-primary" />
        O conteúdo está protegido pelo servidor até a data de abertura. Nem quem guardou consegue ver antes, e mudar o relógio do aparelho não abre a cápsula.
      </p>

      {(c.isAuthor || contributed) && (
        <div className="text-right">
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm(true)}>
            {c.isAuthor ? "Cancelar cápsula" : "Retirar minhas contribuições"}
          </Button>
        </div>
      )}
      <ConfirmCancel open={confirm} onOpenChange={setConfirm} isAuthor={c.isAuthor} pending={pending} onConfirm={act} />
    </>
  );
}

/* ------------------------------- Abertura --------------------------------- */

function Opening({ data, author }: { data: CapsuleDetail; author: string }) {
  const router = useRouter();
  const c = data.capsule;
  const [phase, setPhase] = useState<"idle" | "opening" | "done">("idle");

  async function open() {
    setPhase("opening");
    const res = await openCapsule({ capsuleId: c.id });
    if (!res.ok) {
      toast.error(res.error);
      setPhase("idle");
      return;
    }
    window.setTimeout(() => {
      setPhase("done");
      router.refresh();
    }, 1600);
  }

  return (
    <section className="relative flex min-h-[70dvh] flex-col items-center justify-center gap-8 text-center">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(50%_40%_at_50%_45%,hsl(var(--primary)/0.25),transparent_70%)]" />
      <motion.div
        animate={phase === "opening" ? { scale: [1, 1.08, 0.9], rotate: [0, -2, 2, 0], opacity: [1, 1, 0] } : { y: [0, -8, 0] }}
        transition={phase === "opening" ? { duration: 1.5, ease: [0.22, 1, 0.36, 1] } : { duration: 4, repeat: Infinity, ease: "easeInOut" }}
        className="relative inline-flex size-36 items-center justify-center rounded-[2.5rem] bg-primary text-primary-foreground shadow-glow-lg"
      >
        <PackageOpen className="size-16" />
        <AnimatePresence>
          {phase === "opening" && (
            <motion.span initial={{ scale: 0, opacity: 0.8 }} animate={{ scale: 4, opacity: 0 }} transition={{ duration: 1.4 }}
              className="absolute inset-0 rounded-full bg-primary/40" />
          )}
        </AnimatePresence>
      </motion.div>
      <div className="space-y-2">
        <p className="text-[11px] uppercase tracking-[0.2em] text-primary">Chegou o dia</p>
        <h1 className="font-display text-4xl md:text-6xl">{c.isRecipient ? `Uma surpresa de ${author}` : c.title}</h1>
        <p className="text-sm text-muted-foreground">
          Guardada em {formatDayLong(encounterLocalDay(c.sealedAt ?? c.createdAt))}. Esperou {keptFor(c.sealedAt ?? c.createdAt, c.opensAt)} por este momento.
        </p>
      </div>
      <Button type="button" size="lg" onClick={open} disabled={phase !== "idle"} className="rounded-full px-8 shadow-glow">
        {phase === "opening" ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {phase === "opening" ? "Abrindo…" : "Abrir a cápsula"}
      </Button>
    </section>
  );
}

/* -------------------------------- Aberta ---------------------------------- */

function Opened({ data, names, author }: { data: CapsuleDetail; names: Map<string, string>; author: string }) {
  const router = useRouter();
  const c = data.capsule;
  const viewer = data.space.viewerId;
  const myOpening = data.openings.find((o) => o.userId === viewer);
  const [feeling, setFeeling] = useState(myOpening?.feeling ?? "");
  const [editingFeeling, setEditingFeeling] = useState(!myOpening?.feeling);
  const [memOpen, setMemOpen] = useState(false);
  const usable = data.items.filter((i) => i.kind !== "memory" && (i.authorId === viewer || i.allowMemoryUse));
  const [selected, setSelected] = useState<Set<string>>(() => new Set(usable.map((i) => i.id)));
  const [pending, start] = useTransition();

  function saveFeeling() {
    start(async () => {
      const res = await setCapsuleFeeling({ capsuleId: c.id, feeling });
      if (!res.ok) { toast.error(res.error); return; }
      setEditingFeeling(false);
      router.refresh();
    });
  }
  function toMemory() {
    start(async () => {
      const res = await capsuleToMemory({ capsuleId: c.id, itemIds: [...selected] });
      if (!res.ok) { toast.error(res.error); return; }
      setMemOpen(false);
      toast.success(res.data.skipped ? `Memória criada. ${res.data.skipped} item(ns) continuam só na cápsula.` : "Memória criada.");
      router.push(`/dates/${res.data.dateId}`);
    });
  }
  function archive() {
    start(async () => {
      const res = await archiveCapsule({ capsuleId: c.id });
      if (!res.ok) toast.error(res.error); else { toast.success("Cápsula arquivada."); router.refresh(); }
    });
  }

  return (
    <>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}>
        <Envelope data={data}>
          <p className={cn("text-[11px] uppercase tracking-[0.18em]", c.coverUrl ? "text-white/80" : "text-primary")}>
            Bem-vindos ao futuro
          </p>
          <h1 className="font-display text-4xl md:text-5xl leading-tight break-words">{c.title}</h1>
          <p className="text-sm opacity-85">
            Criada em {formatDayLong(encounterLocalDay(c.createdAt))}
            {c.mode === "partner" ? ` por ${author}` : ""}. Ficou guardada por {keptFor(c.sealedAt ?? c.createdAt, c.opensAt)}.
          </p>
          {c.description && <p className="text-sm opacity-80 whitespace-pre-wrap">{c.description}</p>}
        </Envelope>
      </motion.div>

      <section className="space-y-4">
        {data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">O conteúdo desta cápsula foi retirado pelos autores.</p>
        ) : (
          <CapsuleItems capsuleId={c.id} items={data.items} names={names} viewerId={viewer} editable={false} opened />
        )}
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <h2 className="font-display text-2xl">Como foi abrir</h2>
        {data.openings.filter((o) => o.userId !== viewer && o.feeling).map((o) => (
          <blockquote key={o.userId} className="border-l-2 border-primary/50 pl-3 text-sm">
            <p className="whitespace-pre-wrap">{o.feeling}</p>
            <footer className="text-xs text-muted-foreground">— {names.get(o.userId) ?? "Alguém"}</footer>
          </blockquote>
        ))}
        {myOpening && (editingFeeling ? (
          <div className="space-y-2">
            <Textarea value={feeling} onChange={(e) => setFeeling(e.target.value)} rows={3} maxLength={1000}
              placeholder="O que você sentiu ao abrir?" />
            <Button type="button" size="sm" onClick={saveFeeling} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Guardar
            </Button>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-2 text-sm">
            <p className="whitespace-pre-wrap">{myOpening.feeling}</p>
            <Button type="button" size="icon" variant="ghost" aria-label="Editar" onClick={() => setEditingFeeling(true)}>
              <PenLine className="size-4" />
            </Button>
          </div>
        ))}
      </section>

      <section className="flex flex-wrap justify-end gap-2">
        {c.status === "opened" && (
          <Button type="button" variant="ghost" onClick={archive} disabled={pending}><Archive className="size-4" /> Arquivar</Button>
        )}
        {data.space.canWrite && usable.length > 0 && (
          <Button type="button" onClick={() => setMemOpen(true)}><Sparkles className="size-4" /> Transformar em memória</Button>
        )}
      </section>
      {data.items.some((i) => i.authorId !== viewer && !i.allowMemoryUse && i.kind !== "memory") && (
        <p className="text-right text-xs text-muted-foreground">
          Itens de outras pessoas só entram numa memória quando o autor marcar “pode virar memória”.
        </p>
      )}

      <Dialog open={memOpen} onOpenChange={setMemOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Transformar em memória</DialogTitle>
            <DialogDescription>
              Uma nova memória será criada no espaço com os itens escolhidos. Textos entram na descrição com o nome do autor; fotos são copiadas. Vídeos e áudios continuam só na cápsula.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-2">
            {usable.map((i) => (
              <li key={i.id}>
                <label className="flex items-center gap-3 rounded-xl border p-3 text-sm">
                  <input type="checkbox" checked={selected.has(i.id)} onChange={(e) => setSelected((s) => {
                    const n = new Set(s);
                    if (e.target.checked) n.add(i.id); else n.delete(i.id);
                    return n;
                  })} />
                  <span className="min-w-0 flex-1 truncate">
                    {i.kind === "photo" ? "Foto" : i.kind === "video" ? "Vídeo" : i.kind === "audio" ? "Áudio" : (i.body ?? "").slice(0, 60)}
                  </span>
                  <span className="text-xs text-muted-foreground">{names.get(i.authorId) ?? "Alguém"}</span>
                </label>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setMemOpen(false)}>Cancelar</Button>
            <Button type="button" onClick={toMemory} disabled={pending || selected.size === 0}>
              {pending && <Loader2 className="size-4 animate-spin" />} Criar memória
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ------------------------------ Cancelada --------------------------------- */

function Cancelled({ data, names }: { data: CapsuleDetail; names: Map<string, string> }) {
  const router = useRouter();
  const c = data.capsule;
  const mine = data.items.filter((i) => i.authorId === data.space.viewerId);
  const [pending, start] = useTransition();
  return (
    <>
      <Envelope data={data} dim>
        <p className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] opacity-80">
          <XCircle className="size-3.5" /> Cancelada
        </p>
        <h1 className="font-display text-4xl leading-tight break-words">{c.title}</h1>
        <p className="text-xs opacity-80"><Participants data={data} names={names} /></p>
      </Envelope>
      <p className="text-sm text-muted-foreground">
        Esta cápsula não será aberta. Ninguém lê o conteúdo de outra pessoa. Abaixo está só o que você guardou.
      </p>
      <CapsuleItems capsuleId={c.id} items={mine} names={names} viewerId={data.space.viewerId} editable={false} opened={false} />
      {mine.length > 0 && (
        <Button type="button" variant="outline" disabled={pending} onClick={() => start(async () => {
          const res = await withdrawMyContributions({ capsuleId: c.id });
          if (!res.ok) toast.error(res.error); else { toast.success("Seu conteúdo foi apagado."); router.refresh(); }
        })}>
          {pending && <Loader2 className="size-4 animate-spin" />} Apagar o que eu guardei
        </Button>
      )}
    </>
  );
}
