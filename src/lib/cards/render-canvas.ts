import { canvasFont, ensureFonts } from "./fonts";
import { FORMATS } from "./formats";
import type {
  CardConfig, CardContent, CardNode, CardTemplate, Fill, FontId, LayoutContext, MeasuredText, Palette,
} from "./types";

/**
 * Renderizador em canvas. O preview e a exportação usam exatamente este
 * código, na resolução final (1080 px de largura): o preview só é reduzido
 * por CSS, então a imagem salva é idêntica ao que se vê na tela.
 */

type TextNode = Extract<CardNode, { t: "text" }>;
type ImageNode = Extract<CardNode, { t: "image" }>;

// --- Cores -----------------------------------------------------------------

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function withAlpha(hex: string, alpha: number): string {
  if (!hex.startsWith("#")) return hex;
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Cor de texto legível sobre um fundo sólido. */
export function readableOn(bgHex: string): string {
  return luminance(bgHex) > 0.4 ? "#1c1917" : "#fafaf9";
}

// --- Texto -----------------------------------------------------------------

function fontFor(node: TextNode, fonts: { display: FontId; body: FontId }, size: number): string {
  return canvasFont(node.role === "display" ? fonts.display : fonts.body, size, node.weight ?? 400, node.italic);
}

function spacedWidth(ctx: CanvasRenderingContext2D, text: string, spacing: number): number {
  return ctx.measureText(text).width + (spacing ? spacing * Math.max(0, [...text].length - 1) : 0);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, spacing: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (spacedWidth(ctx, candidate, spacing) <= width) { line = candidate; continue; }
      if (line) out.push(line);
      // Palavra maior que a linha: quebra por caractere.
      if (spacedWidth(ctx, word, spacing) > width) {
        let part = "";
        for (const ch of word) {
          if (spacedWidth(ctx, part + ch, spacing) > width && part) { out.push(part); part = ch; } else part += ch;
        }
        line = part;
      } else line = word;
    }
    out.push(line);
  }
  return out;
}

function layoutText(ctx: CanvasRenderingContext2D, node: TextNode, fonts: { display: FontId; body: FontId }): MeasuredText & { lineHeight: number } {
  const widest = (lines: string[], spacing: number) => lines.reduce((m, l) => Math.max(m, spacedWidth(ctx, l, spacing)), 0);
  const text = node.upper ? node.text.toLocaleUpperCase("pt-BR") : node.text;
  const lh = node.lineHeight ?? 1.15;
  const min = Math.min(node.minSize ?? node.size, node.size);
  let size = node.size;
  for (;;) {
    ctx.font = fontFor(node, fonts, size);
    const spacing = (node.letterSpacing ?? 0) * size;
    let lines = wrap(ctx, text, node.w, spacing);
    const height = lines.length * size * lh;
    const tooMany = node.maxLines !== undefined && lines.length > node.maxLines;
    const tooTall = node.h !== undefined && height > node.h;
    if ((!tooMany && !tooTall) || size <= min) {
      // Ainda não coube no tamanho mínimo: corta com reticências.
      const limit = Math.max(1, Math.min(node.maxLines ?? Infinity, node.h ? Math.floor(node.h / (size * lh)) : Infinity));
      if (lines.length > limit) {
        lines = lines.slice(0, limit);
        let last = lines[limit - 1];
        while (last && spacedWidth(ctx, `${last}…`, spacing) > node.w) last = last.slice(0, -1);
        lines[limit - 1] = `${last.trimEnd()}…`;
      }
      return { lines, size, lineHeight: size * lh, height: lines.length * size * lh, width: widest(lines, spacing) };
    }
    size = Math.max(min, size - Math.max(1, size * 0.05));
  }
}

