import { processPhoto } from "@/lib/media/image-pipeline";

/**
 * Compatibilidade: capas de espaço e de cápsula usam só a foto principal.
 * Toda a lógica (WebP 1920 px, sem EXIF, limites, semáforo, timeouts) vive
 * em src/lib/media/image-pipeline.ts.
 *
 * Client-only.
 */
export type PrepareImageResult =
  | { ok: true; file: File; optimized: boolean }
  | { ok: false; error: string };

export async function prepareImageForUpload(file: File): Promise<PrepareImageResult> {
  const res = await processPhoto(file);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, file: res.photo.main, optimized: res.photo.optimized };
}
