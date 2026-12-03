"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import {
  assertCanAccessDate,
  assertCanAccessPhoto,
} from "@/lib/auth/assert-ownership";
import {
  uploadPhotoSchema, photoIdSchema, photoMetaSchema, photoThumbSchema,
  draftPhotoMetaSchema, type DraftPhotoMeta,
} from "@/lib/validations/photo";
import { uploadPhotoPair, verifyImageBytes } from "@/lib/media/server";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import {
  PHOTOS_BUCKET,
  buildPhotoPaths,
} from "@/lib/supabase/storage";
import { PHOTO_LIMITS } from "@/lib/constants";
import { getWritableActiveSpace, READ_ONLY_SPACE_MESSAGE } from "@/lib/spaces/active-space";

function revalidateDate(dateId: string) {
  revalidatePath(`/dates/${dateId}`);
  revalidatePath("/timeline");
  revalidatePath("/home");
  revalidatePath("/dashboard");
}

function readUpload(formData: FormData) {
  const thumb = formData.get("thumb");
  const meta = photoMetaSchema.safeParse({
    hash: formData.get("hash") || null,
    originalBytes: formData.get("originalBytes") || null,
    width: formData.get("width") || null,
    height: formData.get("height") || null,
  });
  const thumbParsed = thumb instanceof File && thumb.size > 0 ? photoThumbSchema.safeParse(thumb) : null;
  return {
    meta: meta.success ? meta.data : {},
    thumb: thumbParsed?.success ? thumbParsed.data : null,
  };
}

type UploadedPhotoResult = { id: string; path: string; thumbPath: string | null; deduplicated: boolean };

function insertError(code?: string, message?: string) {
  if (code === "P0001" && /armazenamento|quota/i.test(message ?? "")) {
    return "O espaço atingiu o limite de armazenamento do plano.";
  }
  if (code === "P0001") return `Limite de ${PHOTO_LIMITS.MAX_PER_DATE} fotos por encontro atingido.`;
  return "Erro ao salvar a foto.";
}

/**
 * Upload de UMA foto para um encontro existente. Qualquer membro ativo do
 * espaço pode adicionar fotos. Caminho: spaces/{space_id}/{date_id}/uuid.ext,
 * com a miniatura ao lado (uuid.thumb.webp). Se a mesma foto (hash do
 * original) já existe NESTE espaço, reaproveita o arquivo em vez de enviar outro.
 */
export async function uploadPhoto(
  formData: FormData,
): Promise<ActionResult<UploadedPhotoResult>> {
  const user = await requireUser();

  const input = {
    dateId: formData.get("dateId"),
    file: formData.get("file"),
  };
  const parsed = uploadPhotoSchema.safeParse(input);
  if (!parsed.success) {
    return fail("Arquivo ou ID inválido", parsed.error.flatten().fieldErrors);
  }
  const { meta, thumb } = readUpload(formData);

  const { space_id } = await assertCanAccessDate(parsed.data.dateId);

  const supabase = await createClient();

  // Próxima position (sem contar concorrência — empates são cosméticos).
  const { count } = await supabase
    .from("photos")
    .select("id", { count: "exact", head: true })
    .eq("date_id", parsed.data.dateId);

  if (meta.hash) {
    const { data: dup } = await supabase.rpc("find_space_photo_by_hash", {
      p_space_id: space_id, p_hash: meta.hash,
    });
    const existing = dup?.[0];
    if (existing) {
      if (existing.date_id === parsed.data.dateId) {
        return fail("Essa foto já está neste encontro.");
      }
      const { data: row, error } = await supabase.from("photos").insert({
        date_id: parsed.data.dateId,
        storage_path: existing.storage_path,
        thumb_path: existing.thumb_path,
        content_hash: meta.hash,
        original_size_bytes: meta.originalBytes ?? null,
        width: existing.width,
        height: existing.height,
        position: count ?? 0,
        uploaded_by: user.id,
      }).select("id").single();
      if (!error && row) {
        revalidateDate(parsed.data.dateId);
        return ok({ id: row.id, path: existing.storage_path, thumbPath: existing.thumb_path, deduplicated: true });
      }
      if (error?.code === "P0001") return fail(insertError(error.code, error.message));
      // Se não deu para reaproveitar, segue com um envio normal.
    }
  }

  const verified = await verifyImageBytes(parsed.data.file);
  if (!verified.ok) return fail("O conteúdo do arquivo não corresponde a uma imagem válida.");

  const paths = buildPhotoPaths(`spaces/${space_id}/${parsed.data.dateId}`, parsed.data.file.name, thumb?.name);
  const uploaded = await uploadPhotoPair(supabase, paths, parsed.data.file, thumb);
  if (!uploaded.ok) {
    return fail("Não foi possível subir a foto. Espaços arquivados são somente leitura.");
  }

  const { data: row, error: insErr } = await supabase
    .from("photos")
    .insert({
      date_id: parsed.data.dateId,
      storage_path: paths.main,
      thumb_path: uploaded.thumb,
      content_hash: meta.hash ?? null,
      original_size_bytes: meta.originalBytes ?? null,
      width: verified.width ?? meta.width ?? null,
      height: verified.height ?? meta.height ?? null,
      position: count ?? 0,
      uploaded_by: user.id,
    })
    .select("id")
    .single();

  if (insErr || !row) {
    console.error("[actions/uploadPhoto] db insert", insErr?.code);
    // Preserve the uploaded file; do not physically delete it.
    return fail(insertError(insErr?.code, insErr?.message));
  }

  revalidateDate(parsed.data.dateId);
  return ok({ id: row.id, path: paths.main, thumbPath: uploaded.thumb, deduplicated: false });
}