function drawText(ctx: CanvasRenderingContext2D, node: TextNode, fonts: { display: FontId; body: FontId }) {
  if (!node.text.trim()) return;
  const m = layoutText(ctx, node, fonts);
  const spacing = (node.letterSpacing ?? 0) * m.size;
  let top = node.y;
  if (node.anchor === "middle") top -= m.height / 2;
  if (node.anchor === "bottom") top -= m.height;
  ctx.save();
  if (node.rotate) {
    const cx = node.x + node.w / 2;
    const cy = top + m.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate((node.rotate * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  ctx.globalAlpha = node.opacity ?? 1;
  ctx.font = fontFor(node, fonts, m.size);
  ctx.fillStyle = node.color;
  ctx.textBaseline = "alphabetic";
  if (node.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = Math.max(8, m.size * 0.35);
    ctx.shadowOffsetY = Math.max(1, m.size * 0.04);
  }
  m.lines.forEach((line, i) => {
    const width = spacedWidth(ctx, line, spacing);
    const align = node.align ?? "left";
    let x = node.x;
    if (align === "center") x = node.x + (node.w - width) / 2;
    if (align === "right") x = node.x + node.w - width;
    // Linha base ~ 80% da altura da fonte, centralizada na entrelinha.
    const y = top + i * m.lineHeight + (m.lineHeight - m.size) / 2 + m.size * 0.8;
    if (!spacing) ctx.fillText(line, x, y);
    else {
      let cx = x;
      for (const ch of line) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; }
    }
  });
  ctx.restore();
}

// --- Formas e preenchimentos ----------------------------------------------

function pathRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | "arch" = 0) {
  ctx.beginPath();
  if (r === "arch") {
    const rad = w / 2;
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + rad);
    ctx.arc(x + rad, y + rad, rad, Math.PI, 0);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    return;
  }
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function makeFill(ctx: CanvasRenderingContext2D, fill: Fill, x: number, y: number, w: number, h: number): string | CanvasGradient {
  if (typeof fill === "string") return fill;
  if (fill.type === "linear") {
    const a = (fill.angle * Math.PI) / 180;
    const dx = Math.sin(a);
    const dy = -Math.cos(a);
    const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    for (const [o, c] of fill.stops) g.addColorStop(o, c);
    return g;
  }
  const g = ctx.createRadialGradient(x + fill.cx * w, y + fill.cy * h, 0, x + fill.cx * w, y + fill.cy * h, fill.r * Math.max(w, h));
  for (const [o, c] of fill.stops) g.addColorStop(o, c);
  return g;
}

function withRotation(ctx: CanvasRenderingContext2D, deg: number | undefined, cx: number, cy: number, draw: () => void) {
  ctx.save();
  if (deg) {
    ctx.translate(cx, cy);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  draw();
  ctx.restore();
}

function setShadow(ctx: CanvasRenderingContext2D, blur?: number) {
  if (!blur) return;
  ctx.shadowColor = "rgba(0,0,0,0.32)";
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = blur / 3;
}

// --- Imagens -----------------------------------------------------------------

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  let p = imageCache.get(src);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => { imageCache.delete(src); resolve(null); };
      img.src = src;
    });
    imageCache.set(src, p);
  }
  return p;
}

/** Recorta a foto (cover + zoom/posição) e aplica desfoque e tom. */
function photoLayer(img: HTMLImageElement, node: ImageNode): HTMLCanvasElement {
  const w = Math.max(1, Math.round(node.w));
  const h = Math.max(1, Math.round(node.h));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const zoom = node.frame?.zoom ?? 1;
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const fx = node.frame?.x ?? 0;
  const fy = node.frame?.y ?? 0;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, -(dw - w) * (1 + fx) / 2, -(dh - h) * (1 + fy) / 2, dw, dh);

  if (node.blur && node.blur > 0) {
    // Desfoque por redução/ampliação: funciona igual em todos os navegadores.
    const k = 1 + node.blur / 3;
    const sw = Math.max(1, Math.round(w / k));
    const sh = Math.max(1, Math.round(h / k));
    const small = document.createElement("canvas");
    small.width = sw;
    small.height = sh;
    const sg = small.getContext("2d")!;
    sg.imageSmoothingQuality = "high";
    sg.drawImage(c, 0, 0, sw, sh);
    g.clearRect(0, 0, w, h);
    g.imageSmoothingQuality = "high";
    // Amplia um pouco além das bordas para não aparecer moldura clara.
    const pad = node.blur * 1.5;
    g.drawImage(small, -pad, -pad, w + pad * 2, h + pad * 2);
  }
  if (node.tone) {
    g.globalCompositeOperation = "saturation";
    g.fillStyle = "#808080";
    g.fillRect(0, 0, w, h);
    if (node.tone === "sepia") {
      g.globalCompositeOperation = "multiply";
      g.fillStyle = "#e9d6b4";
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "soft-light";
      g.fillStyle = "rgba(120, 80, 40, 0.35)";
      g.fillRect(0, 0, w, h);
    }
    g.globalCompositeOperation = "source-over";
  }
  if (node.dim && node.dim > 0) {
    g.fillStyle = `rgba(0,0,0,${node.dim})`;
    g.fillRect(0, 0, w, h);
  }
  return c;
}

