import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { PHOTOS_BUCKET } from "@/lib/supabase/storage";
import { sniff } from "./sniff";

/**
 * Confere pelos primeiros bytes que o arquivo é mesmo a imagem declarada
 * (o tipo enviado pelo navegador pode ser forjado) e devolve as dimensões.
 */
export async function verifyImageBytes(file: File): Promise<
  { ok: true; width: number | null; height: number | null } | { ok: false }
> {
  const head = sniff(new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer()));
  const allowed: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
  if (allowed[head.format] !== file.type) return { ok: false };
  if ((head.width ?? 0) > 16_000 || (head.height ?? 0) > 16_000) return { ok: false };
  return { ok: true, width: head.width, height: head.height };
}

/**
 * Sobe a foto principal e, se houver, a miniatura. Sem miniatura a foto
 * continua válida (as telas usam a principal como reserva).
 */
export async function uploadPhotoPair(
  supabase: Awaited<ReturnType<typeof createClient>>,
  paths: { main: string; thumb: string | null },
  main: File,
  thumb: File | null,
): Promise<{ ok: true; thumb: string | null } | { ok: false }> {
  const { error } = await supabase.storage.from(PHOTOS_BUCKET).upload(paths.main, main, {
    contentType: main.type, upsert: false, cacheControl: "31536000",
  });
  if (error) {
    console.error("[media/uploadPhotoPair] main", error.message);
    return { ok: false };
  }
  if (!thumb || !paths.thumb) return { ok: true, thumb: null };
  const { error: thumbErr } = await supabase.storage.from(PHOTOS_BUCKET).upload(paths.thumb, thumb, {
    contentType: thumb.type, upsert: false, cacheControl: "31536000",
  });
  if (thumbErr) {
    console.error("[media/uploadPhotoPair] thumb", thumbErr.message);
    return { ok: true, thumb: null };
  }
  return { ok: true, thumb: paths.thumb };
}
