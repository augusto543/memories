import type { CardNode, CardTemplate, LayoutContext, TemplateId } from "./types";

/**
 * Biblioteca de modelos. Cada modelo é uma função pura que recebe o
 * conteúdo, o formato e as cores e devolve a cena. Os textos importantes
 * ficam sempre dentro de ctx.area (área segura); fotos e enfeites podem
 * sangrar até a borda.
 */

type TextNode = Extract<CardNode, { t: "text" }>;
type Flow = TextNode | { gap: number };

const text = (n: Omit<TextNode, "t" | "y"> & { y?: number }): TextNode => ({ t: "text", y: 0, ...n });

/** Escala de tipografia conforme a altura útil do formato. */
function scale(ctx: LayoutContext): number {
  return Math.min(1, Math.max(0.68, (ctx.area.bottom - ctx.area.top) / 1266));
}

function flowHeight(ctx: LayoutContext, items: Flow[]): number {
  let h = 0;
  let pendingGap = 0;
  for (const it of items) {
    if ("gap" in it) { pendingGap = it.gap; continue; }
    const m = ctx.measure(it);
    if (!m.height) continue;
    if (h > 0) h += pendingGap;
    h += m.height;
    pendingGap = 0;
  }
  return h;
}

/** Empilha textos de cima para baixo a partir de y (ignora vazios). */
function flowDown(ctx: LayoutContext, items: Flow[], y: number): TextNode[] {
  const out: TextNode[] = [];
  let cursor = y;
  let pendingGap = 0;
  for (const it of items) {
    if ("gap" in it) { pendingGap = it.gap; continue; }
    const m = ctx.measure(it);
    if (!m.height) continue;
    if (out.length) cursor += pendingGap;
    out.push({ ...it, y: cursor, anchor: "top" });
    cursor += m.height;
    pendingGap = 0;
  }
  return out;
}

/** Empilha de baixo para cima terminando em bottomY. */
function flowUp(ctx: LayoutContext, items: Flow[], bottomY: number): TextNode[] {
  return flowDown(ctx, items, bottomY - flowHeight(ctx, items));
}

function statsRow(ctx: LayoutContext, opts: {
  x: number; y: number; w: number; color: string; muted: string; align?: "left" | "center";
  valueRole?: "display" | "body"; valueWeight?: number; size?: number; divider?: string | null; shadow?: boolean;
}): { nodes: CardNode[]; height: number } {
  const stats = ctx.content.stats.slice(0, 4);
  if (!stats.length) return { nodes: [], height: 0 };
  const k = scale(ctx);
  const colW = opts.w / stats.length;
  const size = (opts.size ?? 76) * k;
  const nodes: CardNode[] = [];
  let height = 0;
  stats.forEach((s, i) => {
    const x = opts.x + i * colW;
    const v = text({ text: s.value, x: x + 8, w: colW - 16, role: opts.valueRole ?? "display", weight: opts.valueWeight ?? 400,
      size, minSize: size * 0.55, maxLines: 1, color: opts.color, align: opts.align ?? "center", shadow: opts.shadow });
    const vh = ctx.measure(v).height;
    const l = text({ text: s.label, x: x + 8, w: colW - 16, role: "body", weight: 500, size: 21 * k, maxLines: 2,
      color: opts.muted, align: opts.align ?? "center", upper: true, letterSpacing: 0.1, lineHeight: 1.25, shadow: opts.shadow });
    nodes.push({ ...v, y: opts.y }, { ...l, y: opts.y + vh + 8 * k });
    height = Math.max(height, vh + 8 * k + ctx.measure(l).height);
    if (opts.divider && i > 0) nodes.push({ t: "line", x1: x, y1: opts.y + 6, x2: x, y2: opts.y + size * 1.4, color: opts.divider, width: 2 });
  });
  return { nodes, height };
}

function photoNode(ctx: LayoutContext, i: number, rect: { x: number; y: number; w: number; h: number },
  extra: Partial<Extract<CardNode, { t: "image" }>> = {}): CardNode[] {
  const src = ctx.photos[i];
  if (!src) return [];
  return [{ t: "image", src, ...rect, frame: i === 0 ? ctx.mainFrame : undefined, ...extra }];
}

function quoteText(ctx: LayoutContext): string {
  const q = ctx.content.quote;
  return q ? `“${q.text}”` : "";
}

function quoteAuthor(ctx: LayoutContext): string {
  return ctx.content.quote?.author ? `— ${ctx.content.quote.author}` : "";
}

function metaLine(ctx: LayoutContext): string {
  return [ctx.content.dateText, ctx.content.places.length ? ctx.content.places.join(" · ") : ""].filter(Boolean).join("   ·   ");
}

