/**
 * Pipeline de fotos no navegador (Canvas API, sem dependências):
 *
 *  1. valida o formato real pelos primeiros bytes e as dimensões do cabeçalho;
 *  2. calcula o SHA-256 do arquivo original (deduplicação no mesmo espaço);
 *  3. gera a foto principal (WebP, até 1920 px, qualidade adaptativa) — ou
 *     mantém o arquivo, se ele já estiver otimizado e sem metadados EXIF;
 *  4. gera a miniatura (WebP, 400 px) usada em listas e na Home.
 *
 * Reencodar pelo canvas descarta EXIF/GPS. A orientação EXIF é aplicada antes.
 * Uma foto por vez (semáforo global) e teto de tempo por operação, porque o
 * Safari/iOS pode nunca responder quando falta memória.
 *
 * Client-only.
 */

import { MEDIA_CONFIG } from "./config";
import { extensionFor, fitWithin, nextAttempt, outputType, planPhoto } from "./plan";
import { isImageFormat, sniff, type SniffResult } from "./sniff";

export type ProcessedPhoto = {
  main: File;
  thumb: File;
  width: number;
  height: number;
  originalBytes: number;
  /** SHA-256 (hex) do arquivo escolhido; null se o navegador não oferece crypto.subtle. */
  hash: string | null;
  /** false quando o arquivo original já estava otimizado e foi mantido. */
  optimized: boolean;
  ms: number;
};

export type ProcessPhotoResult =
  | { ok: true; photo: ProcessedPhoto }
  | { ok: false; error: string; reason: string };

const ERR = {
  generic: "não foi possível otimizar essa foto. Tente escolher outra imagem.",
  timeout: "essa foto demorou demais para ser processada. Tente escolher outra imagem.",
  tooBig: `arquivo muito grande (máximo de ${MEDIA_CONFIG.input.maxBytes / 1024 / 1024} MB).`,
  dimensions: "a imagem tem dimensões grandes demais para ser processada.",
  unsupported: "formato não suportado. Use JPG, PNG, WebP ou HEIC.",
  heic: "este navegador não consegue abrir fotos HEIC. No iPhone, use o Safari ou ajuste Câmera › Formatos para \"Mais Compatível\".",
  avif: "este navegador não consegue abrir imagens AVIF. Converta para JPG ou PNG.",
};

class ImageTimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number = MEDIA_CONFIG.operationTimeoutMs): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ImageTimeoutError("image operation timed out")), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

/* ---------- semáforo global: decodificar consome muita memória ---------- */

let active = 0;
const waiting: Array<() => void> = [];
async function acquire(): Promise<() => void> {
  if (active >= MEDIA_CONFIG.processingConcurrency) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  active++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    active--;
    waiting.shift()?.();
  };
}

/* ---------- capacidades do navegador ---------- */

let webpSupport: boolean | null = null;
function supportsWebpEncoding(): boolean {
  if (webpSupport === null) {
    try {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      webpSupport = c.toDataURL("image/webp").startsWith("data:image/webp");
    } catch {
      webpSupport = false;
    }
  }
  return webpSupport;
}

export async function sha256Hex(blob: Blob): Promise<string | null> {
  try {
    if (typeof crypto === "undefined" || !crypto.subtle) return null;
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

export async function sniffFile(file: Blob): Promise<SniffResult> {
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  return sniff(head);
}

/* ---------- decodificação ---------- */

type Decoded = { source: CanvasImageSource; width: number; height: number; release: () => void };

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await withTimeout(createImageBitmap(file, { imageOrientation: "from-image" }));
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch (err) {
      if (err instanceof ImageTimeoutError) throw err;
      // formato recusado pelo createImageBitmap: tenta <img>
    }
  }
  const url = URL.createObjectURL(file);
  const holder: { el: HTMLImageElement | null } = { el: null };
  try {
    const img = await withTimeout(new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new window.Image();
      holder.el = image;
      image.decoding = "async";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("decode failed"));
      image.src = url;
    }));
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      release: () => { img.removeAttribute("src"); URL.revokeObjectURL(url); },
    };
  } catch (err) {
    holder.el?.removeAttribute("src");
    URL.revokeObjectURL(url);
    throw err;
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return withTimeout(new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality)));
}

