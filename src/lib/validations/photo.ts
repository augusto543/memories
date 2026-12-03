import { z } from "zod";
import { PHOTO_LIMITS } from "@/lib/constants";

const ALLOWED = PHOTO_LIMITS.ALLOWED_MIME_TYPES as readonly string[];

/**
 * Valida um File antes de subir.
 * Roda tanto no client (RHF) quanto no server (Server Action) — Zod aceita
 * `instanceof File` em ambos os runtimes Node 20+ / Edge.
 */
export const photoFileSchema = z
  .custom<File>(
    (v) => typeof File !== "undefined" && v instanceof File,
    "Arquivo inválido",
  )
  .refine(
    (f) => ALLOWED.includes(f.type),
    `Formato não suportado. Use ${ALLOWED.map((m) => m.split("/")[1]).join(", ")}.`,
  )
  .refine(
    (f) => f.size <= PHOTO_LIMITS.MAX_BYTES,
    `Imagem maior que ${PHOTO_LIMITS.MAX_BYTES / 1024 / 1024}MB`,
  );

export const uploadPhotoSchema = z.object({
  dateId: z.string().uuid(),
  file: photoFileSchema,
});

export const photoIdSchema = z.object({
  id: z.string().uuid(),
});

/** Miniatura gerada no navegador (WebP/JPEG, poucos KB). */
export const photoThumbSchema = z
  .custom<File>((v) => typeof File !== "undefined" && v instanceof File, "Miniatura inválida")
  .refine((f) => ALLOWED.includes(f.type), "Formato de miniatura inválido")
  .refine((f) => f.size > 0 && f.size <= PHOTO_LIMITS.MAX_THUMB_BYTES, "Miniatura grande demais");

/** Metadados que o navegador calcula (tamanhos reais vêm do Storage). */
export const photoMetaSchema = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/).nullish(),
  originalBytes: z.coerce.number().int().min(0).max(200 * 1024 * 1024).nullish(),
  width: z.coerce.number().int().min(1).max(20_000).nullish(),
  height: z.coerce.number().int().min(1).max(20_000).nullish(),
});
export type PhotoMeta = z.infer<typeof photoMetaSchema>;

/** Foto de rascunho anexada a um encontro recém-criado. */
export const draftPhotoMetaSchema = photoMetaSchema.extend({
  path: z.string().min(1).max(500),
  thumbPath: z.string().min(1).max(500).nullish(),
});
export type DraftPhotoMeta = z.infer<typeof draftPhotoMetaSchema>;
