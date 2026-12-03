"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { fail, ok, type ActionResult } from "@/lib/actions/result";

const restoreSchema = z.object({
  kind: z.enum(["memory", "photo"]),
  id: z.string().uuid(),
  spaceId: z.string().uuid(),
});

/**
 * Restaura um item da lixeira. O banco confere quem pode restaurar (autor da
 * memória; quem enviou a foto ou criou a memória) e o prazo de retenção.
 */
export async function restoreTrashItem(input: z.input<typeof restoreSchema>): Promise<ActionResult> {
  await requireUser();
  const parsed = restoreSchema.safeParse(input);
  if (!parsed.success) return fail("Item inválido.");
  const { kind, id, spaceId } = parsed.data;
  const supabase = await createClient();
  const { data, error } = kind === "memory"
    ? await supabase.rpc("restore_my_date", { p_date_id: id })
    : await supabase.rpc("restore_photo", { p_photo_id: id });
  if (error) {
    return fail(error.code === "P0001" ? error.message : "Não foi possível restaurar.");
  }
  if (!data) return fail("Este item não pode mais ser restaurado por você.");
  await supabase.rpc("track_event", { p_event: "trash_restored", p_space_id: spaceId, p_props: { kind } });
  revalidatePath(`/spaces/${spaceId}/trash`);
  revalidatePath(`/spaces/${spaceId}`);
  revalidatePath("/timeline");
  revalidatePath("/home");
  return ok(undefined);
}