function draw(canvas: HTMLCanvasElement, src: Decoded, maxSide: number) {
  const { width, height } = fitWithin(src.width, src.height, maxSide);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src.source, 0, 0, width, height);
  return { width, height };
}

/**
 * Codifica com qualidade adaptativa: começa na qualidade alvo e só degrada
 * (qualidade, depois resolução) enquanto o resultado passar da meta.
 */
async function encodeAdaptive(
  canvas: HTMLCanvasElement,
  src: Decoded,
  type: string,
  opts: { maxSide: number; quality: number; minQuality: number; targetMaxBytes: number; minDimension: number },
): Promise<{ blob: Blob; width: number; height: number }> {
  let attempt: { quality: number; maxSide: number } | null = { quality: opts.quality, maxSide: opts.maxSide };
  let drawnSide = -1;
  let dims = { width: 0, height: 0 };
  let best: { blob: Blob; width: number; height: number } | null = null;
  // PNG ignora "quality": uma tentativa só.
  const lossy = type !== "image/png";
  while (attempt) {
    if (attempt.maxSide !== drawnSide) {
      dims = draw(canvas, src, attempt.maxSide);
      drawnSide = attempt.maxSide;
    }
    const blob = await toBlob(canvas, type, attempt.quality);
    if (!blob) throw new Error("encode failed");
    if (!best || blob.size < best.blob.size) best = { blob, ...dims };
    if (!lossy || blob.size <= opts.targetMaxBytes) return { blob, ...dims };
    attempt = nextAttempt(attempt, { minQuality: opts.minQuality, minDimension: opts.minDimension });
  }
  return best!;
}

function baseName(name: string) {
  return name.replace(/\.[^./\\]+$/, "") || "foto";
}

