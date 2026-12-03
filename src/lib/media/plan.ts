/**
 * Decisões do pipeline de fotos, separadas do navegador para serem testáveis.
 * Módulo puro (sem DOM, sem imports de runtime).
 */

export interface PhotoPlanInput {
  format: string;
  bytes: number;
  width: number;
  height: number;
  hasExif: boolean;
  hasAlpha: boolean;
}

export interface PhotoLimits {
  maxDimension: number;
  targetMaxBytes: number;
  maxPixels: number;
  maxSide: number;
}

export type PhotoPlan =
  | { action: "reject"; reason: "too_large_dimensions" | "unsupported" }
  /** Arquivo já otimizado: guardamos como está (sem recompressão). */
  | { action: "keep" }
  | { action: "encode"; width: number; height: number };

/** Dimensões finais preservando a proporção, sem ampliar. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function planPhoto(input: PhotoPlanInput, limits: PhotoLimits): PhotoPlan {
  const { width, height } = input;
  if (width > limits.maxSide || height > limits.maxSide || width * height > limits.maxPixels) {
    return { action: "reject", reason: "too_large_dimensions" };
  }
  if (!["jpeg", "png", "webp", "gif", "heic", "avif"].includes(input.format)) {
    return { action: "reject", reason: "unsupported" };
  }
  // Já otimizada: formato da web, dentro da resolução e da meta de tamanho, e
  // sem EXIF (que pode carregar GPS). Nesse caso recomprimir só perderia qualidade.
  const fits = Math.max(width, height) <= limits.maxDimension;
  if (fits && !input.hasExif && input.bytes <= limits.targetMaxBytes
      && (input.format === "jpeg" || input.format === "webp")) {
    return { action: "keep" };
  }
  return { action: "encode", ...fitWithin(width, height, limits.maxDimension) };
}

/**
 * Próxima tentativa de compressão quando o resultado passou da meta:
 * primeiro baixa a qualidade; depois reduz a resolução (até um mínimo).
 * Devolve null quando não vale a pena degradar mais.
 */
export function nextAttempt(
  current: { quality: number; maxSide: number },
  opts: { minQuality: number; minDimension: number; qualityStep?: number; scaleStep?: number },
): { quality: number; maxSide: number } | null {
  const qStep = opts.qualityStep ?? 0.06;
  const sStep = opts.scaleStep ?? 0.85;
  if (current.quality - qStep >= opts.minQuality - 1e-9) {
    return { quality: Math.round((current.quality - qStep) * 100) / 100, maxSide: current.maxSide };
  }
  const nextSide = Math.round(current.maxSide * sStep);
  if (nextSide >= opts.minDimension) return { quality: opts.minQuality, maxSide: nextSide };
  return null;
}

/** Formato de saída: WebP quando disponível; transparência nunca vira JPEG. */
export function outputType(opts: { webp: boolean; hasAlpha: boolean }): "image/webp" | "image/jpeg" | "image/png" {
  if (opts.webp) return "image/webp";
  return opts.hasAlpha ? "image/png" : "image/jpeg";
}

export function extensionFor(type: string): string {
  return type === "image/webp" ? "webp" : type === "image/png" ? "png" : type === "image/gif" ? "gif" : "jpg";
}
