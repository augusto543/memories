/**
 * Identificação do formato real de um arquivo pelos primeiros bytes (não
 * confia na extensão nem no tipo informado pelo navegador) e leitura das
 * dimensões no cabeçalho, antes de decodificar a imagem.
 *
 * Módulo puro (sem DOM, sem imports): testado em supabase/../tests/media-unit.
 */

export type SniffedFormat =
  | "jpeg" | "png" | "webp" | "gif" | "heic" | "avif"
  | "mp4" | "mov" | "webm" | "ogg" | "mp3" | "m4a" | "wav"
  | "unknown";

export interface SniffResult {
  format: SniffedFormat;
  mime: string | null;
  width: number | null;
  height: number | null;
  /** JPEG com bloco EXIF ou WebP com chunk EXIF (pode conter GPS). */
  hasExif: boolean;
  /** PNG com canal alfa ou transparência; WebP com alfa. */
  hasAlpha: boolean;
  /** Orientação EXIF (1 = normal) quando presente. */
  orientation: number | null;
}

const MIME: Record<SniffedFormat, string | null> = {
  jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  heic: "image/heic", avif: "image/avif", mp4: "video/mp4", mov: "video/quicktime",
  webm: "video/webm", ogg: "audio/ogg", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
  unknown: null,
};

const ascii = (b: Uint8Array, start: number, len: number) =>
  String.fromCharCode(...b.subarray(start, start + len));

function u16(b: Uint8Array, o: number, le = false) {
  return le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1];
}
function u32(b: Uint8Array, o: number, le = false) {
  return le
    ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
    : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}
const u24le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);

function detect(b: Uint8Array): SniffedFormat {
  if (b.length < 12) return "unknown";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG") return "png";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WAVE") return "wav";
  if (ascii(b, 0, 3) === "GIF") return "gif";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (ascii(b, 0, 4) === "OggS") return "ogg";
  if (ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "mp3";
  if (ascii(b, 4, 4) === "ftyp") {
    const brand = ascii(b, 8, 4);
    const brands = [brand];
    const boxSize = u32(b, 0);
    for (let o = 16; o + 4 <= Math.min(boxSize, b.length); o += 4) brands.push(ascii(b, o, 4));
    if (brands.some((x) => ["heic", "heix", "hevc", "hevx", "heim", "heis"].includes(x))) return "heic";
    if (brands.includes("avif") || brands.includes("avis")) return "avif";
    if (brands.some((x) => ["mif1", "msf1"].includes(x))) return "heic";
    if (brand === "qt  ") return "mov";
    if (brands.some((x) => ["M4A ", "M4B "].includes(x))) return "m4a";
    return "mp4";
  }
  return "unknown";
}

/** Lê as dimensões e metadados relevantes do cabeçalho (até ~256 KB). */
export function sniff(bytes: Uint8Array): SniffResult {
  const format = detect(bytes);
  const out: SniffResult = { format, mime: MIME[format], width: null, height: null, hasExif: false, hasAlpha: false, orientation: null };
  try {
    if (format === "png") {
      out.width = u32(bytes, 16);
      out.height = u32(bytes, 20);
      const colorType = bytes[25];
      out.hasAlpha = colorType === 4 || colorType === 6;
      // tRNS antes do primeiro IDAT também indica transparência.
      for (let o = 8; o + 8 < bytes.length;) {
        const len = u32(bytes, o);
        const type = ascii(bytes, o + 4, 4);
        if (type === "tRNS") out.hasAlpha = true;
        if (type === "eXIf") out.hasExif = true;
        if (type === "IDAT" || type === "IEND") break;
        o += 12 + len;
      }
    } else if (format === "gif") {
      out.width = u16(bytes, 6, true);
      out.height = u16(bytes, 8, true);
    } else if (format === "webp") {
      for (let o = 12; o + 8 < bytes.length;) {
        const type = ascii(bytes, o, 4);
        const len = u32(bytes, o + 4, true);
        const d = o + 8;
        if (type === "VP8X") {
          out.hasAlpha = (bytes[d] & 0x10) !== 0;
          out.hasExif = (bytes[d] & 0x08) !== 0;
          out.width = u24le(bytes, d + 4) + 1;
          out.height = u24le(bytes, d + 7) + 1;
        } else if (type === "VP8 " && out.width === null) {
          out.width = u16(bytes, d + 6, true) & 0x3fff;
          out.height = u16(bytes, d + 8, true) & 0x3fff;
        } else if (type === "VP8L" && out.width === null) {
          const v = u32(bytes, d + 1, true);
          out.width = (v & 0x3fff) + 1;
          out.height = ((v >> 14) & 0x3fff) + 1;
          out.hasAlpha = ((v >> 28) & 1) === 1;
        } else if (type === "EXIF") {
          out.hasExif = true;
        }
        o = d + len + (len % 2);
      }
    } else if (format === "jpeg") {
      let o = 2;
      while (o + 9 < bytes.length) {
        if (bytes[o] !== 0xff) { o++; continue; }
        const marker = bytes[o + 1];
        if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { o += 2; continue; }
        const len = u16(bytes, o + 2);
        if (marker === 0xe1 && ascii(bytes, o + 4, 4) === "Exif") {
          out.hasExif = true;
          out.orientation = readExifOrientation(bytes, o + 10);
        }
        // SOF0..SOF15 (exceto DHT/JPG/DAC) trazem altura e largura.
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          out.height = u16(bytes, o + 5);
          out.width = u16(bytes, o + 7);
          break;
        }
        if (marker === 0xda) break;
        o += 2 + len;
      }
    }
  } catch {
    // Cabeçalho truncado: dimensões ficam desconhecidas; a decodificação decide.
  }
  return out;
}

function readExifOrientation(b: Uint8Array, tiff: number): number | null {
  if (tiff + 8 > b.length) return null;
  const le = ascii(b, tiff, 2) === "II";
  const ifd = tiff + u32(b, tiff + 4, le);
  if (ifd + 2 > b.length) return null;
  const entries = u16(b, ifd, le);
  for (let i = 0; i < entries; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > b.length) break;
    if (u16(b, e, le) === 0x0112) return u16(b, e + 8, le);
  }
  return null;
}

export function isImageFormat(f: SniffedFormat) {
  return f === "jpeg" || f === "png" || f === "webp" || f === "gif" || f === "heic" || f === "avif";
}
export function isVideoFormat(f: SniffedFormat) {
  return f === "mp4" || f === "mov" || f === "webm";
}
export function isAudioFormat(f: SniffedFormat) {
  return f === "ogg" || f === "mp3" || f === "m4a" || f === "wav" || f === "webm" || f === "mp4";
}