const fullBleedPhoto = (ctx: LayoutContext, fallback: [string, string]): CardNode[] => {
  const src = ctx.photos[0];
  const base: CardNode[] = [{ t: "fill", fill: { type: "linear", angle: 160, stops: [[0, fallback[0]], [1, fallback[1]]] } }];
  if (!src) return base;
  return [
    ...base,
    { t: "image", src, x: 0, y: 0, w: ctx.W, h: ctx.H, frame: ctx.mainFrame, blur: ctx.blur, dim: ctx.dim },
    { t: "fill", y: 0, h: ctx.H * 0.3, fill: { type: "linear", angle: 180, stops: [[0, "rgba(0,0,0,0.5)"], [1, "rgba(0,0,0,0)"]] } },
    { t: "fill", y: ctx.H * 0.4, h: ctx.H * 0.6, fill: { type: "linear", angle: 180, stops: [[0, "rgba(0,0,0,0)"], [0.55, "rgba(0,0,0,0.45)"], [1, "rgba(0,0,0,0.82)"]] } },
  ];
};

// ---------------------------------------------------------------------------

const minimal: CardTemplate = {
  id: "minimal", name: "Minimalista", description: "Muito respiro, uma foto e tipografia serena.", tier: "free",
  palette: { bg: "#f6f3ee", bg2: "#ebe4da", text: "#1f1b17", muted: "rgba(31,27,23,0.66)", accent: "#8a6a4f" },
  fonts: { display: "instrument", body: "inter" }, photoSlots: 1,
  layout(ctx) {
    const { area, palette: p, content: c } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const items: Flow[] = [
      text({ text: c.eyebrow, x: area.left, w, role: "body", weight: 600, size: 22 * k, color: p.accent, upper: true, letterSpacing: 0.22, shadow: p.onPhoto }),
      { gap: 22 * k },
      text({ text: c.title, x: area.left, w, role: "display", size: 104 * k, minSize: 54 * k, maxLines: 3, lineHeight: 1.02, color: p.text, shadow: p.onPhoto }),
      { gap: 18 * k },
      text({ text: c.subtitle, x: area.left, w, role: "body", size: 30 * k, maxLines: 2, color: p.muted, shadow: p.onPhoto }),
      { gap: 14 * k },
      text({ text: [c.dateText, c.togetherText].filter(Boolean).join("  ·  "), x: area.left, w, role: "body", size: 26 * k, maxLines: 2, color: p.muted, shadow: p.onPhoto }),
      { gap: 34 * k },
      text({ text: c.stats.map((s) => `${s.value} ${s.label}`).join("   ·   "), x: area.left, w, role: "body", weight: 500, size: 26 * k, maxLines: 2, color: p.text, shadow: p.onPhoto }),
      { gap: 34 * k },
      text({ text: quoteText(ctx), x: area.left, w, role: "display", italic: true, size: 42 * k, minSize: 30 * k, maxLines: 4, lineHeight: 1.2, color: p.text, shadow: p.onPhoto }),
      { gap: 10 * k },
      text({ text: quoteAuthor(ctx), x: area.left, w, role: "body", size: 22 * k, color: p.muted, shadow: p.onPhoto }),
      { gap: 26 * k },
      text({ text: c.names, x: area.left, w, role: "body", weight: 500, size: 24 * k, color: p.accent, upper: true, letterSpacing: 0.16, shadow: p.onPhoto }),
    ];
    const textH = flowHeight(ctx, items);
    const nodes: CardNode[] = [...ctx.background([{ t: "fill", fill: p.bg }])];
    const hasPhoto = !!ctx.photos[0] && !p.onPhoto;
    if (hasPhoto) {
      const photoH = Math.max(220, area.bottom - area.top - textH - 64 * k);
      nodes.push(...photoNode(ctx, 0, { x: area.left, y: area.top, w, h: photoH }, { r: 6 }));
      nodes.push(...flowDown(ctx, items, area.top + photoH + 56 * k));
    } else {
      nodes.push(...flowUp(ctx, items, area.bottom));
    }
    return nodes;
  },
};