/** Processa uma foto escolhida pelo usuário. Nunca lança: devolve ok/erro. */
export async function processPhoto(file: File): Promise<ProcessPhotoResult> {
  const started = performance.now();
  if (file.size > MEDIA_CONFIG.input.maxBytes) return { ok: false, error: ERR.tooBig, reason: "too_large_file" };

  const release = await acquire();
  let decoded: Decoded | null = null;
  let canvas: HTMLCanvasElement | null = null;
  try {
    const head = await sniffFile(file);
    if (!isImageFormat(head.format)) return { ok: false, error: ERR.unsupported, reason: "unsupported" };
    const { maxPixels, maxSide } = MEDIA_CONFIG.input;
    if (head.width && head.height && (head.width > maxSide || head.height > maxSide || head.width * head.height > maxPixels)) {
      return { ok: false, error: ERR.dimensions, reason: "too_large_dimensions" };
    }

    const hash = await sha256Hex(file);

    try {
      decoded = await decode(file);
    } catch (err) {
      if (err instanceof ImageTimeoutError) return { ok: false, error: ERR.timeout, reason: "timeout" };
      if (head.format === "heic") return { ok: false, error: ERR.heic, reason: "heic_unsupported" };
      if (head.format === "avif") return { ok: false, error: ERR.avif, reason: "avif_unsupported" };
      return { ok: false, error: ERR.generic, reason: "decode_failed" };
    }
    if (!decoded.width || !decoded.height) return { ok: false, error: ERR.generic, reason: "decode_failed" };

    const plan = planPhoto(
      { format: head.format, bytes: file.size, width: decoded.width, height: decoded.height, hasExif: head.hasExif, hasAlpha: head.hasAlpha },
      { maxDimension: MEDIA_CONFIG.photo.maxDimension, targetMaxBytes: MEDIA_CONFIG.photo.targetMaxBytes, maxPixels, maxSide },
    );
    if (plan.action === "reject") {
      return { ok: false, error: plan.reason === "unsupported" ? ERR.unsupported : ERR.dimensions, reason: plan.reason };
    }

    canvas = document.createElement("canvas");
    const webp = supportsWebpEncoding();
    const type = outputType({ webp, hasAlpha: head.hasAlpha });
    const base = baseName(file.name);

    let main: File;
    let width = decoded.width;
    let height = decoded.height;
    if (plan.action === "keep") {
      main = new File([file], `${base}.${extensionFor(head.mime!)}`, { type: head.mime!, lastModified: file.lastModified });
    } else {
      const P = MEDIA_CONFIG.photo;
      const out = await encodeAdaptive(canvas, decoded, type, {
        maxSide: P.maxDimension, quality: P.quality, minQuality: P.minQuality,
        targetMaxBytes: P.targetMaxBytes, minDimension: P.minDimension,
      });
      // Nunca entregar algo maior que o original quando o original já servia.
      if (out.blob.size >= file.size && !head.hasExif && (head.format === "jpeg" || head.format === "webp")
          && Math.max(decoded.width, decoded.height) <= P.maxDimension) {
        main = new File([file], `${base}.${extensionFor(head.mime!)}`, { type: head.mime!, lastModified: file.lastModified });
      } else {
        main = new File([out.blob], `${base}.${extensionFor(type)}`, { type, lastModified: file.lastModified });
        width = out.width;
        height = out.height;
      }
    }

    const T = MEDIA_CONFIG.thumb;
    const thumbOut = await encodeAdaptive(canvas, decoded, webp ? "image/webp" : "image/jpeg", {
      maxSide: T.maxDimension, quality: T.quality, minQuality: T.minQuality,
      targetMaxBytes: T.targetMaxBytes, minDimension: T.maxDimension,
    });
    const thumbType = thumbOut.blob.type || (webp ? "image/webp" : "image/jpeg");
    const thumb = new File([thumbOut.blob], `${base}.thumb.${extensionFor(thumbType)}`, { type: thumbType });

    return {
      ok: true,
      photo: {
        main, thumb, width, height,
        originalBytes: file.size,
        hash,
        optimized: main.size !== file.size || main.type !== file.type,
        ms: Math.round(performance.now() - started),
      },
    };
  } catch (err) {
    return err instanceof ImageTimeoutError
      ? { ok: false, error: ERR.timeout, reason: "timeout" }
      : { ok: false, error: ERR.generic, reason: "encode_failed" };
  } finally {
    // Sempre solta o bitmap e zera o canvas, inclusive em timeout.
    decoded?.release();
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    release();
  }
}

/** Primeiro quadro de um vídeo como pôster (WebP/JPEG, até 640 px). */
export async function videoPoster(file: Blob): Promise<File | null> {
  const release = await acquire();
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  const canvas = document.createElement("canvas");
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    await withTimeout(new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("video decode failed"));
    }), 10_000);
    // Um pouco depois do início evita quadros pretos de abertura.
    const target = Math.min(1, (video.duration || 0) / 10);
    if (target > 0) {
      await withTimeout(new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        video.currentTime = target;
      }), 5_000).catch(() => undefined);
    }
    if (!video.videoWidth || !video.videoHeight) return null;
    const src: Decoded = { source: video, width: video.videoWidth, height: video.videoHeight, release: () => undefined };
    const webp = supportsWebpEncoding();
    const out = await encodeAdaptive(canvas, src, webp ? "image/webp" : "image/jpeg", {
      maxSide: MEDIA_CONFIG.video.posterMaxDimension, quality: 0.75, minQuality: 0.6,
      targetMaxBytes: 80 * 1024, minDimension: MEDIA_CONFIG.video.posterMaxDimension,
    });
    const type = out.blob.type || (webp ? "image/webp" : "image/jpeg");
    return new File([out.blob], `poster.${extensionFor(type)}`, { type });
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
    canvas.width = 0;
    canvas.height = 0;
    release();
  }
}
