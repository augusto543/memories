/**
 * Estrutura de dados da retrospectiva, independente de como ela é exibida.
 *
 *   dados (RecapData)  ->  seleção (RecapSelection)  ->  conteúdo do card
 *   (CardContent)      ->  modelo visual (template)  ->  cena (CardScene)
 *   ->  renderizador (canvas hoje; vídeo no futuro).
 *
 * Cada camada só conhece a anterior. Para vídeos curtos, basta um novo
 * renderizador que percorra uma sequência de cenas (lib/cards/deck.ts) com
 * durações e transições, reaproveitando dados, seleção e modelos.
 */

export type RecapKind =
  | "week" | "month" | "year" | "custom" | "anniversary" | "all"
  | "trip" | "memory" | "dreams" | "places" | "milestone";

export interface RecapRequest {
  kind: RecapKind;
  /** YYYY-MM-DD (week: qualquer dia da semana). */
  date?: string;
  year?: number;
  month?: number;
  from?: string;
  to?: string;
  /** anniversary: n-ésimo ano de relacionamento. */
  n?: number;
  /** trip: lugar (texto do campo local). */
  place?: string;
  /** memory: id do encontro; milestone: id do marco. */
  id?: string;
}

export interface RecapPhoto {
  id: string;
  /** URL same-origin (proxy autenticado), segura para o canvas. */
  src: string;
  dateId: string;
  dateTitle: string;
  day: string;
  isCover: boolean;
  rating: number | null;
}

export interface RecapMemory {
  id: string;
  title: string;
  day: string;
  location: string | null;
  rating: number | null;
  photoCount: number;
  coverPhotoId: string | null;
}

export interface RecapQuote {
  id: string;
  text: string;
  authorName: string;
  /** "perspective" = lembrança individual; "note" = notinha. */
  source: "perspective" | "note";
  mine: boolean;
}

export interface RecapPlace {
  name: string;
  count: number;
}

export interface Milestone {
  id: string;
  title: string;
  subtitle: string;
  /** Número em destaque no card ("100", "1", "50"). */
  big: string;
  bigLabel: string;
  day: string;
}

export interface RecapData {
  request: RecapRequest;
  kindLabel: string;
  label: string;
  /** Período coberto (YYYY-MM-DD), quando há um. */
  range: { from: string; to: string } | null;
  shared: boolean;
  names: string[];
  together: { since: string; days: number; text: string } | null;
  stats: {
    memories: number;
    encounters: number;
    photos: number;
    places: number;
    dreamsDone: number;
    notes: number;
  };
  photos: RecapPhoto[];
  memories: RecapMemory[];
  places: RecapPlace[];
  dreams: { id: string; title: string; day: string | null }[];
  quotes: RecapQuote[];
  specialDates: { title: string; day: string }[];
  milestone: Milestone | null;
  /** Sem dados suficientes: a interface mostra orientação, nunca dados fictícios. */
  empty: boolean;
}

/** Escolhas do usuário sobre o que a retrospectiva destaca. */
export interface RecapSelection {
  photoIds: string[];
  memoryId: string | null;
  quoteId: string | null;
}