const romantic: CardTemplate = {
  id: "romantic", name: "Romântico sofisticado", description: "Tons profundos, foto em arco e detalhes dourados.", tier: "free",
  palette: { bg: "#2a1520", bg2: "#4c2236", text: "#f6ebdf", muted: "rgba(246,235,223,0.72)", accent: "#d9b98b" },
  fonts: { display: "playfair", body: "inter" }, photoSlots: 1,
  layout(ctx) {
    const { area, palette: p, content: c, W } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const items: Flow[] = [
      text({ text: c.eyebrow, x: area.left, w, role: "body", weight: 500, size: 22 * k, color: p.accent, upper: true, letterSpacing: 0.3, align: "center", shadow: p.onPhoto }),
      { gap: 20 * k },
      text({ text: c.title, x: area.left, w, role: "display", italic: true, size: 86 * k, minSize: 46 * k, maxLines: 3, lineHeight: 1.08, color: p.text, align: "center", shadow: p.onPhoto }),
      { gap: 16 * k },
      text({ text: c.subtitle, x: area.left, w, role: "body", size: 28 * k, maxLines: 2, color: p.muted, align: "center", shadow: p.onPhoto }),
      { gap: 24 * k },
      text({ text: c.togetherText || c.dateText, x: area.left, w, role: "display", italic: true, size: 36 * k, maxLines: 2, color: p.accent, align: "center", shadow: p.onPhoto }),
      { gap: 26 * k },
      text({ text: quoteText(ctx), x: area.left + 30, w: w - 60, role: "display", italic: true, size: 38 * k, minSize: 28 * k, maxLines: 4, lineHeight: 1.25, color: p.text, align: "center", shadow: p.onPhoto }),
      { gap: 10 * k },
      text({ text: quoteAuthor(ctx), x: area.left, w, role: "body", size: 22 * k, color: p.muted, align: "center", shadow: p.onPhoto }),
      { gap: 26 * k },
      text({ text: c.names, x: area.left, w, role: "body", weight: 500, size: 24 * k, color: p.text, upper: true, letterSpacing: 0.24, align: "center", shadow: p.onPhoto }),
    ];
    const textH = flowHeight(ctx, items);
    const nodes: CardNode[] = [...ctx.background([
      { t: "fill", fill: { type: "linear", angle: 170, stops: [[0, p.bg2], [1, p.bg]] } },
      { t: "fill", fill: { type: "radial", cx: 0.5, cy: 0.25, r: 0.7, stops: [[0, "rgba(217,185,139,0.16)"], [1, "rgba(217,185,139,0)"]] } },
    ])];
    if (ctx.photos[0] && !p.onPhoto) {
      const avail = area.bottom - area.top - textH - 60 * k;
      const pw = Math.min(w * 0.78, avail / 1.2);
      const ph = Math.max(200, Math.min(pw * 1.28, avail));
      const px = (W - pw) / 2;
      nodes.push(...photoNode(ctx, 0, { x: px, y: area.top, w: pw, h: ph }, { r: "arch", shadow: 30 }));
      nodes.push(...flowDown(ctx, items, area.top + ph + 50 * k));
    } else {
      nodes.push({ t: "line", x1: W / 2 - 60, y1: area.top + 20, x2: W / 2 + 60, y2: area.top + 20, color: p.accent, width: 2 });
      nodes.push(...flowDown(ctx, items, area.top + Math.max(60, (area.bottom - area.top - textH) / 2)));
    }
    return nodes;
  },
};

const editorial: CardTemplate = {
  id: "editorial", name: "Editorial", description: "Capa de revista: foto ampla e manchete forte.", tier: "free",
  palette: { bg: "#f3ede3", bg2: "#e5dccd", text: "#171310", muted: "rgba(23,19,16,0.64)", accent: "#a2512f" },
  fonts: { display: "instrument", body: "inter" }, photoSlots: 1,
  layout(ctx) {
    const { area, palette: p, content: c, W } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const head: Flow[] = [
      text({ text: c.eyebrow, x: area.left, w, role: "body", weight: 700, size: 22 * k, color: p.accent, upper: true, letterSpacing: 0.18, shadow: p.onPhoto }),
      { gap: 14 * k },
      text({ text: c.title, x: area.left, w, role: "display", size: 118 * k, minSize: 58 * k, maxLines: 3, lineHeight: 0.98, color: p.text, shadow: p.onPhoto }),
      { gap: 18 * k },
      text({ text: c.subtitle || c.togetherText, x: area.left, w, role: "body", size: 30 * k, maxLines: 2, color: p.muted, shadow: p.onPhoto }),
      { gap: 12 * k },
      text({ text: metaLine(ctx), x: area.left, w, role: "body", weight: 500, size: 22 * k, maxLines: 2, color: p.muted, upper: true, letterSpacing: 0.08, shadow: p.onPhoto }),
    ];
    const quote: Flow[] = [
      text({ text: quoteText(ctx), x: area.left, w, role: "display", italic: true, size: 38 * k, minSize: 28 * k, maxLines: 3, lineHeight: 1.2, color: p.text, shadow: p.onPhoto }),
      { gap: 8 * k },
      text({ text: [quoteAuthor(ctx), c.subtitle && c.togetherText ? c.togetherText : ""].filter(Boolean).join("   ·   "), x: area.left, w, role: "body", size: 22 * k, color: p.muted, shadow: p.onPhoto }),
      { gap: 18 * k },
      text({ text: c.names, x: area.left, w, role: "body", weight: 600, size: 22 * k, color: p.text, upper: true, letterSpacing: 0.2, shadow: p.onPhoto }),
    ];
    const stats = statsRow(ctx, { x: area.left - 8, y: 0, w: w + 16, color: p.text, muted: p.muted, align: "left", divider: null, shadow: p.onPhoto, size: 64 });
    const headH = flowHeight(ctx, head);
    const quoteH = flowHeight(ctx, quote);
    const blockH = headH + (stats.height ? stats.height + 40 * k : 0) + (quoteH ? quoteH + 36 * k : 0);
    const nodes: CardNode[] = [...ctx.background([{ t: "fill", fill: p.bg }])];
    let y: number;
    if (ctx.photos[0] && !p.onPhoto) {
      const photoBottom = Math.max(ctx.H * 0.3, area.bottom - blockH - 50 * k);
      nodes.push(...photoNode(ctx, 0, { x: 0, y: 0, w: W, h: photoBottom }));
      nodes.push({ t: "line", x1: area.left, y1: photoBottom + 28 * k, x2: area.right, y2: photoBottom + 28 * k, color: p.text, width: 2, opacity: 0.85 });
      y = photoBottom + 50 * k;
    } else {
      y = area.bottom - blockH;
    }
    const headNodes = flowDown(ctx, head, y);
    nodes.push(...headNodes);
    y += headH + 40 * k;
    if (stats.height) {
      nodes.push(...stats.nodes.map((n) => (n.t === "text" ? { ...n, y: n.y + y } : n)));
      y += stats.height + 36 * k;
    }
    nodes.push(...flowDown(ctx, quote, y));
    return nodes;
  },
};

