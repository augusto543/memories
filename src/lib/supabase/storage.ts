import "server-only";
import { createClient } from "@/lib/supabase/server";

export const PHOTOS_BUCKET = "memories-photos";

/** TTL de signed URL: 1 hora. Renovamos a cada carregamento de página. */
export const SIGNED_URL_TTL_SECONDS = 60 * 60;

/**
 * Gera signed URLs em lote para um array de storage_paths.
 * Mantém a ordem de entrada. Em caso de falha de uma URL específica, retorna
 * string vazia naquela posição (o caller pode renderizar fallback).
 */
export async function getSignedUrls(paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];

  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from(PHOTOS_BUCKET)
    .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    console.error("[storage] createSignedUrls failed", error);
    return paths.map(() => "");
  }

  // createSignedUrls preserva a ordem do input.
  return data.map((d) => d.signedUrl ?? "");
}

export async function getSignedUrl(path: string): Promise<string | null> {
  const [url] = await getSignedUrls([path]);
  return url || null;
}

function safeExtension(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : "jpg";
}

/**
 * Caminho de arquivo dentro de um espaço: spaces/{space_id}/{folder}/{uuid}.{ext}.
 * O Storage só permite enviar para a pasta de um espaço em que o usuário
 * participa (e que não está arquivado); todos os membros conseguem ler.
 */
export function buildSpaceStoragePath(
  spaceId: string,
  folder: string,
  filename: string,
): string {
  return `spaces/${spaceId}/${folder}/${crypto.randomUUID()}.${safeExtension(filename)}`;
}

/** Rascunho antes de o encontro existir: drafts/{user_id}/{uuid}.{ext}. */
export function buildDraftStoragePath(userId: string, filename: string): string {
  return `drafts/${userId}/${crypto.randomUUID()}.${safeExtension(filename)}`;
}

/**
 * Foto principal e miniatura com o mesmo identificador e na mesma pasta
 * (o banco exige a mesma pasta para aplicar as mesmas regras de leitura).
 */
export function buildPhotoPaths(prefix: string, mainName: string, thumbName?: string | null) {
  const id = crypto.randomUUID();
  return {
    main: `${prefix}/${id}.${safeExtension(mainName)}`,
    thumb: thumbName ? `${prefix}/${id}.thumb.${safeExtension(thumbName)}` : null,
  };
}

// Caminhos antigos ({user_id}/{date_id}/...) continuam válidos: o Storage
// libera a leitura para membros do espaço do encontro ao qual a foto pertence.
