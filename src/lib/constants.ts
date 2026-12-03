/**
 * Constantes compartilhadas. Os limites de foto também são espelhados:
 *   - no storage bucket (allowed_mime_types, file_size_limit)
 *   - na trigger enforce_photo_limit_per_date (count)
 * Trocar aqui significa atualizar nos 3 lugares.
 */
export const PHOTO_LIMITS = {
  MAX_PER_DATE: 30,
  /** Arquivo já otimizado que chega ao servidor (o original pode ser maior). */
  MAX_BYTES: 5 * 1024 * 1024,
  MAX_THUMB_BYTES: 512 * 1024,
  ALLOWED_MIME_TYPES: ["image/jpeg", "image/png", "image/webp"] as const,
} as const;

export const TEXT_LIMITS = {
  TITLE_MAX: 120,
  DESCRIPTION_MAX: 5000,
  LOCATION_MAX: 200,
  TAG_NAME_MAX: 40,
} as const;

export const RATING_LIMITS = {
  MIN: 1,
  MAX: 10,
} as const;