const polaroid: CardTemplate = {
  id: "polaroid", name: "Polaroid", description: "Fotos instantâneas com legendas à mão.", tier: "free",
  palette: { bg: "#ece4d6", bg2: "#ddd2bf", text: "#2b2520", muted: "rgba(43,37,32,0.66)", accent: "#b04a3a" },
  fonts: { display: "caveat", body: "inter" }, photoSlots: 3,
  layout(ctx) {
    const { area, palette: p, content: c, W } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const nodes: CardNode[] = [...ctx.background([
      { t: "fill", fill: p.bg },
      { t: "fill", fill: { type: "radial", cx: 0.5, cy: 0.45, r: 0.8, stops: [[0, "rgba(255,255,255,0.35)"], [1, "rgba(0,0,0,0.06)"]] } },
    ])];
    const top: Flow[] = [
      text({ text: c.title, x: area.left, w, role: "display", weight: 700, size: 96 * k, minSize: 54 * k, maxLines: 2, lineHeight: 1, color: p.text, align: "center", shadow: p.onPhoto }),
      { gap: 8 * k },
      text({ text: [c.dateText, c.togetherText].filter(Boolean).join("  ·  "), x: area.left, w, role: "body", size: 24 * k, maxLines: 2, color: p.muted, align: "center", shadow: p.onPhoto }),
    ];
    const bottom: Flow[] = [
      text({ text: quoteText(ctx), x: area.left + 20, w: w - 40, role: "display", size: 50 * k, minSize: 34 * k, maxLines: 3, lineHeight: 1.1, color: p.text, align: "center", shadow: p.onPhoto }),
      { gap: 8 * k },
      text({ text: quoteAuthor(ctx), x: area.left, w, role: "display", size: 34 * k, color: p.muted, align: "center", shadow: p.onPhoto }),
      { gap: 16 * k },
      text({ text: c.stats.map((s) => `${s.value} ${s.label}`).join("  ·  "), x: area.left, w, role: "body", weight: 500, size: 22 * k, maxLines: 2, color: p.muted, align: "center", upper: true, letterSpacing: 0.08, shadow: p.onPhoto }),
      { gap: 12 * k },
      text({ text: c.names, x: area.left, w, role: "display", weight: 700, size: 42 * k, color: p.accent, align: "center", shadow: p.onPhoto }),
    ];
    const topH = flowHeight(ctx, top);
    const bottomH = flowHeight(ctx, bottom);
    nodes.push(...flowDown(ctx, top, area.top));
    const zoneTop = area.top + topH + 50 * k;
    const zoneBottom = area.bottom - bottomH - 50 * k;
    const zoneH = zoneBottom - zoneTop;
    if (ctx.photos.length && zoneH > 200) {
      const border = { color: "#fbfaf7", top: 26 * k, side: 26 * k, bottom: 110 * k };
      const pw = Math.min(w * 0.74, (zoneH - border.top - border.bottom) / 1.05);
      const ph = pw * 1.05;
      const cx = W / 2;
      const cy = zoneTop + zoneH / 2 - (border.bottom - border.top) / 2;
      if (ctx.photos[2]) nodes.push(...photoNode(ctx, 2, { x: cx - pw / 2 - pw * 0.22, y: cy - ph / 2 + 30, w: pw * 0.8, h: ph * 0.8 }, { border, rotate: -9, shadow: 24 }));
      if (ctx.photos[1]) nodes.push(...photoNode(ctx, 1, { x: cx - pw / 2 + pw * 0.38, y: cy - ph / 2 - 20, w: pw * 0.8, h: ph * 0.8 }, { border, rotate: 8, shadow: 24 }));
      nodes.push(...photoNode(ctx, 0, { x: cx - pw / 2, y: cy - ph / 2, w: pw, h: ph }, { border, rotate: -2.5, shadow: 30 }));
      const caption = c.memoryTitle || c.subtitle;
      if (caption) {
        nodes.push(text({ text: caption, x: cx - pw / 2, y: cy + ph / 2 + border.bottom / 2, w: pw, anchor: "middle", role: "display", size: 46 * k, minSize: 30 * k, maxLines: 1, color: "#2b2520", align: "center", rotate: -2.5 }));
      }
    }
    nodes.push(...flowUp(ctx, bottom, area.bottom));
    return nodes;
  },
};

