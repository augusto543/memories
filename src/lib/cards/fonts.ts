import { Caveat, DM_Mono, Instrument_Serif, Inter, Playfair_Display, Space_Grotesk } from "next/font/google";
import type { FontId } from "./types";

// Fontes servidas pelo próprio app (next/font): o canvas usa a mesma família
// do preview, então a imagem exportada fica idêntica ao que se vê na tela.
const instrument = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], display: "swap" });
const playfair = Playfair_Display({ subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], display: "swap" });
const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "700"], display: "swap" });
const caveat = Caveat({ subsets: ["latin"], weight: ["400", "700"], display: "swap" });
const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], display: "swap" });

export interface CardFont {
  id: FontId;
  label: string;
  family: string;
  className: string;
  weights: number[];
  italic: boolean;
}

export const CARD_FONTS: CardFont[] = [
  { id: "instrument", label: "Serifada elegante", family: instrument.style.fontFamily, className: instrument.className, weights: [400], italic: true },
  { id: "playfair", label: "Clássica", family: playfair.style.fontFamily, className: playfair.className, weights: [400, 600, 700], italic: true },
  { id: "inter", label: "Moderna", family: inter.style.fontFamily, className: inter.className, weights: [400, 500, 600, 700], italic: false },
  { id: "grotesk", label: "Geométrica", family: grotesk.style.fontFamily, className: grotesk.className, weights: [400, 500, 700], italic: false },
  { id: "caveat", label: "Manuscrita", family: caveat.style.fontFamily, className: caveat.className, weights: [400, 700], italic: false },
  { id: "mono", label: "Máquina de escrever", family: mono.style.fontFamily, className: mono.className, weights: [400, 500], italic: false },
];

export const FONT_BY_ID = new Map(CARD_FONTS.map((f) => [f.id, f]));

/** Escolhe o peso disponível mais próximo (evita negrito sintético). */
export function nearestWeight(font: CardFont, weight: number): number {
  return font.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), font.weights[0]);
}

export function canvasFont(id: FontId, size: number, weight = 400, italic = false): string {
  const font = FONT_BY_ID.get(id) ?? CARD_FONTS[0];
  const w = nearestWeight(font, weight);
  return `${italic && font.italic ? "italic " : ""}${w} ${Math.round(size * 10) / 10}px ${font.family}`;
}

/** Garante que as fontes usadas estão carregadas antes de desenhar. */
export async function ensureFonts(ids: FontId[]): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const loads: Promise<unknown>[] = [];
  for (const id of new Set(ids)) {
    const font = FONT_BY_ID.get(id);
    if (!font) continue;
    for (const w of font.weights) {
      loads.push(document.fonts.load(`${w} 40px ${font.family}`, "Aá1"));
      if (font.italic) loads.push(document.fonts.load(`italic ${w} 40px ${font.family}`, "Aá1"));
    }
  }
  await Promise.allSettled(loads);
}
