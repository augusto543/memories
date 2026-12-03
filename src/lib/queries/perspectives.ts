import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { MemoryPerspectiveRow } from "@/types/database";

/** Lembranças individuais ativas de um encontro (RLS: membros do espaço). */
export async function getDatePerspectives(dateId: string): Promise<MemoryPerspectiveRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memory_perspectives")
    .select("*")
    .eq("date_id", dateId)
    .eq("is_deleted", false)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[queries/getDatePerspectives]", error);
    return [];
  }
  return data ?? [];
}