const album: CardTemplate = {
  id: "album", name: "Álbum", description: "Grade de fotos com o resumo do período.", tier: "free",
  palette: { bg: "#141210", bg2: "#221d19", text: "#f4efe8", muted: "rgba(244,239,232,0.68)", accent: "#c9a27e" },
  fonts: { display: "instrument", body: "inter" }, photoSlots: 4,
  layout(ctx) {
    const { area, palette: p, content: c } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const items: Flow[] = [
      text({ text: c.eyebrow, x: area.left, w, role: "body", weight: 600, size: 22 * k, color: p.accent, upper: true, letterSpacing: 0.22, shadow: p.onPhoto }),
      { gap: 14 * k },
      text({ text: c.title, x: area.left, w, role: "display", size: 92 * k, minSize: 50 * k, maxLines: 2, lineHeight: 1.02, color: p.text, shadow: p.onPhoto }),
      { gap: 12 * k },
      text({ text: [c.dateText, c.togetherText].filter(Boolean).join("  ·  "), x: area.left, w, role: "body", size: 26 * k, maxLines: 2, color: p.muted, shadow: p.onPhoto }),
      { gap: 20 * k },
      text({ text: quoteText(ctx), x: area.left, w, role: "display", italic: true, size: 36 * k, minSize: 28 * k, maxLines: 3, lineHeight: 1.2, color: p.text, shadow: p.onPhoto }),
      { gap: 8 * k },
      text({ text: [quoteAuthor(ctx), c.names].filter(Boolean).join("   ·   "), x: area.left, w, role: "body", size: 22 * k, color: p.muted, shadow: p.onPhoto }),
    ];
    const stats = statsRow(ctx, { x: area.left - 8, y: 0, w: w + 16, color: p.text, muted: p.muted, align: "left", shadow: p.onPhoto, size: 58 });
    const textH = flowHeight(ctx, items) + (stats.height ? stats.height + 34 * k : 0);
    const nodes: CardNode[] = [...ctx.background([{ t: "fill", fill: { type: "linear", angle: 180, stops: [[0, p.bg2], [1, p.bg]] } }])];
    const photos = ctx.photos.slice(0, 4);
    let y = area.top;
    if (photos.length && !p.onPhoto) {
      const gridH = Math.max(260, area.bottom - area.top - textH - 54 * k);
      const g = 14;
      const cells: { x: number; y: number; w: number; h: number }[] = [];
      if (photos.length === 1) cells.push({ x: area.left, y, w, h: gridH });
      else if (photos.length === 2) cells.push({ x: area.left, y, w, h: (gridH - g) * 0.58 }, { x: area.left, y: y + (gridH - g) * 0.58 + g, w, h: (gridH - g) * 0.42 });
      else if (photos.length === 3) {
        const top = (gridH - g) * 0.58;
        cells.push({ x: area.left, y, w, h: top }, { x: area.left, y: y + top + g, w: (w - g) / 2, h: gridH - top - g }, { x: area.left + (w + g) / 2, y: y + top + g, w: (w - g) / 2, h: gridH - top - g });
      } else {
        const hw = (w - g) / 2;
        const hh = (gridH - g) / 2;
        cells.push({ x: area.left, y, w: hw, h: hh }, { x: area.left + hw + g, y, w: hw, h: hh },
          { x: area.left, y: y + hh + g, w: hw, h: hh }, { x: area.left + hw + g, y: y + hh + g, w: hw, h: hh });
      }
      cells.forEach((cell, i) => nodes.push(...photoNode(ctx, i, cell, { r: 18 })));
      y += gridH + 48 * k;
    } else {
      y = area.bottom - textH;
    }
    nodes.push(...flowDown(ctx, items, y));
    if (stats.height) {
      const sy = y + flowHeight(ctx, items) + 34 * k;
      nodes.push(...stats.nodes.map((n) => (n.t === "text" ? { ...n, y: n.y + sy } : n)));
    }
    return nodes;
  },
};