/**
 * Upload "solto" (antes de criar um encontro). Retorna o caminho na pasta de
 * rascunhos do próprio usuário: drafts/{user_id}/uuid.ext (+ miniatura). Se a
 * mesma foto já existe no espaço ativo, devolve o arquivo existente.
 */
export async function uploadDraftPhoto(
  formData: FormData,
): Promise<ActionResult<{ path: string; thumbPath: string | null; deduplicated: boolean }>> {
  const user = await requireUser();
  const space = await getWritableActiveSpace();
  if (!space) return fail(READ_ONLY_SPACE_MESSAGE);

  const file = formData.get("file");
  const parsed = uploadPhotoSchema.shape.file.safeParse(file);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Arquivo inválido");
  }
  const { meta, thumb } = readUpload(formData);

  const supabase = await createClient();

  if (meta.hash) {
    const { data: dup } = await supabase.rpc("find_space_photo_by_hash", {
      p_space_id: space.id, p_hash: meta.hash,
    });
    const existing = dup?.[0];
    if (existing) {
      return ok({ path: existing.storage_path, thumbPath: existing.thumb_path, deduplicated: true });
    }
  }

  const verified = await verifyImageBytes(parsed.data);
  if (!verified.ok) return fail("O conteúdo do arquivo não corresponde a uma imagem válida.");

  const paths = buildPhotoPaths(`drafts/${user.id}`, parsed.data.name, thumb?.name);
  const uploaded = await uploadPhotoPair(supabase, paths, parsed.data, thumb);
  if (!uploaded.ok) return fail("Não foi possível subir a foto.");
  return ok({ path: paths.main, thumbPath: uploaded.thumb, deduplicated: false });
}

/**
 * Completa os metadados das fotos de rascunho depois que o encontro foi
 * criado (miniatura, hash, tamanho original). Só preenche fotos ainda sem
 * miniatura; o banco confere a pasta da miniatura e lê tamanhos do Storage.
 */
export async function attachDraftPhotoMeta(dateId: string, metas: DraftPhotoMeta[]): Promise<void> {
  if (metas.length === 0) return;
  const user = await requireUser();
  const supabase = await createClient();
  for (const raw of metas.slice(0, PHOTO_LIMITS.MAX_PER_DATE)) {
    const m = draftPhotoMetaSchema.safeParse(raw);
    if (!m.success) continue;
    const patch: {
      thumb_path?: string; content_hash?: string; original_size_bytes?: number;
      width?: number; height?: number;
    } = {};
    if (m.data.thumbPath) patch.thumb_path = m.data.thumbPath;
    if (m.data.hash) patch.content_hash = m.data.hash;
    if (m.data.originalBytes) patch.original_size_bytes = m.data.originalBytes;
    if (m.data.width) patch.width = m.data.width;
    if (m.data.height) patch.height = m.data.height;
    if (Object.keys(patch).length === 0) continue;
    const { error } = await supabase.from("photos").update(patch)
      .eq("date_id", dateId).eq("storage_path", m.data.path)
      .eq("uploaded_by", user.id).is("thumb_path", null);
    if (error) console.error("[actions/attachDraftPhotoMeta]", error.code);
  }
}

/**
 * Descarta um rascunho que o usuário tirou do formulário antes de salvar.
 * O Storage só permite apagar rascunhos PRÓPRIOS que não viraram foto de
 * nenhum encontro (policy memories_photos_delete_own_unused). Arquivos já
 * usados em memórias nunca são apagados por aqui.
 */
export async function discardDraftPhoto(input: { path: string; thumbPath?: string | null }): Promise<void> {
  const user = await requireUser();
  const prefix = `drafts/${user.id}/`;
  const targets = [input.path, input.thumbPath].filter(
    (p): p is string => typeof p === "string" && p.startsWith(prefix) && !p.includes(".."),
  );
  if (targets.length === 0) return;
  const supabase = await createClient();
  const { error } = await supabase.storage.from(PHOTOS_BUCKET).remove(targets);
  if (error) console.error("[actions/discardDraftPhoto]", error.message);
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
