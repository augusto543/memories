import type { RecapData, RecapMemory, RecapPhoto, RecapQuote, RecapSelection } from "./types";

export const MAX_SELECTED_PHOTOS = 6;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Seleção automática: melhores fotos, memória mais bem avaliada, relato próprio. */
export function defaultSelection(data: RecapData): RecapSelection {
  const photos: string[] = [];
  const seenDates = new Set<string>();
  // Primeiro uma foto por memória (variedade), depois completa com as demais.
  for (const p of data.photos) {
    if (photos.length >= 4) break;
    if (!seenDates.has(p.dateId)) { photos.push(p.id); seenDates.add(p.dateId); }
  }
  for (const p of data.photos) {
    if (photos.length >= 4) break;
    if (!photos.includes(p.id)) photos.push(p.id);
  }
  const quote = data.quotes.find((q) => q.mine && q.source === "perspective") ?? data.quotes[0];
  return { photoIds: photos, memoryId: data.memories[0]?.id ?? null, quoteId: quote?.id ?? null };
}

export function parseSelection(q: Record<string, string | string[] | undefined>): RecapSelection | null {
  const photos = typeof q.photos === "string" ? q.photos.split(",").filter((id) => UUID.test(id)) : null;
  const memory = typeof q.memory === "string" && UUID.test(q.memory) ? q.memory : null;
  const quote = typeof q.quote === "string" && UUID.test(q.quote) ? q.quote : null;
  if (photos === null && !memory && !quote && q.quote !== "none") return null;
  return { photoIds: (photos ?? []).slice(0, MAX_SELECTED_PHOTOS), memoryId: memory, quoteId: quote };
}

export function selectionQuery(sel: RecapSelection): string {
  const p = new URLSearchParams();
  p.set("photos", sel.photoIds.join(","));
  if (sel.memoryId) p.set("memory", sel.memoryId);
  p.set("quote", sel.quoteId ?? "none");
  return p.toString();
}

/** Resolve a seleção contra os dados reais (ids desconhecidos são ignorados). */
export function resolveSelection(data: RecapData, sel: RecapSelection): {
  photos: RecapPhoto[]; memory: RecapMemory | null; quote: RecapQuote | null;
} {
  const byId = new Map(data.photos.map((p) => [p.id, p]));
  return {
    photos: sel.photoIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
    memory: data.memories.find((m) => m.id === sel.memoryId) ?? null,
    quote: data.quotes.find((q) => q.id === sel.quoteId) ?? null,
  };
}
