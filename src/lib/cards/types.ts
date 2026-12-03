/**
 * Tipos do editor de cards. Camadas (ver lib/recap/types.ts):
 *   RecapData + seleção -> CardContent (content.ts, aplica privacidade)
 *   -> template.layout() -> CardNode[] (cena) -> renderizador (render-canvas.ts)
 * A cena é uma descrição pura (sem DOM), então um renderizador de vídeo
 * futuro pode reaproveitar exatamente as mesmas cenas e só animar entre elas.
 */

export type FormatId = "story" | "portrait" | "square";

export interface CardFormat {
  id: FormatId;
  label: string;
  hint: string;
  width: number;
  height: number;
  /** Área segura: o que fica coberto por elementos da interface das redes. */
  safe: { top: number; bottom: number; side: number };
}

export type TemplateId =
  | "minimal" | "romantic" | "editorial" | "polaroid" | "album"
  | "collage" | "cinematic" | "vintage" | "modern" | "typographic";

export type FontId = "instrument" | "playfair" | "inter" | "grotesk" | "caveat" | "mono";

export type BackgroundMode = "template" | "solid" | "gradient" | "photo" | "upload";

export interface CardConfig {
  templateId: TemplateId;
  format: FormatId;
  background: { mode: BackgroundMode; color: string; color2: string; angle: number };
  /** Enquadramento da foto principal: zoom 1–3, deslocamento -1..1. */
  photoFrame: { zoom: number; x: number; y: number };
  /** Desfoque (0–40) e escurecimento (0–0.8) da foto de fundo. */
  blur: number;
  dim: number;
  /** "auto" escolhe claro/escuro pelo fundo para manter a leitura. */
  textColor: "auto" | string;
  accentColor: string | null;
  fontDisplay: FontId | null;
  fontBody: FontId | null;
  show: {
    stats: boolean;
    names: boolean;
    quote: boolean;
    dates: boolean;
    together: boolean;
    places: boolean;
    brand: boolean;
  };
  brand: { position: "bottom" | "top"; style: "name" | "name-url" };
  /** Textos editados pelo usuário (não entram em presets). */
  texts: { eyebrow?: string; title?: string; subtitle?: string; phrase?: string };
}

/** Conteúdo final do card, já filtrado pelas escolhas de privacidade. */
export interface CardContent {
  eyebrow: string;
  title: string;
  subtitle: string;
  /** Período ou data, ex.: "1 – 31 dez 2026". */
  dateText: string;
  /** "2 anos, 3 meses e 4 dias juntos". */
  togetherText: string;
  names: string;
  stats: { value: string; label: string }[];
  quote: { text: string; author: string } | null;
  photos: string[];
  memoryTitle: string;
  places: string[];
  big: { value: string; label: string } | null;
  brand: { name: string; url: string } | null;
}

export type Fill =
  | string
  | { type: "linear"; angle: number; stops: [number, string][] }
  | { type: "radial"; cx: number; cy: number; r: number; stops: [number, string][] };

export type CardNode =
  | { t: "fill"; fill: Fill; x?: number; y?: number; w?: number; h?: number; opacity?: number }
  | {
      t: "rect"; x: number; y: number; w: number; h: number; r?: number; fill: Fill;
      stroke?: { width: number; color: string }; shadow?: number; rotate?: number; opacity?: number;
    }
  | {
      t: "image"; src: string; x: number; y: number; w: number; h: number;
      /** Raio dos cantos; "arch" = topo em arco. */
      r?: number | "arch";
      frame?: { zoom: number; x: number; y: number };
      blur?: number; dim?: number; tone?: "sepia" | "mono";
      rotate?: number; shadow?: number;
      /** Moldura (ex.: polaroid): espessura por lado. */
      border?: { color: string; top: number; side: number; bottom: number };
    }
  | {
      t: "text"; text: string; x: number; y: number; w: number;
      /** Altura máxima: o texto diminui até caber (até minSize). */
      h?: number;
      anchor?: "top" | "middle" | "bottom";
      align?: "left" | "center" | "right";
      role: "display" | "body";
      weight?: number; italic?: boolean;
      size: number; minSize?: number; lineHeight?: number;
      color: string; opacity?: number;
      maxLines?: number; letterSpacing?: number; upper?: boolean;
      /** Sombra suave para leitura sobre fotos. */
      shadow?: boolean;
      rotate?: number;
    }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width: number; opacity?: number };

export interface Palette {
  bg: string;
  bg2: string;
  text: string;
  muted: string;
  accent: string;
  /** Fundo é foto: o texto recebe sombra/escurecimento. */
  onPhoto: boolean;
}

export interface MeasuredText { height: number; lines: string[]; size: number; width: number }

export interface LayoutContext {
  content: CardContent;
  config: CardConfig;
  format: CardFormat;
  W: number;
  H: number;
  palette: Palette;
  /** Mede um nó de texto com as mesmas regras do renderizador. */
  measure: (node: Extract<CardNode, { t: "text" }>) => MeasuredText;
  /** Nós de fundo conforme a escolha do usuário (ou o padrão do modelo). */
  background: (templateDefault: CardNode[]) => CardNode[];
  /** Fotos para as molduras do modelo (sem a que virou fundo). */
  photos: string[];
  /** Enquadramento da primeira moldura (quando a foto não virou fundo). */
  mainFrame?: { zoom: number; x: number; y: number };
  /** Desfoque/escurecimento escolhidos, para fundos de foto do próprio modelo. */
  blur: number;
  dim: number;
  /** Retângulo onde textos importantes podem ficar (área segura menos a assinatura). */
  area: { top: number; bottom: number; left: number; right: number };
}

export interface CardTemplate {
  id: TemplateId;
  name: string;
  description: string;
  tier: "free" | "premium";
  /** Paleta padrão (fundo claro/escuro etc.). */
  palette: Omit<Palette, "onPhoto"> & { onPhoto?: boolean };
  fonts: { display: FontId; body: FontId };
  /** Quantas fotos o modelo aproveita melhor. */
  photoSlots: number;
  layout: (ctx: LayoutContext) => CardNode[];
}

/** Um card de uma sequência (carrossel; base para vídeo no futuro). */
export interface DeckSlide {
  id: string;
  label: string;
  content: CardContent;
  /** Duração sugerida para um futuro renderizador de vídeo. */
  durationMs: number;
  transition: "fade" | "slide" | "zoom";
}
