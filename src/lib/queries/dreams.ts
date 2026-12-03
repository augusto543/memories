import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { FeatureMigrationPendingError, isMissingFeatureTable } from "@/lib/queries/migration-status";
import type { CoupleDreamRow } from "@/types/database";

export async function getDreamsData(): Promise<{
  viewerId: string;
  canWrite: boolean;
  dreams: CoupleDreamRow[];
}> {
  const user = await requireUser();
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const { data, error } = await supabase.from("couple_dreams")
    .select("*")
    .eq("space_id", space.id)
    .eq("is_deleted", false)
    .order("created_at", { ascending: false })
    .limit(500);

  if (isMissingFeatureTable(error)) throw new FeatureMigrationPendingError();
  if (error) {
    console.error("[queries/getDreamsData]", error);
    throw new Error("Não foi possível carregar os sonhos.");
  }
  return {
    viewerId: user.id,
    canWrite: space.canWrite,
    dreams: data ?? [],
  };
}
