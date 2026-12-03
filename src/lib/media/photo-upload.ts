"use client";

import { trackEvent } from "@/actions/metrics";
import { processPhoto, type ProcessedPhoto } from "./image-pipeline";

export type PreparedPhotoUpload =
  | { ok: true; formData: FormData; photo: ProcessedPhoto }
  | { ok: false; error: string };

/**
 * Otimiza a foto no navegador e monta o FormData esperado por
 * uploadPhoto/uploadDraftPhoto (principal + miniatura + metadados).
 */
export async function preparePhotoUpload(file: File, extra?: Record<string, string>): Promise<PreparedPhotoUpload> {
  const res = await processPhoto(file);
  if (!res.ok) {
    void trackEvent("upload_failed", { kind: "photo", reason: res.reason });
    return { ok: false, error: res.error };
  }
  const { photo } = res;
  const fd = new FormData();
  for (const [k, v] of Object.entries(extra ?? {})) fd.append(k, v);
  fd.append("file", photo.main);
  fd.append("thumb", photo.thumb);
  if (photo.hash) fd.append("hash", photo.hash);
  fd.append("originalBytes", String(photo.originalBytes));
  fd.append("width", String(photo.width));
  fd.append("height", String(photo.height));
  return { ok: true, formData: fd, photo };
}

/** Métrica técnica do envio (só números: nunca nomes, conteúdo ou caminhos). */
export function reportPhotoUpload(photo: ProcessedPhoto, deduplicated: boolean) {
  void trackEvent(deduplicated ? "upload_deduplicated" : "upload_completed", {
    kind: "photo",
    bytes: photo.main.size + photo.thumb.size,
    original_bytes: photo.originalBytes,
    ms: photo.ms,
    width: photo.width,
    height: photo.height,
  });
}

/** Texto curto exibido perto dos seletores de foto. */
export const PHOTO_OPTIMIZATION_NOTICE =
  "As fotos são otimizadas para a web (até 1920 px, sem dados de localização). O arquivo original não é guardado.";
