import { formatDayShort } from "@/lib/format";
import type { RecapData, RecapMemory, RecapPhoto, RecapQuote } from "@/lib/recap/types";
import { BRAND } from "./brand";
import type { CardConfig, CardContent, DeckSlide, FontId, TemplateId } from "./types";

export interface ResolvedSelection {
  photos: RecapPhoto[];
  memory: RecapMemory | null;
  quote: RecapQuote | null;
}

const nf = new Intl.NumberFormat("pt-BR");

function rangeText(from: string, to: string): string {
  if (from === to) return formatDayShort(from, true);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${formatDayShort(from, !sameYear)} – ${formatDayShort(to, true)}`;
}

function capitalize(s: string): string {
  return s ? s[0].toLocaleUpperCase("pt-BR") + s.slice(1) : s;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;
}

/**
 * Monta o conteúdo do card com dados reais e aplica as escolhas de
 * privacidade: o que estiver desligado simplesmente não entra na imagem.
 */
export function buildCardContent(data: RecapData, sel: ResolvedSelection, config: CardConfig): CardContent {
  const { show, texts } = config;
  const stats: CardContent["stats"] = [];
  const push = (n: number, one: string, many: string) => { if (n > 0) stats.push({ value: nf.format(n), label: n === 1 ? one : many }); };
  push(data.stats.encounters, "encontro", "encontros");
  push(data.stats.photos, "foto", "fotos");
  push(data.stats.places, "lugar", "lugares");
  push(data.stats.dreamsDone, "sonho realizado", "sonhos realizados");
  if (stats.length < 4) push(data.stats.notes, "notinha", "notinhas");

  const day = data.milestone?.day ?? (data.request.kind === "memory" ? sel.memory?.day ?? data.memories[0]?.day : undefined);
  const dateText = data.range ? rangeText(data.range.from, data.range.to) : day ? formatDayShort(day, true) : "";
  const together = data.together ? `${data.together.text} ${data.shared ? "juntos" : "de história"}` : "";

  const title = capitalize(data.milestone?.title ?? data.label);
  const subtitle = data.milestone?.subtitle || (sel.memory && data.request.kind !== "memory" ? sel.memory.title : "");
  const big = data.milestone
    ? { value: data.milestone.big, label: data.milestone.bigLabel }
    : data.together && (data.request.kind === "all" || data.request.kind === "anniversary")
      ? { value: nf.format(data.together.days), label: data.shared ? "dias juntos" : "dias de história" }
      : stats[0] ? { value: stats[0].value, label: stats[0].label } : null;

  // Uma frase digitada pelo usuário substitui a frase escolhida.
  const phrase = texts.phrase !== undefined ? texts.phrase.trim() : null;
  const quote = !show.quote ? null
    : phrase !== null ? (phrase ? { text: phrase, author: "" } : null)
    : sel.quote ? { text: sel.quote.text, author: show.names ? sel.quote.authorName : "" } : null;

  const places = show.places ? data.places.slice(0, 3).map((p) => p.name) : [];

  return {
    eyebrow: texts.eyebrow ?? `${data.kindLabel}`.toLocaleUpperCase("pt-BR"),
    title: texts.title ?? title,
    subtitle: texts.subtitle ?? subtitle,
    dateText: show.dates ? dateText : "",
    togetherText: show.together ? together : "",
    names: show.names ? joinNames(data.names) : "",
    stats: show.stats ? stats.slice(0, 4) : [],
    quote,
    photos: sel.photos.map((p) => p.src),
    memoryTitle: sel.memory?.title ?? "",
    places,
    big: show.stats || data.milestone ? big : null,
    brand: show.brand ? { name: BRAND.name, url: config.brand.style === "name-url" ? BRAND.url : "" } : null,
  };
}

/**
 * Sequência de cards (carrossel). Cada slide é só uma variação do conteúdo,
 * desenhada pelo mesmo modelo; as durações já preparam um futuro vídeo.
 */
export function buildDeck(content: CardContent): DeckSlide[] {
  const slides: DeckSlide[] = [];
  const photo = (i: number) => (content.photos.length ? [content.photos[i % content.photos.length], ...content.photos.filter((_, j) => j !== i % content.photos.length)] : []);
  const blank = { quote: null, stats: [] as CardContent["stats"], big: null };

  slides.push({ id: "cover", label: "Capa", durationMs: 3500, transition: "fade",
    content: { ...content, quote: null, stats: [] } });
  if (content.stats.length) {
    slides.push({ id: "numbers", label: "Em números", durationMs: 3500, transition: "slide",
      content: { ...content, ...blank, stats: content.stats, big: content.big, eyebrow: "EM NÚMEROS", subtitle: "", photos: photo(1) } });
  }
  if (content.memoryTitle && content.photos.length > 2) {
    slides.push({ id: "moment", label: "Momento", durationMs: 3000, transition: "zoom",
      content: { ...content, ...blank, eyebrow: "MOMENTO EM DESTAQUE", title: content.memoryTitle, subtitle: "", photos: photo(2) } });
  }
  if (content.quote) {
    slides.push({ id: "quote", label: "Frase", durationMs: 4000, transition: "fade",
      content: { ...content, ...blank, quote: content.quote, subtitle: "", photos: photo(3) } });
  }
  if (content.togetherText || content.names) {
    slides.push({ id: "closing", label: "Fechamento", durationMs: 3000, transition: "fade",
      content: { ...content, ...blank, eyebrow: "", title: content.names || content.title,
        subtitle: content.togetherText, photos: photo(content.photos.length - 1) } });
  }
  return slides;
}

/** Legenda sugerida (editável) para colar na rede social. */
export function buildCaption(c: CardContent): string {
  const parts = [c.title];
  if (c.togetherText) parts.push(c.togetherText);
  if (c.stats.length) parts.push(c.stats.slice(0, 3).map((s) => `${s.value} ${s.label}`).join(" · "));
  if (c.quote) parts.push(`“${c.quote.text}”`);
  return parts.join("\n");
}

export function defaultConfig(templateId: TemplateId = "editorial"): CardConfig {
  return {
    templateId,
    format: "story",
    background: { mode: "template", color: "#1f1a17", color2: "#6b4f3f", angle: 160 },
    photoFrame: { zoom: 1, x: 0, y: 0 },
    blur: 0,
    dim: 0.25,
    textColor: "auto",
    accentColor: null,
    fontDisplay: null,
    fontBody: null,
    show: { stats: true, names: true, quote: true, dates: true, together: true, places: true, brand: true },
    brand: { position: "bottom", style: "name" },
    texts: {},
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const FONTS: FontId[] = ["instrument", "playfair", "inter", "grotesk", "caveat", "mono"];
const clamp = (n: unknown, min: number, max: number, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;

/** Parte de estilo salva em presets (sem textos nem fotos, que são do conteúdo). */
export function presetFromConfig(c: CardConfig): Omit<CardConfig, "texts"> {
  const style: Omit<CardConfig, "texts"> & { texts?: CardConfig["texts"] } = { ...c };
  delete style.texts;
  return { ...style, background: { ...style.background, mode: style.background.mode === "upload" ? "template" : style.background.mode } };
}

/** Lê um preset salvo validando cada campo (nunca confia no JSON). */
export function configFromPreset(raw: unknown, templates: TemplateId[], base: CardConfig): CardConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bg = (r.background ?? {}) as Record<string, unknown>;
  const frame = (r.photoFrame ?? {}) as Record<string, unknown>;
  const show = (r.show ?? {}) as Record<string, unknown>;
  const brand = (r.brand ?? {}) as Record<string, unknown>;
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    templateId: templates.includes(r.templateId as TemplateId) ? (r.templateId as TemplateId) : base.templateId,
    format: ["story", "portrait", "square"].includes(r.format as string) ? (r.format as CardConfig["format"]) : base.format,
    background: {
      mode: ["template", "solid", "gradient", "photo"].includes(bg.mode as string) ? (bg.mode as CardConfig["background"]["mode"]) : "template",
      color: HEX.test(String(bg.color)) ? String(bg.color) : base.background.color,
      color2: HEX.test(String(bg.color2)) ? String(bg.color2) : base.background.color2,
      angle: clamp(bg.angle, 0, 360, base.background.angle),
    },
    photoFrame: { zoom: clamp(frame.zoom, 1, 3, 1), x: clamp(frame.x, -1, 1, 0), y: clamp(frame.y, -1, 1, 0) },
    blur: clamp(r.blur, 0, 40, base.blur),
    dim: clamp(r.dim, 0, 0.8, base.dim),
    textColor: r.textColor === "auto" || HEX.test(String(r.textColor)) ? (r.textColor as string) : "auto",
    accentColor: HEX.test(String(r.accentColor)) ? String(r.accentColor) : null,
    fontDisplay: FONTS.includes(r.fontDisplay as FontId) ? (r.fontDisplay as FontId) : null,
    fontBody: FONTS.includes(r.fontBody as FontId) ? (r.fontBody as FontId) : null,
    show: {
      stats: bool(show.stats, true), names: bool(show.names, true), quote: bool(show.quote, true),
      dates: bool(show.dates, true), together: bool(show.together, true), places: bool(show.places, true),
      brand: bool(show.brand, true),
    },
    brand: {
      position: brand.position === "top" ? "top" : "bottom",
      style: brand.style === "name-url" ? "name-url" : "name",
    },
    texts: base.texts,
  };
}
