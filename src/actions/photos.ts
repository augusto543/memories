"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import {
  assertCanAccessDate,
  assertCanAccessPhoto,
} from "@/lib/auth/assert-ownership";
import { uploadPhotoSchema, photoIdSchema } from "@/lib/validations/photo";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import {
  PHOTOS_BUCKET,
  buildDraftStoragePath,
  buildSpaceStoragePath,
} from "@/lib/supabase/storage";
import { PHOTO_LIMITS } from "@/lib/constants";
import { getWritableActiveSpace, READ_ONLY_SPACE_MESSAGE } from "@/lib/spaces/active-space";

function revalidateDate(dateId: string) {
  revalidatePath(`/dates/${dateId}`);
  revalidatePath("/timeline");
  revalidatePath("/home");
  revalidatePath("/dashboard");
}

/**
 * Upload de UMA foto para um encontro existente. Qualquer membro ativo do
 * espaço pode adicionar fotos. Caminho: spaces/{space_id}/{date_id}/uuid.ext.
 */
export async function uploadPhoto(
  formData: FormData,
): Promise<ActionResult<{ id: string; path: string }>> {
  await requireUser();

  const input = {
    dateId: formData.get("dateId"),
    file: formData.get("file"),
  };
  const parsed = uploadPhotoSchema.safeParse(input);
  if (!parsed.success) {
    return fail("Arquivo ou ID inválido", parsed.error.flatten().fieldErrors);
  }

  const { space_id } = await assertCanAccessDate(parsed.data.dateId);

  const supabase = await createClient();

  // Próxima position (sem contar concorrência — empates são cosméticos).
  const { count } = await supabase
    .from("photos")
    .select("id", { count: "exact", head: true })
    .eq("date_id", parsed.data.dateId);

  const path = buildSpaceStoragePath(space_id, parsed.data.dateId, parsed.data.file.name);

  const { error: upErr } = await supabase.storage
    .from(PHOTOS_BUCKET)
    .upload(path, parsed.data.file, {
      contentType: parsed.data.file.type,
      upsert: false,
    });

  if (upErr) {
    console.error("[actions/uploadPhoto] storage upload", upErr);
    return fail("Não foi possível subir a foto. Espaços arquivados são somente leitura.");
  }

  const { data: row, error: insErr } = await supabase
    .from("photos")
    .insert({
      date_id: parsed.data.dateId,
      storage_path: path,
      position: count ?? 0,
    })
    .select("id")
    .single();

  if (insErr || !row) {
    console.error("[actions/uploadPhoto] db insert", insErr);
    // Preserve the uploaded file; do not physically delete it.
    return fail(
      insErr?.code === "P0001"
        ? `Limite de ${PHOTO_LIMITS.MAX_PER_DATE} fotos por encontro atingido.`
        : "Erro ao salvar a foto.",
    );
  }

  revalidateDate(parsed.data.dateId);
  return ok({ id: row.id, path });
}

/**
 * Upload "solto" (antes de criar um encontro). Retorna apenas o path, na
 * pasta de rascunhos do próprio usuário: drafts/{user_id}/uuid.ext.
 */
export async function uploadDraftPhoto(
  formData: FormData,
): Promise<ActionResult<{ path: string }>> {
  const user = await requireUser();
  if (!(await getWritableActiveSpace())) return fail(READ_ONLY_SPACE_MESSAGE);

  const file = formData.get("file");
  const parsed = uploadPhotoSchema.shape.file.safeParse(file);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Arquivo inválido");
  }

  const supabase = await createClient();
  const path = buildDraftStoragePath(user.id, parsed.data.name);

  const { error } = await supabase.storage
    .from(PHOTOS_BUCKET)
    .upload(path, parsed.data, { contentType: parsed.data.type, upsert: false });

  if (error) {
    console.error("[actions/uploadDraftPhoto]", error);
    return fail("Não foi possível subir a foto.");
  }
  return ok({ path });
}

/** Define a capa do encontro (qualquer membro ativo do espaço). */
export async function setCoverPhoto(input: {
  id: string;
}): Promise<ActionResult> {
  await requireUser();

  const parsed = photoIdSchema.safeParse(input);
  if (!parsed.success) return fail("ID inválido");

  const { date_id } = await assertCanAccessPhoto(parsed.data.id);

  const supabase = await createClient();

  const { error: clearErr } = await supabase
    .from("photos")
    .update({ is_cover: false })
    .eq("date_id", date_id)
    .eq("is_cover", true);
  if (clearErr) {
    console.error("[actions/setCoverPhoto] clear", clearErr);
    return fail("Erro ao definir capa.");
  }

  const { data, error } = await supabase
    .from("photos")
    .update({ is_cover: true })
    .eq("id", parsed.data.id)
    .select("id")
    .maybeSingle();
  if (error || !data) {
    console.error("[actions/setCoverPhoto]", error);
    return fail(error ? "Erro ao definir capa." : READ_ONLY_SPACE_MESSAGE);
  }

  revalidateDate(date_id);
  return ok(undefined);
}

/**
 * Oculta uma foto (exclusão lógica). Permitido a quem enviou a foto ou a quem
 * criou o encontro. O arquivo permanece no Storage.
 */
export async function deletePhoto(input: {
  id: string;
}): Promise<ActionResult> {
  await requireUser();

  const parsed = photoIdSchema.safeParse(input);
  if (!parsed.success) return fail("ID inválido");

  const { date_id } = await assertCanAccessPhoto(parsed.data.id);

  const supabase = await createClient();
  const { data: deleted, error } = await supabase.rpc("soft_delete_my_photo", {
    p_photo_id: parsed.data.id,
  });
  if (error) {
    console.error("[actions/deletePhoto] RPC failed", error);
    return fail("Não foi possível remover a foto.");
  }
  if (!deleted) return fail("Só quem enviou a foto ou criou o encontro pode removê-la.");

  revalidateDate(date_id);
  return ok(undefined);
}

/**
 * Define se uma foto pode entrar em cards exportados para fora do app.
 * Só quem enviou a foto pode mudar (o banco também garante isso).
 */
export async function setPhotoShareExternally(input: { id: string; share: boolean }): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = photoIdSchema.safeParse({ id: input.id });
  if (!parsed.success) return fail("ID inválido");
  const supabase = await createClient();
  const { data, error } = await supabase.from("photos")
    .update({ share_externally: !!input.share })
    .eq("id", parsed.data.id).eq("uploaded_by", user.id)
    .select("id").maybeSingle();
  if (error || !data) {
    if (error) console.error("[actions/setPhotoShareExternally]", error);
    return fail("Só quem enviou a foto pode alterar essa permissão.");
  }
  return ok(undefined);
}