const collage: CardTemplate = {
  id: "collage", name: "Colagem", description: "Fotos sobrepostas com título marcante.", tier: "premium",
  palette: { bg: "#d8c9b8", bg2: "#c7b49f", text: "#1b1714", muted: "rgba(27,23,20,0.7)", accent: "#7b3b2a" },
  fonts: { display: "grotesk", body: "inter" }, photoSlots: 4,
  layout(ctx) {
    const { area, palette: p, content: c, W } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const nodes: CardNode[] = [...ctx.background([{ t: "fill", fill: { type: "linear", angle: 135, stops: [[0, p.bg], [1, p.bg2]] } }])];
    const top: Flow[] = [
      text({ text: c.eyebrow, x: area.left, w, role: "body", weight: 600, size: 22 * k, color: p.accent, upper: true, letterSpacing: 0.2, shadow: p.onPhoto }),
      { gap: 10 * k },
      text({ text: c.title, x: area.left, w, role: "display", weight: 700, size: 108 * k, minSize: 56 * k, maxLines: 3, lineHeight: 0.95, color: p.text, letterSpacing: -0.02, shadow: p.onPhoto }),
    ];
    const bottom: Flow[] = [
      text({ text: quoteText(ctx), x: area.left, w, role: "body", weight: 500, size: 34 * k, minSize: 26 * k, maxLines: 3, lineHeight: 1.25, color: p.text, shadow: p.onPhoto }),
      { gap: 8 * k },
      text({ text: quoteAuthor(ctx), x: area.left, w, role: "body", size: 22 * k, color: p.muted, shadow: p.onPhoto }),
      { gap: 18 * k },
      text({ text: [c.dateText, c.togetherText].filter(Boolean).join("  ·  "), x: area.left, w, role: "body", weight: 500, size: 24 * k, maxLines: 2, color: p.text, shadow: p.onPhoto }),
      { gap: 10 * k },
      text({ text: c.stats.map((s) => `${s.value} ${s.label}`).join("  /  "), x: area.left, w, role: "body", weight: 700, size: 24 * k, maxLines: 2, color: p.accent, upper: true, letterSpacing: 0.06, shadow: p.onPhoto }),
      { gap: 10 * k },
      text({ text: c.names, x: area.left, w, role: "body", weight: 700, size: 24 * k, color: p.text, upper: true, letterSpacing: 0.16, shadow: p.onPhoto }),
    ];
    const topH = flowHeight(ctx, top);
    const bottomH = flowHeight(ctx, bottom);
    nodes.push(...flowDown(ctx, top, area.top));
    const zoneTop = area.top + topH + 40 * k;
    const zoneH = area.bottom - bottomH - 40 * k - zoneTop;
    const photos = ctx.photos.slice(0, 4);
    if (photos.length && zoneH > 220) {
      const border = { color: "#ffffff", top: 14, side: 14, bottom: 14 };
      const slots = [
        { x: 0.08, y: 0.04, w: 0.58, h: 0.62, r: -4 },
        { x: 0.42, y: 0.1, w: 0.5, h: 0.5, r: 5 },
        { x: 0.12, y: 0.5, w: 0.46, h: 0.46, r: 3 },
        { x: 0.5, y: 0.52, w: 0.42, h: 0.42, r: -6 },
      ];
      const order = photos.length === 1 ? [{ x: 0.1, y: 0.04, w: 0.8, h: 0.9, r: -2 }] : slots.slice(0, photos.length);
      order.forEach((s, i) => nodes.push(...photoNode(ctx, i, {
        x: (W - w) / 2 + s.x * w, y: zoneTop + s.y * zoneH, w: s.w * w, h: s.h * zoneH,
      }, { border, rotate: s.r, shadow: 26 })));
    }
    nodes.push(...flowUp(ctx, bottom, area.bottom));
    return nodes;
  },
};

const cinematic: CardTemplate = {
  id: "cinematic", name: "Cinematográfico", description: "Faixas de cinema e legenda como de filme.", tier: "premium",
  palette: { bg: "#0b0b0c", bg2: "#2a2523", text: "#ffffff", muted: "rgba(255,255,255,0.75)", accent: "#f1d48a", onPhoto: true },
  fonts: { display: "grotesk", body: "inter" }, photoSlots: 1,
  layout(ctx) {
    const { area, palette: p, content: c, H } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const bar = Math.max(H * 0.1, ctx.format.safe.top * 0.8);
    const nodes: CardNode[] = [
      ...ctx.background(fullBleedPhoto(ctx, [p.bg2, p.bg])),
      { t: "fill", y: 0, h: bar, fill: "#000000" },
      { t: "fill", y: H - bar, h: bar, fill: "#000000" },
    ];
    const center: Flow[] = [
      text({ text: c.eyebrow, x: area.left, w, role: "body", weight: 500, size: 22 * k, color: p.accent, upper: true, letterSpacing: 0.4, align: "center", shadow: true }),
      { gap: 22 * k },
      text({ text: c.title, x: area.left, w, role: "display", weight: 500, size: 70 * k, minSize: 40 * k, maxLines: 3, lineHeight: 1.12, color: p.text, upper: true, letterSpacing: 0.16, align: "center", shadow: true }),
      { gap: 20 * k },
      text({ text: [c.dateText, c.togetherText].filter(Boolean).join("   ·   "), x: area.left, w, role: "body", size: 24 * k, maxLines: 2, color: p.muted, upper: true, letterSpacing: 0.14, align: "center", shadow: true }),
      { gap: 28 * k },
      text({ text: c.stats.map((s) => `${s.value} ${s.label}`).join("   ·   "), x: area.left, w, role: "body", weight: 500, size: 22 * k, maxLines: 2, color: p.text, upper: true, letterSpacing: 0.12, align: "center", shadow: true }),
    ];
    const subtitle: Flow[] = [
      text({ text: c.quote ? c.quote.text : "", x: area.left + 20, w: w - 40, role: "body", italic: false, weight: 500, size: 36 * k, minSize: 26 * k, maxLines: 3, lineHeight: 1.3, color: "#fff6d6", align: "center", shadow: true }),
      { gap: 10 * k },
      text({ text: c.quote?.author ? `— ${c.quote.author}` : c.names, x: area.left, w, role: "body", size: 22 * k, color: p.muted, align: "center", upper: true, letterSpacing: 0.2, shadow: true }),
    ];
    const subH = flowHeight(ctx, subtitle);
    const centerH = flowHeight(ctx, center);
    const top = Math.max(area.top, area.top + (area.bottom - area.top - subH - centerH) * 0.45);
    nodes.push(...flowDown(ctx, center, top));
    nodes.push(...flowUp(ctx, subtitle, area.bottom));
    return nodes;
  },
};

