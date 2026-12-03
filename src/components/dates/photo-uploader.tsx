"use client";

import * as React from "react";
import Image from "next/image";
import { ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { discardDraftPhoto, uploadDraftPhoto } from "@/actions/photos";
import { PHOTO_LIMITS } from "@/lib/constants";
import { PHOTO_ACCEPT } from "@/lib/media/config";
import {
  PHOTO_OPTIMIZATION_NOTICE, preparePhotoUpload, reportPhotoUpload,
} from "@/lib/media/photo-upload";

export interface UploadedPhoto {
  path: string;
  previewUrl: string;
  name: string;
  thumbPath?: string | null;
  hash?: string | null;
  originalBytes?: number;
  width?: number;
  height?: number;
  /** Arquivo já existente no espaço (reaproveitado): nunca é descartado. */
  deduplicated?: boolean;
}

export function PhotoUploader({
  value,
  onChange,
}: {
  value: UploadedPhoto[];
  onChange: (v: UploadedPhoto[]) => void;
}) {
  const [phase, setPhase] = React.useState<"idle" | "optimizing" | "uploading">(
    "idle",
  );
  const busy = phase !== "idle";
  const inputRef = React.useRef<HTMLInputElement>(null);
  // objectURLs de preview criados aqui: revogados ao remover a foto e no unmount
  // (nunca enquanto ainda estão na tela).
  const previewUrls = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    const urls = previewUrls.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setPhase("uploading");
    try {
      const available = PHOTO_LIMITS.MAX_PER_DATE - value.length;
      const queue = Array.from(files).slice(0, available);
      if (files.length > available) {
        toast.warning(
          `Você pode enviar até ${PHOTO_LIMITS.MAX_PER_DATE} fotos por encontro.`,
        );
      }

      const added: UploadedPhoto[] = [];
      for (const file of queue) {
        // Cada foto é isolada: uma falha (ou timeout) não interrompe a fila.
        try {
          // Toda foto é otimizada no navegador (principal + miniatura).
          setPhase("optimizing");
          const prepared = await preparePhotoUpload(file);
          if (!prepared.ok) {
            toast.error(`${file.name}: ${prepared.error}`);
            continue;
          }
          setPhase("uploading");

          const res = await uploadDraftPhoto(prepared.formData);
          if (!res.ok) {
            toast.error(`${file.name}: ${res.error}`);
            continue;
          }
          const { photo } = prepared;
          if (value.some((p) => p.path === res.data.path) || added.some((p) => p.path === res.data.path)) {
            toast.info(`${file.name}: essa foto já foi adicionada.`);
            continue;
          }
          reportPhotoUpload(photo, res.data.deduplicated);
          const previewUrl = URL.createObjectURL(photo.thumb);
          previewUrls.current.add(previewUrl);
          added.push({
            path: res.data.path, previewUrl, name: file.name,
            thumbPath: res.data.thumbPath, hash: photo.hash,
            originalBytes: photo.originalBytes, width: photo.width, height: photo.height,
            deduplicated: res.data.deduplicated,
          });
        } catch {
          toast.error(`${file.name}: não foi possível enviar essa foto.`);
        } finally {
          setPhase("uploading");
        }
      }

      if (added.length > 0) {
        onChange([...value, ...added]);
      }
    } finally {
      setPhase("idle");
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function remove(path: string) {
    const target = value.find((p) => p.path === path);
    onChange(value.filter((p) => p.path !== path));
    // Só depois de sair da lista: a URL não está mais sendo exibida.
    if (target && previewUrls.current.delete(target.previewUrl)) {
      URL.revokeObjectURL(target.previewUrl);
    }
    // Rascunho próprio que não virou memória: libera o espaço. Fotos
    // reaproveitadas de outras memórias nunca são apagadas.
    if (target && !target.deduplicated) {
      void discardDraftPhoto({ path: target.path, thumbPath: target.thumbPath });
    }
  }

  const canAddMore = value.length < PHOTO_LIMITS.MAX_PER_DATE;

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
        {value.map((p) => (
          <div
            key={p.path}
            className="relative aspect-square overflow-hidden rounded-lg border"
          >
            <Image
              src={p.previewUrl}
              alt={p.name}
              fill
              sizes="120px"
              unoptimized
              className="object-cover"
            />
            <button
              type="button"
              onClick={() => remove(p.path)}
              className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white opacity-90 hover:opacity-100"
              aria-label="Remover"
            >
              <X className="size-3" />
            </button>
          </div>
        ))}

        {canAddMore && (
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-border bg-muted/40 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <ImagePlus className="size-5" />
            )}
            <span className="text-xs">
              {phase === "optimizing"
                ? "Otimizando…"
                : phase === "uploading"
                  ? "Enviando…"
                  : "Adicionar"}
            </span>
          </button>
        )}
      </div>

      {phase === "optimizing" && (
        <p
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
          aria-live="polite"
        >
          <Loader2 className="size-3 animate-spin" />
          Otimizando foto…
        </p>
      )}

      <p className="text-xs text-muted-foreground">
        {value.length}/{PHOTO_LIMITS.MAX_PER_DATE} fotos · jpg, png, webp, heic ·{" "}
        {PHOTO_OPTIMIZATION_NOTICE}
      </p>
    </div>
  );
}
