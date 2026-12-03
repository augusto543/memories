/**
 * Modelo das cápsulas do tempo usado pelo app (cliente e servidor).
 * O banco é a fonte da verdade: aqui só há rótulos, estados derivados para a
 * interface e as regras de arquivo usadas para validar antes do envio.
 */

export type CapsuleMode = "self" | "partner" | "together";
export type CapsuleStatus = "draft" | "collecting" | "sealed" | "opened" | "archived" | "cancelled";
export type CapsuleItemKind = "text" | "letter" | "photo" | "video" | "audio" | "memory";

/** Estado exibido: combina o status do banco com o horário do servidor. */
export type CapsuleStage =
  | "draft"      // rascunho (só o autor)
  | "collecting" // aguardando contribuições
  | "sealed"     // selada, longe da abertura
  | "soon"       // selada, abre em breve
  | "ready"      // disponível para abrir (ainda não abri)
  | "opened"     // aberta
  | "archived"
  | "cancelled";

export const MODE_LABEL: Record<CapsuleMode, string> = {
  self: "Para mim",
  partner: "Para meu parceiro",
  together: "Para nós",
};

export const MODE_DESCRIPTION: Record<CapsuleMode, string> = {
  self: "Só você terá acesso ao conteúdo quando chegar a data.",
  partner: "Uma surpresa preparada por você para a outra pessoa do espaço.",
  together: "Vocês dois contribuem e abrem juntos no futuro.",
};

export const STAGE_LABEL: Record<CapsuleStage, string> = {
  draft: "Rascunho",
  collecting: "Aguardando contribuições",
  sealed: "Selada",
  soon: "Abre em breve",
  ready: "Disponível para abrir",
  opened: "Aberta",
  archived: "Arquivada",
  cancelled: "Cancelada",
};

export const KIND_LABEL: Record<CapsuleItemKind, string> = {
  text: "Texto",
  letter: "Carta",
  photo: "Foto",
  video: "Vídeo",
  audio: "Áudio",
  memory: "Memória",
};

export interface CapsuleLike {
  status: CapsuleStatus;
  opens_at: string;
  notify_days_before: number;
}

export function capsuleStage(c: CapsuleLike, nowMs: number, openedByMe: boolean): CapsuleStage {
  if (c.status === "draft" || c.status === "collecting" || c.status === "cancelled" || c.status === "archived") {
    return c.status;
  }
  const opensMs = new Date(c.opens_at).getTime();
  if (opensMs <= nowMs) return openedByMe ? "opened" : "ready";
  if (c.status === "opened") return "opened";
  const soonMs = Math.max(c.notify_days_before, 7) * 86_400_000;
  return opensMs - nowMs <= soonMs ? "soon" : "sealed";
}

// ---------------------------------------------------------------------------
// Arquivos: tipos aceitos e limites padrão (espelham o plano "free" e o bucket
// capsule-media; o banco recusa o que passar disso).
// ---------------------------------------------------------------------------

export const CAPSULE_MEDIA_BUCKET = "capsule-media";

export const CAPSULE_MIME: Record<"photo" | "video" | "audio", readonly string[]> = {
  photo: ["image/jpeg", "image/png", "image/webp"],
  video: ["video/mp4", "video/webm", "video/quicktime"],
  audio: ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/webm", "audio/ogg", "audio/wav"],
};

export const CAPSULE_DEFAULT_LIMITS_MB = { photo: 10, video: 50, audio: 25 } as const;

export function kindForMime(mime: string): "photo" | "video" | "audio" | null {
  const base = mime.split(";")[0].trim().toLowerCase();
  for (const kind of ["photo", "video", "audio"] as const) {
    if (CAPSULE_MIME[kind].includes(base)) return kind;
  }
  return null;
}

export function extensionForMime(mime: string): string {
  const base = mime.split(";")[0].trim().toLowerCase();
  const map: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
    "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac",
    "audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav",
  };
  return map[base] ?? "bin";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0).replace(".", ",")} MB`;
}

// ---------------------------------------------------------------------------
// Sugestões de data de abertura
// ---------------------------------------------------------------------------

export interface OpenDateSuggestion {
  id: string;
  label: string;
  /** YYYY-MM-DD */
  date: string;
}

function addMonths(iso: string, months: number): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1 + months;
  const d = Number(iso.slice(8, 10));
  const target = new Date(Date.UTC(y + Math.floor(m / 12), ((m % 12) + 12) % 12, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export function openDateSuggestions(today: string, nextAnniversary: string | null): OpenDateSuggestion[] {
  const list: OpenDateSuggestion[] = [
    { id: "1m", label: "Daqui a um mês", date: addMonths(today, 1) },
    { id: "6m", label: "Daqui a seis meses", date: addMonths(today, 6) },
    { id: "1y", label: "Daqui a um ano", date: addMonths(today, 12) },
    { id: "5y", label: "Daqui a cinco anos", date: addMonths(today, 60) },
  ];
  if (nextAnniversary && nextAnniversary > today) {
    list.push({ id: "anniv", label: "Próximo aniversário de relacionamento", date: nextAnniversary });
  }
  return list;
}

/** "3 anos, 2 meses" — quanto tempo a cápsula ficou guardada. */
export function keptFor(fromIso: string, toIso: string): string {
  const days = Math.max(0, Math.floor((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 86_400_000));
  if (days < 1) return "menos de um dia";
  if (days < 31) return `${days} ${days === 1 ? "dia" : "dias"}`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months} ${months === 1 ? "mês" : "meses"}`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return `${years} ${years === 1 ? "ano" : "anos"}${rest ? ` e ${rest} ${rest === 1 ? "mês" : "meses"}` : ""}`;
}
