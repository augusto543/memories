"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Archive, Copy, ImagePlus, Link2, Loader2, LogOut, UserMinus } from "lucide-react";
import { toast } from "sonner";
import {
  archiveSpace,
  createSpaceInvite,
  leaveSpace,
  removeSpaceMember,
  renameSpace,
  revokeSpaceInvite,
  uploadSpaceCover,
} from "@/actions/spaces";
import { prepareImageForUpload } from "@/lib/images/prepare-image";
import { PHOTO_LIMITS } from "@/lib/constants";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { initialsFrom } from "@/lib/utils";
import type { SpaceDetail } from "@/lib/queries/spaces";

const STATUS_LABEL = {
  pending: "aguardando",
  accepted: "aceito",
  revoked: "cancelado",
  expired: "expirado",
} as const;

export function SpaceSettings({ detail }: { detail: SpaceDetail }) {
  const router = useRouter();
  const { space, viewerId, members, invites, coverUrl } = detail;
  const [pending, start] = useTransition();
  const [name, setName] = useState(space.name);
  const [link, setLink] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const canWrite = !space.archivedAt;
  const isOwner = space.role === "owner";
  const active = members.filter((m) => !m.leftAt);
  const former = members.filter((m) => m.leftAt);

  function run(task: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) {
    start(async () => {
      const res = await task();
      if (!res.ok) {
        toast.error(res.error ?? "Algo deu errado.");
        return;
      }
      toast.success(success);
      after?.();
      router.refresh();
    });
  }

  async function onCover(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    let upload: File = file;
    if (file.size > PHOTO_LIMITS.MAX_BYTES) {
      const prepared = await prepareImageForUpload(file);
      if (!prepared.ok) {
        toast.error(prepared.error);
        return;
      }
      upload = prepared.file;
    }
    const fd = new FormData();
    fd.append("spaceId", space.id);
    fd.append("file", upload);
    run(() => uploadSpaceCover(fd), "Capa atualizada!");
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="space-y-8">
      <section className="overflow-hidden rounded-3xl border bg-card">
        <div className="relative h-40 bg-gradient-to-br from-primary/20 via-primary/5 to-transparent">
          {coverUrl && (
            <Image src={coverUrl} alt="" fill unoptimized className="object-cover" />
          )}
          {canWrite && (
            <>
              <input ref={fileRef} type="file" accept={PHOTO_LIMITS.ALLOWED_MIME_TYPES.join(",")} className="sr-only" onChange={onCover} />
              <Button type="button" size="sm" variant="secondary" disabled={pending}
                className="absolute bottom-3 right-3" onClick={() => fileRef.current?.click()}>
                <ImagePlus className="size-4" /> Capa
              </Button>
            </>
          )}
        </div>
        <div className="space-y-3 p-5">
          {canWrite ? (
            <form className="flex gap-2" onSubmit={(e) => {
              e.preventDefault();
              run(() => renameSpace({ id: space.id, name }), "Nome atualizado!");
            }}>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Nome do espaço" />
              <Button type="submit" variant="outline" disabled={pending || !name.trim() || name === space.name}>Salvar</Button>
            </form>
          ) : (
            <h2 className="font-display text-2xl">{space.name}</h2>
          )}
          <p className="text-xs text-muted-foreground">
            {space.archivedAt
              ? "Espaço arquivado: o histórico está preservado e é somente leitura."
              : active.length > 1
                ? "Espaço compartilhado: todas as pessoas veem e editam as memórias daqui."
                : "Espaço individual: só você vê o que está aqui."}
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-2xl">Pessoas</h2>
        <ul className="space-y-2">
          {active.map((m) => (
            <li key={m.userId} className="flex items-center gap-3 rounded-2xl border bg-card p-3">
              <Avatar className="size-9">
                {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt={m.name} />}
                <AvatarFallback>{initialsFrom(m.name)}</AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm font-medium">{m.name}{m.userId === viewerId && " (você)"}</p>
                <p className="text-xs text-muted-foreground">{m.role === "owner" ? "Responsável" : "Participante"}</p>
              </div>
              {isOwner && m.userId !== viewerId && (
                <Button type="button" variant="ghost" size="sm" disabled={pending} className="text-destructive"
                  onClick={() => {
                    if (!window.confirm(`Revogar o acesso de ${m.name}? As memórias criadas continuam no espaço.`)) return;
                    run(() => removeSpaceMember({ spaceId: space.id, userId: m.userId }), "Acesso revogado.");
                  }}>
                  <UserMinus className="size-4" /> Remover
                </Button>
              )}
            </li>
          ))}
        </ul>
        {former.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Já participaram: {former.map((m) => m.name).join(", ")}. As lembranças delas continuam preservadas aqui.
          </p>
        )}
      </section>

      {isOwner && canWrite && !space.isLegacy && (
        <section className="space-y-3 rounded-3xl border border-primary/20 bg-primary/5 p-5">
          <h2 className="font-display text-2xl">Convidar</h2>
          <p className="text-sm text-muted-foreground">
            Quem aceitar o convite passa a ver <strong>todas</strong> as memórias deste espaço — as que já existem e as futuras —
            e pode criar e editar memórias aqui. Seus outros espaços continuam invisíveis para essa pessoa.
          </p>
          {former.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Como este espaço guarda a história de alguém que saiu, só essa pessoa pode voltar por convite. Para uma nova relação, crie um novo espaço.
            </p>
          )}
          {active.length >= 2 ? (
            <p className="text-sm">Este espaço já tem duas pessoas.</p>
          ) : (
            <Button type="button" disabled={pending} onClick={() => start(async () => {
              const res = await createSpaceInvite({ spaceId: space.id });
              if (!res.ok) {
                toast.error(res.error);
                return;
              }
              setLink(window.location.origin + res.data.url);
              router.refresh();
            })}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
              Gerar link de convite
            </Button>
          )}
          {link && (
            <div className="space-y-2">
              <p className="text-sm">Envie este link (válido por 48 horas, uso único):</p>
              <div className="flex gap-2">
                <Input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link de convite" />
                <Button type="button" variant="outline" size="icon" aria-label="Copiar link"
                  onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link copiado!"))}>
                  <Copy className="size-4" />
                </Button>
              </div>
            </div>
          )}
          {invites.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {invites.slice(0, 5).map((inv) => (
                <li key={inv.id} className="flex items-center justify-between gap-2">
                  <span>
                    Convite de {new Date(inv.createdAt).toLocaleDateString("pt-BR")} — {STATUS_LABEL[inv.status]}
                  </span>
                  {inv.status === "pending" && (
                    <button type="button" className="text-destructive underline" disabled={pending}
                      onClick={() => run(() => revokeSpaceInvite({ inviteId: inv.id, spaceId: space.id }), "Convite cancelado.")}>
                      cancelar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-3 border-t pt-6">
        <h2 className="font-display text-2xl">Encerrar</h2>
        <p className="text-sm text-muted-foreground">
          Nada é apagado. Arquivar preserva todo o histórico como somente leitura e impede novos convites —
          use quando um ciclo terminar e crie um novo espaço, que começa vazio.
        </p>
        <div className="flex flex-wrap gap-2">
          {isOwner && canWrite && (
            <Button type="button" variant="outline" disabled={pending} onClick={() => {
              if (!window.confirm("Arquivar este espaço? Ele ficará somente leitura para sempre e não aceitará novos convites.")) return;
              run(() => archiveSpace({ spaceId: space.id }), "Espaço arquivado. O histórico foi preservado.");
            }}>
              <Archive className="size-4" /> Arquivar espaço
            </Button>
          )}
          {active.length > 1 && (
            <Button type="button" variant="ghost" className="text-destructive" disabled={pending} onClick={() => {
              if (!window.confirm("Sair deste espaço? Você perderá o acesso; o que você registrou continua aqui para quem fica.")) return;
              run(() => leaveSpace({ spaceId: space.id }), "Você saiu do espaço.", () => router.push("/spaces"));
            }}>
              <LogOut className="size-4" /> Sair do espaço
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
