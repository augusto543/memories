"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { createDate } from "@/actions/dates";
import { uploadDraftPhoto } from "@/actions/photos";
import { trackEvent } from "@/actions/metrics";
import { PHOTO_ACCEPT } from "@/lib/media/config";
import { preparePhotoUpload, reportPhotoUpload } from "@/lib/media/photo-upload";
import type { DraftPhotoMeta } from "@/lib/validations/photo";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDayLong } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Draft {
  title: string;
  note: string;
  day: string;
  photoPath: string | null;
  /** Miniatura e metadados da foto enviada (rascunhos antigos não têm). */
  photoMeta?: DraftPhotoMeta | null;
}

const draftKey = (spaceId: string) => `memories:quick-draft:${spaceId}`;

function loadDraft(spaceId: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(spaceId));
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

/**
 * Cadastro rápido: uma foto, um título ou um pequeno relato bastam. O resto
 * pode ser completado depois na edição completa. O texto fica salvo no
 * aparelho enquanto não é enviado, e a foto já enviada não se perde se a
 * conexão cair.
 */
export function QuickMemory({ spaceId, today, className, variant = "hero" }: {
  spaceId: string;
  today: string;
  className?: string;
  variant?: "hero" | "compact";
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>({ title: "", note: "", day: today, photoPath: null });
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restored, setRestored] = useState(false);
  const [failedFile, setFailedFile] = useState<File | null>(null);

  // Recupera um rascunho não enviado ao abrir.
  useEffect(() => {
    if (!open) return;
    const saved = loadDraft(spaceId);
    if (saved && (saved.title || saved.note || saved.photoPath)) {
      setDraft({ ...saved, day: saved.day || today });
      setRestored(true);
    }
  }, [open, spaceId, today]);

  // Salva o rascunho a cada alteração.
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      try {
        if (draft.title || draft.note || draft.photoPath) {
          window.localStorage.setItem(draftKey(spaceId), JSON.stringify(draft));
        } else {
          window.localStorage.removeItem(draftKey(spaceId));
        }
      } catch {
        /* armazenamento indisponível: segue sem rascunho */
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [draft, open, spaceId]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function upload(file: File) {
    setUploading(true);
    setFailedFile(null);
    try {
      const prepared = await preparePhotoUpload(file);
      if (!prepared.ok) {
        toast.error(prepared.error);
        return;
      }
      const { photo } = prepared;
      setPreview(URL.createObjectURL(photo.main));
      const res = await uploadDraftPhoto(prepared.formData);
      if (!res.ok) {
        setFailedFile(file);
        toast.error(res.error);
        return;
      }
      reportPhotoUpload(photo, res.data.deduplicated);
      setDraft((d) => ({
        ...d,
        photoPath: res.data.path,
        photoMeta: {
          path: res.data.path, thumbPath: res.data.thumbPath, hash: photo.hash,
          originalBytes: photo.originalBytes, width: photo.width, height: photo.height,
        },
      }));
    } catch {
      setFailedFile(file);
      toast.error("A conexão falhou durante o envio da foto. Tente de novo.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const canSave = !!(draft.title.trim() || draft.note.trim() || draft.photoPath) && !uploading && !saving;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      const title = draft.title.trim() || `Momento de ${formatDayLong(draft.day)}`;
      const res = await createDate({
        title: title.slice(0, 120),
        description: draft.note.trim() || undefined,
        happened_at: `${draft.day}T12:00:00-03:00`,
        tags: [],
        photoPaths: draft.photoPath ? [draft.photoPath] : [],
        photoMeta: draft.photoPath && draft.photoMeta?.path === draft.photoPath ? [draft.photoMeta] : [],
      });
      if (!res.ok) {
        toast.error(res.error + " Seu rascunho continua salvo.");
        return;
      }
      try { window.localStorage.removeItem(draftKey(spaceId)); } catch { /* ignore */ }
      void trackEvent("quick_memory_created", { source: "home", items: draft.photoPath ? 1 : 0 });
      setDraft({ title: "", note: "", day: today, photoPath: null });
      setPreview(null);
      setRestored(false);
      setOpen(false);
      toast.success("Memória guardada.", {
        action: { label: "Completar", onClick: () => router.push(`/dates/${res.data.id}/edit`) },
      });
      router.refresh();
    } catch {
      toast.error("Sem conexão no momento. Seu rascunho continua salvo neste aparelho.");
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    try { window.localStorage.removeItem(draftKey(spaceId)); } catch { /* ignore */ }
    setDraft({ title: "", note: "", day: today, photoPath: null });
    setPreview(null);
    setRestored(false);
    setFailedFile(null);
  }

  return (
    <>
      {variant === "hero" ? (
        <button type="button" onClick={() => setOpen(true)}
          className={cn(
            "group flex w-full items-center gap-4 rounded-3xl border border-primary/25 bg-primary/10 p-4 md:p-5 text-left transition",
            "hover:border-primary/45 hover:bg-primary/15 tap-scale",
            className,
          )}>
          <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-glow">
            <Plus className="size-6" />
          </span>
          <span className="min-w-0">
            <span className="block font-display text-2xl leading-tight">Registrar um momento</span>
            <span className="block text-xs text-muted-foreground">Uma foto, um título ou poucas palavras. Complete depois, se quiser.</span>
          </span>
        </button>
      ) : (
        <Button type="button" onClick={() => setOpen(true)} className={className}>
          <Plus className="size-4" /> Registrar momento
        </Button>
      )}

      <Dialog open={open} onOpenChange={(v) => { if (!saving) setOpen(v); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-normal">Novo momento</DialogTitle>
            <DialogDescription>
              Preencha só o que quiser agora. A memória completa (local, tags, nota, mais fotos) pode ser editada depois.
            </DialogDescription>
          </DialogHeader>

          {restored && (
            <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5"><RotateCcw className="size-3.5" /> Rascunho recuperado deste aparelho.</span>
              <button type="button" onClick={discard} className="underline text-muted-foreground">Descartar</button>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <input ref={fileRef} type="file" accept={PHOTO_ACCEPT} className="sr-only"
                aria-label="Escolher foto" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              {draft.photoPath || preview ? (
                <div className="relative overflow-hidden rounded-2xl border bg-muted aspect-[4/3]">
                  {preview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview} alt="Pré-visualização" className="size-full object-cover" />
                  ) : (
                    <div className="flex size-full items-center justify-center text-sm text-muted-foreground">
                      Foto já enviada
                    </div>
                  )}
                  {uploading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-sm gap-2">
                      <Loader2 className="size-4 animate-spin" /> Enviando…
                    </div>
                  )}
                  {!uploading && (
                    <button type="button" aria-label="Remover foto"
                      onClick={() => { setDraft((d) => ({ ...d, photoPath: null, photoMeta: null })); setPreview(null); }}
                      className="absolute right-2 top-2 rounded-full bg-black/50 p-1.5 text-white">
                      <X className="size-4" />
                    </button>
                  )}
                </div>
              ) : (
                <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-6 text-sm text-muted-foreground hover:border-primary/40">
                  {uploading ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-6" />}
                  {uploading ? "Enviando foto…" : "Adicionar uma foto (opcional)"}
                </button>
              )}
              {failedFile && !uploading && (
                <button type="button" onClick={() => upload(failedFile)}
                  className="mt-2 text-xs text-primary underline">Tentar enviar a foto de novo</button>
              )}
            </div>

            <Input value={draft.title} maxLength={120} placeholder="Título (opcional)"
              onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} aria-label="Título" />
            <Textarea value={draft.note} maxLength={1000} rows={3} placeholder="Como foi? Algumas palavras bastam."
              onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} aria-label="Pequeno relato" />
            <label className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">Quando aconteceu</span>
              <Input type="date" value={draft.day} max={today} className="w-auto"
                onChange={(e) => setDraft((d) => ({ ...d, day: e.target.value || today }))} />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2">
            <Link href="/dates/new" className="text-xs text-muted-foreground underline" onClick={() => setOpen(false)}>
              Usar o cadastro completo
            </Link>
            <Button type="button" onClick={save} disabled={!canSave}>
              {saving && <Loader2 className="size-4 animate-spin" />} Guardar memória
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