const vintage: CardTemplate = {
  id: "vintage", name: "Vintage", description: "Papel antigo, foto sépia e máquina de escrever.", tier: "premium",
  palette: { bg: "#e9dcc3", bg2: "#d6c3a0", text: "#3a2a1b", muted: "rgba(58,42,27,0.72)", accent: "#9c4a2f" },
  fonts: { display: "playfair", body: "mono" }, photoSlots: 1,
  layout(ctx) {
    const { area, palette: p, content: c, W } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const nodes: CardNode[] = [...ctx.background([
      { t: "fill", fill: p.bg },
      { t: "fill", fill: { type: "radial", cx: 0.5, cy: 0.5, r: 0.75, stops: [[0.55, "rgba(0,0,0,0)"], [1, "rgba(80,50,20,0.28)"]] } },
    ])];
    const items: Flow[] = [
      text({ text: c.dateText, x: area.left, w, role: "body", weight: 500, size: 24 * k, color: p.accent, upper: true, letterSpacing: 0.18, align: "center", shadow: p.onPhoto }),
      { gap: 18 * k },
      text({ text: c.title, x: area.left, w, role: "display", italic: true, size: 84 * k, minSize: 46 * k, maxLines: 3, lineHeight: 1.06, color: p.text, align: "center", shadow: p.onPhoto }),
      { gap: 16 * k },
      text({ text: c.subtitle || c.togetherText, x: area.left, w, role: "body", size: 26 * k, maxLines: 2, color: p.muted, align: "center", shadow: p.onPhoto }),
      { gap: 26 * k },
      text({ text: c.stats.map((s) => `${s.value} ${s.label}`).join(" · "), x: area.left, w, role: "body", size: 22 * k, maxLines: 2, color: p.text, align: "center", shadow: p.onPhoto }),
      { gap: 26 * k },
      text({ text: quoteText(ctx), x: area.left + 20, w: w - 40, role: "body", size: 28 * k, minSize: 22 * k, maxLines: 5, lineHeight: 1.45, color: p.text, align: "center", shadow: p.onPhoto }),
      { gap: 10 * k },
      text({ text: [quoteAuthor(ctx), c.names].filter(Boolean).join("  ·  "), x: area.left, w, role: "body", size: 22 * k, color: p.muted, align: "center", shadow: p.onPhoto }),
    ];
    const textH = flowHeight(ctx, items);
    if (ctx.photos[0] && !p.onPhoto) {
      const border = { color: "#f6efe0", top: 22 * k, side: 22 * k, bottom: 22 * k };
      const avail = area.bottom - area.top - textH - 70 * k - border.top - border.bottom;
      const pw = Math.min(w * 0.82, avail / 1.05);
      const ph = Math.max(200, Math.min(pw * 1.1, avail));
      nodes.push(...photoNode(ctx, 0, { x: (W - pw) / 2, y: area.top + border.top, w: pw, h: ph }, { border, tone: "sepia", rotate: -1.2, shadow: 22 }));
      nodes.push(...flowDown(ctx, items, area.top + ph + border.top + border.bottom + 56 * k));
    } else {
      nodes.push(...flowDown(ctx, items, area.top + Math.max(0, (area.bottom - area.top - textH) / 2)));
    }
    return nodes;
  },
};

const modern: CardTemplate = {
  id: "modern", name: "Moderno", description: "Foto em tela cheia e números em destaque.", tier: "free",
  palette: { bg: "#101317", bg2: "#2b3440", text: "#ffffff", muted: "rgba(255,255,255,0.78)", accent: "#ffd29d", onPhoto: true },
  fonts: { display: "grotesk", body: "grotesk" }, photoSlots: 1,
  layout(ctx) {
    const { area, palette: p, content: c } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const nodes: CardNode[] = [...ctx.background(fullBleedPhoto(ctx, [p.bg2, p.bg]))];
    // Etiqueta no topo.
    if (c.eyebrow) {
      const tag = text({ text: c.eyebrow, x: area.left + 24, y: area.top + 14, w: w - 48, role: "body", weight: 700, size: 22 * k, maxLines: 1, color: p.text, upper: true, letterSpacing: 0.16, shadow: p.onPhoto });
      const tw = Math.min(w, ctx.measure(tag).width + 48);
      nodes.push({ t: "rect", x: area.left, y: area.top, w: tw, h: 22 * k + 30, r: 40, fill: "rgba(255,255,255,0.16)", stroke: { width: 1.5, color: "rgba(255,255,255,0.35)" } });
      nodes.push(tag);
    }
    const bottom: Flow[] = [
      text({ text: c.title, x: area.left, w, role: "display", weight: 700, size: 112 * k, minSize: 56 * k, maxLines: 3, lineHeight: 0.98, letterSpacing: -0.02, color: p.text, shadow: p.onPhoto }),
      { gap: 18 * k },
      text({ text: [c.dateText, c.togetherText].filter(Boolean).join("  ·  "), x: area.left, w, role: "body", weight: 500, size: 28 * k, maxLines: 2, color: p.muted, shadow: p.onPhoto }),
      { gap: 24 * k },
      text({ text: quoteText(ctx), x: area.left, w, role: "body", size: 32 * k, minSize: 24 * k, maxLines: 3, lineHeight: 1.3, color: p.text, shadow: p.onPhoto }),
      { gap: 8 * k },
      text({ text: [quoteAuthor(ctx), c.names].filter(Boolean).join("   ·   "), x: area.left, w, role: "body", weight: 500, size: 22 * k, color: p.muted, upper: true, letterSpacing: 0.1, shadow: p.onPhoto }),
    ];
    // Números em "pílulas".
    const stats = c.stats.slice(0, 3);
    const pillH = stats.length ? 118 * k : 0;
    const textBottom = area.bottom - (pillH ? pillH + 32 * k : 0);
    nodes.push(...flowUp(ctx, bottom, textBottom));
    if (stats.length) {
      const g = 14;
      const pw = (w - g * (stats.length - 1)) / stats.length;
      stats.forEach((s, i) => {
        const x = area.left + i * (pw + g);
        const y = area.bottom - pillH;
        nodes.push({ t: "rect", x, y, w: pw, h: pillH, r: 28, fill: "rgba(255,255,255,0.14)", stroke: { width: 1.5, color: "rgba(255,255,255,0.28)" } });
        nodes.push(text({ text: s.value, x: x + 22, y: y + 18 * k, w: pw - 44, role: "display", weight: 700, size: 50 * k, minSize: 30 * k, maxLines: 1, color: p.accent, shadow: p.onPhoto }));
        nodes.push(text({ text: s.label, x: x + 22, y: y + 76 * k, w: pw - 44, role: "body", weight: 500, size: 20 * k, maxLines: 1, color: p.text, upper: true, letterSpacing: 0.06, shadow: p.onPhoto }));
      });
    }
    return nodes;
  },
};

