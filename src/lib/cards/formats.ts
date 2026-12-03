import type { CardFormat, FormatId } from "./types";

/**
 * Formatos de exportação. As áreas seguras evitam que textos importantes
 * fiquem sob a barra de perfil (topo) ou o campo de resposta (base) dos
 * Stories; nos feeds a margem é só estética.
 */
export const FORMATS: Record<FormatId, CardFormat> = {
  story: {
    id: "story", label: "Story", hint: "9:16 · 1080×1920 · Stories e Status",
    width: 1080, height: 1920, safe: { top: 250, bottom: 340, side: 90 },
  },
  portrait: {
    id: "portrait", label: "Retrato", hint: "4:5 · 1080×1350 · Feed",
    width: 1080, height: 1350, safe: { top: 90, bottom: 90, side: 90 },
  },
  square: {
    id: "square", label: "Quadrado", hint: "1:1 · 1080×1080 · Feed e mensagens",
    width: 1080, height: 1080, safe: { top: 80, bottom: 80, side: 80 },
  },
};

export const FORMAT_LIST = [FORMATS.story, FORMATS.portrait, FORMATS.square];
