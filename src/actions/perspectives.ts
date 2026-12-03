"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { assertCanAccessDate } from "@/lib/auth/assert-ownership";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { READ_ONLY_SPACE_MESSAGE } from "@/lib/spaces/active-space";

const perspectiveSchema = z.object({
  dateId: z.string().uuid(),
  content: z.string().trim().max(5000, "Máximo 5000 caracteres"),
});

/**
 * Salva a lembrança individual do usuário sobre um encontro. Cada pessoa tem
 * no máximo um relato ativo por encontro e só pode alterar o próprio — o
 * banco garante isso (RLS + índice único). Texto vazio remove o relato.
 */
export async function saveMyPerspective(
  input: z.input<typeof perspectiveSchema>,
): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = perspectiveSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Texto inválido.");
  const { dateId, content } = parsed.data;

  await assertCanAccessDate(dateId);
  const supabase = await createClient();

  const { data: current, error: selErr } = await supabase
    .from("memory_perspectives")
    .select("id")
    .eq("date_id", dateId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (selErr) {
    console.error("[actions/saveMyPerspective] select", selErr);
    return fail("Não foi possível carregar sua lembrança.");
  }

  if (!content) {
    if (current) {
      const { data, error } = await supabase.rpc("soft_delete_my_perspective", {
        p_perspective_id: current.id,
      });
      if (error || !data) return fail(READ_ONLY_SPACE_MESSAGE);
    }
  } else if (current) {
    const { data, error } = await supabase
      .from("memory_perspectives")
      .update({ content })
      .eq("id", current.id)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      console.error("[actions/saveMyPerspective] update", error);
      return fail(error ? "Não foi possível salvar sua lembrança." : READ_ONLY_SPACE_MESSAGE);
    }
  } else {
    const { error } = await supabase
      .from("memory_perspectives")
      .insert({ date_id: dateId, user_id: user.id, content });
    if (error) {
      console.error("[actions/saveMyPerspective] insert", error);
      return fail(error.code === "23505"
        ? "Você já tem uma lembrança neste encontro. Atualize a página."
        : "Não foi possível salvar sua lembrança.");
    }
  }

  revalidatePath(`/dates/${dateId}`);
  return ok(undefined);
}

/** Autoriza (ou não) que a própria lembrança apareça em cards exportados. */
export async function setPerspectiveExternalShare(input: { dateId: string; allow: boolean }): Promise<ActionResult> {
  const user = await requireUser();
  const dateId = z.string().uuid().safeParse(input.dateId);
  if (!dateId.success) return fail("Memória inválida.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("memory_perspectives")
    .update({ allow_external_share: !!input.allow })
    .eq("date_id", dateId.data).eq("user_id", user.id).eq("is_deleted", false)
    .select("id").maybeSingle();
  if (error || !data) {
    if (error) console.error("[actions/setPerspectiveExternalShare]", error);
    return fail(error ? "Não foi possível salvar sua escolha." : "Escreva sua lembrança antes de autorizar.");
  }
  revalidatePath(`/dates/${dateId.data}`);
  return ok(undefined);
}
