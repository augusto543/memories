import "server-only";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Verifica que o encontro existe e é visível ao usuário (membro ativo do
 * espaço dele). Lança notFound() caso contrário — 404, sem revelar se existe.
 *
 * A permissão de escrita (espaço não arquivado) é decidida pelo RLS no banco;
 * este guard só curto-circuita antes de operações caras (upload).
 */
export async function assertCanAccessDate(
  dateId: string,
): Promise<{ space_id: string; user_id: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("dates")
    .select("id, space_id, user_id")
    .eq("id", dateId)
    .maybeSingle();

  if (error || !data) {
    notFound();
  }
  return { space_id: data.space_id, user_id: data.user_id };
}

/** Versão para a foto: visível se o encontro dela for visível. */
export async function assertCanAccessPhoto(
  photoId: string,
): Promise<{ storage_path: string; date_id: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("photos")
    .select("id, storage_path, date_id")
    .eq("id", photoId)
    .maybeSingle();

  if (error || !data) {
    notFound();
  }
  return { storage_path: data.storage_path, date_id: data.date_id };
}