function drawImageNode(ctx: CanvasRenderingContext2D, node: ImageNode, img: HTMLImageElement | null) {
  const b = node.border;
  const ox = b ? node.x - b.side : node.x;
  const oy = b ? node.y - b.top : node.y;
  const ow = b ? node.w + b.side * 2 : node.w;
  const oh = b ? node.h + b.top + b.bottom : node.h;
  withRotation(ctx, node.rotate, ox + ow / 2, oy + oh / 2, () => {
    if (b) {
      ctx.save();
      setShadow(ctx, node.shadow);
      ctx.fillStyle = b.color;
      pathRect(ctx, ox, oy, ow, oh, typeof node.r === "number" ? Math.min(node.r, 6) : 4);
      ctx.fill();
      ctx.restore();
    } else if (node.shadow) {
      ctx.save();
      setShadow(ctx, node.shadow);
      ctx.fillStyle = "#000";
      pathRect(ctx, node.x, node.y, node.w, node.h, node.r ?? 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    pathRect(ctx, node.x, node.y, node.w, node.h, node.r ?? 0);
    ctx.clip();
    if (img) ctx.drawImage(photoLayer(img, node), node.x, node.y, node.w, node.h);
    else {
      ctx.fillStyle = "rgba(127,127,127,0.25)";
      ctx.fillRect(node.x, node.y, node.w, node.h);
    }
    ctx.restore();
  });
}

// --- Cena ------------------------------------------------------------------

function drawNode(ctx: CanvasRenderingContext2D, node: CardNode, images: Map<string, HTMLImageElement | null>,
  fonts: { display: FontId; body: FontId }, W: number, H: number) {
  switch (node.t) {
    case "fill": {
      const x = node.x ?? 0, y = node.y ?? 0, w = node.w ?? W, h = node.h ?? H;
      ctx.save();
      ctx.globalAlpha = node.opacity ?? 1;
      ctx.fillStyle = makeFill(ctx, node.fill, x, y, w, h);
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      return;
    }
    case "rect":
      withRotation(ctx, node.rotate, node.x + node.w / 2, node.y + node.h / 2, () => {
        ctx.globalAlpha = node.opacity ?? 1;
        setShadow(ctx, node.shadow);
        ctx.fillStyle = makeFill(ctx, node.fill, node.x, node.y, node.w, node.h);
        pathRect(ctx, node.x, node.y, node.w, node.h, node.r ?? 0);
        ctx.fill();
        if (node.stroke) {
          ctx.shadowColor = "transparent";
          ctx.lineWidth = node.stroke.width;
          ctx.strokeStyle = node.stroke.color;
          ctx.stroke();
        }
      });
      return;
    case "image":
      drawImageNode(ctx, node, images.get(node.src) ?? null);
      return;
    case "text":
      drawText(ctx, node, fonts);
      return;
    case "line":
      ctx.save();
      ctx.globalAlpha = node.opacity ?? 1;
      ctx.strokeStyle = node.color;
      ctx.lineWidth = node.width;
      ctx.beginPath();
      ctx.moveTo(node.x1, node.y1);
      ctx.lineTo(node.x2, node.y2);
      ctx.stroke();
      ctx.restore();
  }
}

export interface RenderInput {
  template: CardTemplate;
  content: CardContent;
  config: CardConfig;
  /** Imagem de fundo enviada pelo usuário (URL local blob:, nunca sai do aparelho). */
  uploadSrc?: string | null;
}

export function resolveFonts(template: CardTemplate, config: CardConfig) {
  return { display: config.fontDisplay ?? template.fonts.display, body: config.fontBody ?? template.fonts.body };
}

/** Monta a cena (sem desenhar): útil para testes e para o futuro vídeo. */
export function buildScene(input: RenderInput, measureCtx: CanvasRenderingContext2D): { nodes: CardNode[]; W: number; H: number } {
  const { template, content, config } = input;
  const format = FORMATS[config.format];
  const W = format.width;
  const H = format.height;
  const fonts = resolveFonts(template, config);
  const mode = config.background.mode;
  const bgPhoto = mode === "photo" ? content.photos[0] ?? null : mode === "upload" ? input.uploadSrc ?? null : null;
  const effectiveMode = (mode === "photo" || mode === "upload") && !bgPhoto ? "template" : mode;

  const onPhoto = effectiveMode === "photo" || effectiveMode === "upload"
    || (effectiveMode === "template" && !!template.palette.onPhoto && content.photos.length > 0);
  let text = template.palette.text;
  if (effectiveMode === "solid") text = readableOn(config.background.color);
  if (effectiveMode === "gradient") {
    const avg = (luminance(config.background.color) + luminance(config.background.color2)) / 2;
    text = avg > 0.4 ? "#1c1917" : "#fafaf9";
  }
  if (onPhoto) text = "#ffffff";
  if (config.textColor !== "auto") text = config.textColor;
  const accent = config.accentColor ?? template.palette.accent;
  const palette: Palette = {
    bg: effectiveMode === "solid" || effectiveMode === "gradient" ? config.background.color : template.palette.bg,
    bg2: effectiveMode === "gradient" ? config.background.color2 : template.palette.bg2,
    text,
    muted: text.startsWith("#") ? withAlpha(text, 0.72) : text,
    accent,
    onPhoto,
  };

  const background = (templateDefault: CardNode[]): CardNode[] => {
    if (effectiveMode === "solid") return [{ t: "fill", fill: config.background.color }];
    if (effectiveMode === "gradient") {
      return [{ t: "fill", fill: { type: "linear", angle: config.background.angle, stops: [[0, config.background.color], [1, config.background.color2]] } }];
    }
    if (bgPhoto && (effectiveMode === "photo" || effectiveMode === "upload")) {
      return [
        { t: "fill", fill: "#111111" },
        { t: "image", src: bgPhoto, x: 0, y: 0, w: W, h: H, frame: config.photoFrame, blur: config.blur, dim: config.dim },
        // Véus suaves no topo e na base garantem leitura em qualquer foto.
        { t: "fill", y: 0, h: H * 0.35, fill: { type: "linear", angle: 180, stops: [[0, "rgba(0,0,0,0.45)"], [1, "rgba(0,0,0,0)"]] } },
        { t: "fill", y: H * 0.45, h: H * 0.55, fill: { type: "linear", angle: 180, stops: [[0, "rgba(0,0,0,0)"], [1, "rgba(0,0,0,0.7)"]] } },
      ];
    }
    return templateDefault;
  };

  const brandTop = !!content.brand && config.brand.position === "top";
  const brandBottom = !!content.brand && config.brand.position === "bottom";
  const area = {
    top: format.safe.top + (brandTop ? 64 : 0),
    bottom: H - format.safe.bottom - (brandBottom ? 64 : 0),
    left: format.safe.side,
    right: W - format.safe.side,
  };
  const slotPhotos = effectiveMode === "photo" && content.photos.length > 1 ? content.photos.slice(1) : content.photos;
  const ctx: LayoutContext = {
    content, config, format, W, H, palette,
    measure: (node) => {
      const m = layoutText(measureCtx, node, fonts);
      return { height: node.text.trim() ? m.height : 0, lines: m.lines, size: m.size, width: node.text.trim() ? m.width : 0 };
    },
    background,
    photos: slotPhotos,
    mainFrame: effectiveMode === "photo" ? undefined : config.photoFrame,
    blur: config.blur,
    dim: config.dim,
    area,
  };
  const nodes = template.layout(ctx);

  if (content.brand) {
    const y = brandTop ? format.safe.top + 8 : H - format.safe.bottom - 8;
    const label = content.brand.url ? `${content.brand.name} · ${content.brand.url}` : content.brand.name;
    nodes.push({
      t: "text", text: label, x: 0, y, w: W, anchor: brandTop ? "top" : "bottom", align: "center", role: "body", weight: 500,
      size: 24, color: palette.text, opacity: 0.6, letterSpacing: 0.12, upper: true, shadow: palette.onPhoto,
    });
  }
  return { nodes, W, H };
}

/** Desenha o card no canvas informado (que passa a ter o tamanho final). */
export async function renderCard(canvas: HTMLCanvasElement, input: RenderInput, isCurrent: () => boolean = () => true): Promise<boolean> {
  const fonts = resolveFonts(input.template, input.config);
  await ensureFonts([fonts.display, fonts.body]);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível neste navegador.");
  const { nodes, W, H } = buildScene(input, ctx);
  const srcs = [...new Set(nodes.flatMap((n) => (n.t === "image" ? [n.src] : [])))];
  const loaded = await Promise.all(srcs.map(async (s) => [s, await loadImage(s)] as const));
  const images = new Map(loaded);
  // Outra renderização começou enquanto carregávamos fontes/fotos.
  if (!isCurrent()) return false;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  for (const node of nodes) drawNode(ctx, node, images, fonts, W, H);
  ctx.restore();
  return true;
}

/** Renderiza num canvas novo, em tamanho final (para exportar ou miniaturas). */
export async function renderToCanvas(input: RenderInput): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  await renderCard(canvas, input);
  return canvas;
}

/** Miniatura (data URL) de um card, para comparar modelos. */
export async function renderThumbnail(input: RenderInput, width = 240): Promise<string> {
  const full = await renderToCanvas(input);
  const thumb = document.createElement("canvas");
  thumb.width = width;
  thumb.height = Math.round((full.height / full.width) * width);
  const g = thumb.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(full, 0, 0, thumb.width, thumb.height);
  full.width = 0;
  full.height = 0;
  return thumb.toDataURL("image/jpeg", 0.8);
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg", quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Não foi possível gerar a imagem."))), type, quality);
  });
}