const typographic: CardTemplate = {
  id: "typographic", name: "Tipográfico", description: "Só tipografia: um número grande conta a história.", tier: "free",
  palette: { bg: "#151413", bg2: "#2a2724", text: "#f5f2ec", muted: "rgba(245,242,236,0.66)", accent: "#e9b872" },
  fonts: { display: "playfair", body: "inter" }, photoSlots: 0,
  layout(ctx) {
    const { area, palette: p, content: c } = ctx;
    const k = scale(ctx);
    const w = area.right - area.left;
    const nodes: CardNode[] = [...ctx.background([{ t: "fill", fill: p.bg }])];
    const items: Flow[] = [
      text({ text: c.eyebrow, x: area.left, w, role: "body", weight: 600, size: 24 * k, color: p.accent, upper: true, letterSpacing: 0.3, shadow: p.onPhoto }),
      { gap: 10 * k },
      text({ text: c.big?.value ?? "", x: area.left - 6, w: w + 12, role: "display", weight: 700, size: 380 * k, minSize: 150 * k, maxLines: 1, lineHeight: 1, color: p.text, letterSpacing: -0.03, shadow: p.onPhoto }),
      { gap: 0 },
      text({ text: c.big?.label ?? "", x: area.left, w, role: "display", italic: true, size: 64 * k, maxLines: 1, color: p.accent, shadow: p.onPhoto }),
      { gap: 44 * k },
      text({ text: c.title, x: area.left, w, role: "display", size: 66 * k, minSize: 40 * k, maxLines: 3, lineHeight: 1.08, color: p.text, shadow: p.onPhoto }),
      { gap: 16 * k },
      text({ text: [c.dateText, c.togetherText].filter(Boolean).join("  ·  "), x: area.left, w, role: "body", size: 26 * k, maxLines: 2, color: p.muted, shadow: p.onPhoto }),
      { gap: 36 * k },
      text({ text: c.stats.filter((s) => s.value !== c.big?.value || s.label !== c.big?.label).map((s) => `${s.value} ${s.label}`).join("\n"), x: area.left, w, role: "body", weight: 500, size: 30 * k, maxLines: 4, lineHeight: 1.5, color: p.text, shadow: p.onPhoto }),
      { gap: 36 * k },
      text({ text: quoteText(ctx), x: area.left, w, role: "display", italic: true, size: 38 * k, minSize: 28 * k, maxLines: 3, lineHeight: 1.2, color: p.text, shadow: p.onPhoto }),
      { gap: 12 * k },
      text({ text: [quoteAuthor(ctx), c.names].filter(Boolean).join("   ·   "), x: area.left, w, role: "body", weight: 500, size: 22 * k, color: p.muted, upper: true, letterSpacing: 0.14, shadow: p.onPhoto }),
    ];
    const h = flowHeight(ctx, items);
    nodes.push({ t: "line", x1: area.left, y1: area.top, x2: area.left + 120, y2: area.top, color: p.accent, width: 4 });
    nodes.push(...flowDown(ctx, items, area.top + Math.max(40, (area.bottom - area.top - h) / 2)));
    return nodes;
  },
};

export const TEMPLATES: CardTemplate[] = [
  editorial, minimal, romantic, modern, polaroid, album, typographic, collage, cinematic, vintage,
];

export const TEMPLATE_BY_ID = new Map<TemplateId, CardTemplate>(TEMPLATES.map((t) => [t.id, t]));
export const TEMPLATE_IDS = TEMPLATES.map((t) => t.id);
