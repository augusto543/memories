// Testes das partes puras do pipeline de mídia (sem navegador).
// Executar: node supabase/tests/media-unit.test.mts  (Node 22.18+/24 remove os tipos)
import { sniff } from "../../src/lib/media/sniff.ts";
import { fitWithin, nextAttempt, outputType, planPhoto, extensionFor } from "../../src/lib/media/plan.ts";

let pass = 0, failCount = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { failCount++; console.log(`  FAIL ${name} ${extra}`); }
}

const bytes = (...parts: (number[] | string)[]) => {
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === "string") for (const ch of p) out.push(ch.charCodeAt(0));
    else out.push(...p);
  }
  return new Uint8Array(out);
};
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const be16 = (n: number) => [(n >>> 8) & 255, n & 255];

// PNG 3000x2000 RGBA
const png = bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a], be32(13), "IHDR", be32(3000), be32(2000), [8, 6, 0, 0, 0], [0, 0, 0, 0], be32(0), "IDAT", [0, 0, 0, 0]);
const sp = sniff(png);
check("png: formato, dimensões e alfa", sp.format === "png" && sp.width === 3000 && sp.height === 2000 && sp.hasAlpha);

// PNG RGB com tRNS = transparência
const pngT = bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a], be32(13), "IHDR", be32(10), be32(10), [8, 2, 0, 0, 0], [0, 0, 0, 0], be32(6), "tRNS", [0, 0, 0, 0, 0, 0], [0, 0, 0, 0], be32(0), "IDAT");
check("png: tRNS conta como transparência", sniff(pngT).hasAlpha);

// JPEG com EXIF (orientação 6) e SOF0 4032x3024
const tiff = bytes("II", [42, 0], le32(8), [1, 0], [0x12, 0x01], [3, 0], le32(1), [6, 0, 0, 0], le32(0));
const app1 = bytes([0xff, 0xe1], be16(2 + 6 + tiff.length), "Exif", [0, 0], Array.from(tiff));
const sof = bytes([0xff, 0xc0], be16(17), [8], be16(3024), be16(4032), [3], new Array(9).fill(0));
const jpeg = bytes([0xff, 0xd8], Array.from(app1), Array.from(sof), [0xff, 0xda]);
const sj = sniff(jpeg);
check("jpeg: dimensões do SOF", sj.format === "jpeg" && sj.width === 4032 && sj.height === 3024, JSON.stringify(sj));
check("jpeg: EXIF e orientação detectados", sj.hasExif && sj.orientation === 6);

// WebP VP8X com alfa, 1920x1080
const vp8x = bytes("VP8X", le32(10), [0x10, 0, 0, 0], le24(1919), le24(1079));
const webp = bytes("RIFF", le32(4 + vp8x.length), "WEBP", Array.from(vp8x));
const sw = sniff(webp);
check("webp: VP8X dimensões e alfa", sw.format === "webp" && sw.width === 1920 && sw.height === 1080 && sw.hasAlpha && !sw.hasExif);

// HEIC / MP4 / QuickTime pelo ftyp
const ftyp = (major: string, ...compat: string[]) => bytes(be32(16 + compat.length * 4), "ftyp", major, [0, 0, 0, 0], ...compat);
check("heic pelo ftyp", sniff(ftyp("heic", "mif1", "heic")).format === "heic");
check("avif pelo ftyp", sniff(ftyp("avif", "mif1", "avif")).format === "avif");
check("mp4 pelo ftyp", sniff(ftyp("isom", "isom", "mp42")).format === "mp4");
check("mov pelo ftyp", sniff(ftyp("qt  ", "qt  ")).format === "mov");
check("arquivo desconhecido", sniff(bytes("<html><body>oi</body></html>")).format === "unknown");
check("executável disfarçado não vira imagem", sniff(bytes("MZ", new Array(30).fill(0))).mime === null);

const limits = { maxDimension: 1920, targetMaxBytes: 600 * 1024, maxPixels: 60_000_000, maxSide: 16_000 };
const base = { format: "jpeg", bytes: 3_000_000, width: 4032, height: 3024, hasExif: true, hasAlpha: false };
const p1 = planPhoto(base, limits);
check("foto de câmera é reduzida a 1920 px", p1.action === "encode" && p1.width === 1920 && p1.height === 1440, JSON.stringify(p1));
check("foto já otimizada e sem EXIF é mantida",
  planPhoto({ ...base, bytes: 300_000, width: 1600, height: 1200, hasExif: false }, limits).action === "keep");
check("foto pequena COM EXIF é reprocessada (remove GPS)",
  planPhoto({ ...base, bytes: 300_000, width: 1600, height: 1200 }, limits).action === "encode");
check("PNG nunca é mantido (vira WebP)",
  planPhoto({ ...base, format: "png", bytes: 100_000, width: 800, height: 600, hasExif: false }, limits).action === "encode");
check("dimensões absurdas são recusadas",
  planPhoto({ ...base, width: 20_000, height: 20_000 }, limits).action === "reject");
check("muitos pixels são recusados",
  planPhoto({ ...base, width: 10_000, height: 9_000 }, limits).action === "reject");
check("formato não suportado é recusado", planPhoto({ ...base, format: "mp4" }, limits).action === "reject");

check("fitWithin preserva proporção e não amplia",
  JSON.stringify(fitWithin(1000, 500, 1920)) === JSON.stringify({ width: 1000, height: 500 })
  && JSON.stringify(fitWithin(3000, 6000, 1920)) === JSON.stringify({ width: 960, height: 1920 }));

let a: { quality: number; maxSide: number } | null = { quality: 0.85, maxSide: 1920 };
const steps: string[] = [];
while (a) { steps.push(`${a.quality}@${a.maxSide}`); a = nextAttempt(a, { minQuality: 0.68, minDimension: 1280 }); }
check("compressão adaptativa: qualidade primeiro, depois resolução, com piso",
  steps[0] === "0.85@1920" && steps.includes("0.73@1920") && steps.at(-1)!.endsWith("@1387") && steps.length < 10, steps.join(" "));

check("WebP preferido; sem WebP, transparência vira PNG e o resto JPEG",
  outputType({ webp: true, hasAlpha: true }) === "image/webp"
  && outputType({ webp: false, hasAlpha: true }) === "image/png"
  && outputType({ webp: false, hasAlpha: false }) === "image/jpeg");
check("extensões", extensionFor("image/webp") === "webp" && extensionFor("image/jpeg") === "jpg");

console.log(`\nmedia-unit: ${pass} ok, ${failCount} falha(s)`);
if (failCount) process.exit(1);
