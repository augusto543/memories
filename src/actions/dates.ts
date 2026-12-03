"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { assertCanAccessDate } from "@/lib/auth/assert-ownership";
import { getWritableActiveSpace, READ_ONLY_SPACE_MESSAGE } from "@/lib/spaces/active-space";
import {
  createDateSchema,
  updateDateSchema,
  dateIdSchema,
  type CreateDateInput,
  type UpdateDateInput,
} from "@/lib/validations/date";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { attachDraftPhotoMeta } from "@/actions/photos";

function revalidateMemories(id?: string) {
  revalidatePath("/home");
  revalidatePath("/timeline");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/dates/${id}`);
}

/**
 * Cria um encontro com tags e fotos no espaço selecionado (RPC transacional).
 * As fotos já devem estar no Storage (rascunhos do usuário).
 */
export async function createDate(
  input: CreateDateInput,
): Promise<ActionResult<{ id: string }>> {
  await requireUser();

  const parsed = createDateSchema.safeParse(input);
  if (!parsed.success) {
    return fail("Dados inválidos", parsed.error.flatten().fieldErrors);
  }
  const space = await getWritableActiveSpace();
  if (!space) return fail(READ_ONLY_SPACE_MESSAGE);

  const { title, description, location, rating, happened_at, tags, photoPaths, photoMeta } =
    parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_date_with_relations", {
    p_space_id: space.id,
    p_title: title,
    p_description: description,
    p_location: location,
    p_rating: rating as number | null,
    p_happened_at: happened_at,
    p_tag_names: tags,
    p_photo_paths: photoPaths,
  });

  if (error || !data) {
    console.error("[actions/createDate] rpc failed", error);
    // Preserve uploaded originals; failed drafts need a future admin cleanup policy.
    return fail("Não foi possível criar o encontro.");
  }

  await attachDraftPhotoMeta(data, photoMeta.filter((m) => photoPaths.includes(m.path)));

  revalidateMemories();
  return ok({ id: data });
}

/**
 * Atualiza as informações compartilhadas de um encontro. Qualquer membro
 * ativo do espaço pode editar; o banco versiona a edição anterior.
 */
export async function updateDate(
  input: UpdateDateInput,
): Promise<ActionResult<{ id: string }>> {
  await requireUser();

  const parsed = updateDateSchema.safeParse(input);
  if (!parsed.success) {
    return fail("Dados inválidos", parsed.error.flatten().fieldErrors);
  }
  const { id, title, description, location, rating, happened_at, tags } = parsed.data;

  await assertCanAccessDate(id);

  const supabase = await createClient();
  const { data: updated, error: updErr } = await supabase
    .from("dates")
    .update({
      title,
      description,
      location,
      rating: rating as number | null,
      happened_at,
    })
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (updErr) {
    console.error("[actions/updateDate]", updErr);
    return fail("Erro ao atualizar.");
  }
  if (!updated) return fail(READ_ONLY_SPACE_MESSAGE);

  if (Array.isArray(tags)) {
    const { error: tagErr } = await supabase.rpc("set_date_tags", {
      p_date_id: id,
      p_tag_names: tags,
    });
    if (tagErr) {
      console.error("[actions/updateDate] tags", tagErr);
      return fail("Erro ao salvar as tags.");
    }
  }

  revalidateMemories(id);
  return ok({ id });
}

/**
 * Oculta um encontro por exclusão lógica. Só quem criou pode ocultar, para que
 * ninguém apague sozinho a história registrada pelo outro.
 */
export async function deleteDate(input: { id: string }): Promise<ActionResult> {
  await requireUser();

  const parsed = dateIdSchema.safeParse(input);
  if (!parsed.success) return fail("ID inválido");

  const supabase = await createClient();
  const { data: deleted, error } = await supabase.rpc("soft_delete_my_date", {
    p_date_id: parsed.data.id,
  });
  if (error) {
    console.error("[actions/deleteDate] RPC failed", error);
    return fail("Não foi possível ocultar o encontro.");
  }
  if (!deleted) return fail("Somente quem criou o encontro pode apagá-lo (e o espaço precisa estar ativo).");

  revalidateMemories();
  return ok(undefined);
}
