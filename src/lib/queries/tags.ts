import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import type { TagRow } from "@/types/database";

/** Tags de um espaço (padrão: o selecionado), para autocomplete. */
export async function getTags(spaceId?: string): Promise<TagRow[]> {
  const targetSpace = spaceId ?? (await requireActiveSpace()).id;
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("tags")
    .select("*")
    .eq("space_id", targetSpace)
    .order("name", { ascending: true });

  if (error) {
    console.error("[queries/getTags]", error);
    return [];
  }
  return data ?? [];
}
