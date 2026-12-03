import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import type { NoteRow } from "@/types/database";

export async function getRecentNotes(limit = 6): Promise<NoteRow[]> {
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notes")
    .select("*")
    .eq("space_id", space.id)
    .eq("is_deleted", false)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("[queries/getRecentNotes]", error);
    return [];
  }
  return data ?? [];
}

/** Todas as notas do espaço (para a tela /notes). Filtros são aplicados no client. */
export async function getAllNotes(limit = 500): Promise<NoteRow[]> {
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notes")
    .select("*")
    .eq("space_id", space.id)
    .eq("is_deleted", false)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("[queries/getAllNotes]", error);
    return [];
  }
  return data ?? [];
}
