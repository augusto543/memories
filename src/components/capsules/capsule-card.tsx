"use client";

import Link from "next/link";
import { FileText, Film, Hourglass, Image as ImageIcon, Link2, Lock, Mail, Mic, PackageOpen } from "lucide-react";
import { useServerClock, countdownTo } from "@/lib/hooks/use-server-clock";
import { capsuleStage, KIND_LABEL, MODE_LABEL, STAGE_LABEL, type CapsuleItemKind } from "@/lib/capsules/model";
import { formatDateTime } from "@/lib/format";
import type { CapsuleCard as Capsule } from "@/lib/queries/capsules";
import { cn } from "@/lib/utils";

export const KIND_ICON: Record<CapsuleItemKind, React.ComponentType<{ className?: string }>> = {
  text: FileText,
  letter: Mail,
  photo: ImageIcon,
  video: Film,
  audio: Mic,
  memory: Link2,
};

export function KindBadges({ kinds, light }: { kinds: { kind: CapsuleItemKind; count: number }[]; light?: boolean }) {
  if (!kinds.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Conteúdo guardado">
      {kinds.map(({ kind, count }) => {
        const Icon = KIND_ICON[kind];
        return (
          <li key={kind} title={`${count} ${KIND_LABEL[kind].toLowerCase()}`}
            className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]",
              light ? "bg-white/15 text-white" : "bg-muted text-muted-foreground")}>
            <Icon className="size-3" /> {count}
            <span className="sr-only">{KIND_LABEL[kind]}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function CapsuleTile({ capsule, serverNow, names }: {
  capsule: Capsule;
  serverNow: string;
  names: Map<string, string>;
}) {
  const now = useServerClock(serverNow, 1000);
  const stage = capsuleStage(
    { status: capsule.status, opens_at: capsule.opensAt, notify_days_before: capsule.notifyDaysBefore }, now, capsule.openedByMe,
  );
  const cd = countdownTo(new Date(capsule.opensAt).getTime(), now);
  const title = capsule.isRecipient && stage !== "opened" ? "Uma surpresa para você" : capsule.title;
  const people = [...new Set([capsule.createdBy, ...capsule.contributors])].map((id) => names.get(id) ?? "Alguém");
  const waiting = stage === "sealed" || stage === "soon";

  return (
    <Link href={`/capsules/${capsule.id}`}
      className={cn(
        "group relative isolate flex min-h-[13rem] flex-col justify-end overflow-hidden rounded-3xl border bg-card transition hover:border-primary/40",
        stage === "ready" && "border-primary/50 shadow-glow",
        stage === "cancelled" && "opacity-70",
      )}>
      {capsule.coverUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={capsule.coverUrl} alt="" loading="lazy"
            className={cn("absolute inset-0 -z-20 size-full object-cover transition duration-700 group-hover:scale-[1.03]", waiting && "blur-[2px] scale-105")} />
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/40 to-black/10" />
        </>
      ) : (
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(120%_90%_at_100%_0%,hsl(var(--primary)/0.22),transparent_60%),radial-gradient(80%_70%_at_0%_100%,hsl(var(--mood-longing)/0.16),transparent_60%)]" />
      )}

      <div className={cn("p-5 space-y-2", capsule.coverUrl && "text-white")}>
        <div className="flex items-center justify-between gap-2">
          <span className={cn("inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em]",
            capsule.coverUrl ? "text-white/80" : "text-primary")}>
            {stage === "ready" ? <PackageOpen className="size-3.5" /> : waiting ? <Lock className="size-3.5" /> : <Hourglass className="size-3.5" />}
            {STAGE_LABEL[stage]}
          </span>
          <span className={cn("text-[11px]", capsule.coverUrl ? "text-white/70" : "text-muted-foreground")}>
            {MODE_LABEL[capsule.mode]}
          </span>
        </div>
        <h3 className="font-display text-2xl leading-tight break-anywhere">{title}</h3>
        {waiting && (
          <p className="font-display text-xl tabular-nums" aria-label="Tempo até a abertura">
            {cd.days > 0 && <>{cd.days}<span className="text-xs opacity-70"> d </span></>}
            {cd.hours}<span className="text-xs opacity-70"> h </span>
            {String(cd.minutes).padStart(2, "0")}<span className="text-xs opacity-70"> min </span>
            {cd.days === 0 && <>{String(cd.seconds).padStart(2, "0")}<span className="text-xs opacity-70"> s</span></>}
          </p>
        )}
        <p className={cn("text-xs", capsule.coverUrl ? "text-white/70" : "text-muted-foreground")}>
          {stage === "opened" || stage === "archived" ? "Aberta · " : "Abre em "}
          {formatDateTime(capsule.opensAt)}
          {people.length > 0 && ` · ${people.join(" & ")}`}
        </p>
        <KindBadges kinds={capsule.kinds} light={!!capsule.coverUrl} />
      </div>
    </Link>
  );
}
