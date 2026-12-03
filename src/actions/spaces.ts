"use server";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/require-user";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { ACTIVE_SPACE_COOKIE, getMySpaces } from "@/lib/spaces/active-space";
import { PHOTOS_BUCKET, buildSpaceStoragePath } from "@/lib/supabase/storage";
import { photoFileSchema } from "@/lib/validations/photo";

const idSchema = z.string().uuid();
const nameSchema = z.string().trim().min(1, "Dê um nome ao espaço").max(80, "Máximo 80 caracteres");
const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function rememberSpace(id: string) {
  const store = await cookies();
  store.set(ACTIVE_SPACE_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

function revalidateAll() {
  revalidatePath("/", "layout");
}

export async function switchSpace(input: { id: string }): Promise<ActionResult> {
  await requireUser();
  const parsed = idSchema.safeParse(input.id);
  if (!parsed.success) return fail("Espaço inválido.");
  const spaces = await getMySpaces();
  if (!spaces.some((s) => s.id === parsed.data)) return fail("Você não participa deste espaço.");
  await rememberSpace(parsed.data);
  revalidateAll();
  return ok(undefined);
}

export async function createSpace(input: { name: string }): Promise<ActionResult<{ id: string }>> {
  await requireUser();
  const parsed = nameSchema.safeParse(input.name);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Nome inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_space", { p_name: parsed.data });
  if (error || !data) {
    console.error("[actions/createSpace]", error);
    return fail("Não foi possível criar o espaço.");
  }
  await rememberSpace(data);
  revalidateAll();
  return ok({ id: data });
}

export async function renameSpace(input: { id: string; name: string }): Promise<ActionResult> {
  await requireUser();
  const id = idSchema.safeParse(input.id);
  const name = nameSchema.safeParse(input.name);
  if (!id.success) return fail("Espaço inválido.");
  if (!name.success) return fail(name.error.issues[0]?.message ?? "Nome inválido.");
  const supabase = await createClient();
  const { data: space } = await supabase.from("spaces").select("cover_path").eq("id", id.data).maybeSingle();
  if (!space) return fail("Espaço não encontrado.");
  const { error } = await supabase.rpc("update_space", {
    p_space_id: id.data, p_name: name.data, p_cover_path: space.cover_path,
  });
  if (error) {
    console.error("[actions/renameSpace]", error);
    return fail("Não foi possível renomear. Espaços arquivados são somente leitura.");
  }
  revalidateAll();
  return ok(undefined);
}

export async function uploadSpaceCover(formData: FormData): Promise<ActionResult> {
  await requireUser();
  const id = idSchema.safeParse(formData.get("spaceId"));
  const file = photoFileSchema.safeParse(formData.get("file"));
  if (!id.success) return fail("Espaço inválido.");
  if (!file.success) return fail(file.error.issues[0]?.message ?? "Arquivo inválido.");

  const supabase = await createClient();
  const { data: space } = await supabase.from("spaces").select("name").eq("id", id.data).maybeSingle();
  if (!space) return fail("Espaço não encontrado.");

  const path = buildSpaceStoragePath(id.data, "cover", file.data.name);
  const { error: upErr } = await supabase.storage.from(PHOTOS_BUCKET)
    .upload(path, file.data, { contentType: file.data.type, upsert: false });
  if (upErr) {
    console.error("[actions/uploadSpaceCover] upload", upErr);
    return fail("Não foi possível enviar a capa.");
  }
  const { error } = await supabase.rpc("update_space", {
    p_space_id: id.data, p_name: space.name, p_cover_path: path,
  });
  if (error) {
    console.error("[actions/uploadSpaceCover] update", error);
    return fail("Não foi possível salvar a capa.");
  }
  revalidateAll();
  return ok(undefined);
}

export async function createSpaceInvite(input: { spaceId: string }): Promise<ActionResult<{ url: string }>> {
  await requireUser();
  const id = idSchema.safeParse(input.spaceId);
  if (!id.success) return fail("Espaço inválido.");
  const token = randomBytes(32).toString("hex");
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_space_invite", {
    p_space_id: id.data, p_token_hash: hashToken(token),
  });
  if (error) {
    console.error("[actions/createSpaceInvite]", error);
    return fail(error.message.includes("duas pessoas")
      ? "Este espaço já tem duas pessoas."
      : "Não foi possível gerar o convite. Só o responsável por um espaço ativo pode convidar.");
  }
  revalidatePath(`/spaces/${id.data}`);
  // Link relativo: não confiamos no Host vindo da requisição.
  return ok({ url: `/spaces/invite/${token}` });
}

export async function revokeSpaceInvite(input: { inviteId: string; spaceId: string }): Promise<ActionResult> {
  await requireUser();
  const id = idSchema.safeParse(input.inviteId);
  if (!id.success) return fail("Convite inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("revoke_space_invite", { p_invite_id: id.data });
  if (error || !data) return fail("Não foi possível cancelar o convite.");
  revalidatePath(`/spaces/${input.spaceId}`);
  return ok(undefined);
}

export async function acceptSpaceInvite(input: { token: string }): Promise<ActionResult<{ id: string }>> {
  await requireUser();
  const token = tokenSchema.safeParse(input.token);
  if (!token.success) return fail("Convite inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_space_invite", { p_token_hash: hashToken(token.data) });
  if (error || !data) {
    console.error("[actions/acceptSpaceInvite]", error);
    const msg = error?.message ?? "";
    if (msg.includes("outra pessoa")) return fail("Este espaço guarda a história de outra pessoa e não aceita novos participantes.");
    if (msg.includes("já participa")) return fail("Você já participa deste espaço.");
    if (msg.includes("duas pessoas")) return fail("Este espaço já tem duas pessoas.");
    return fail("Convite inválido, expirado ou já utilizado.");
  }
  await rememberSpace(data);
  revalidateAll();
  return ok({ id: data });
}

export async function leaveSpace(input: { spaceId: string }): Promise<ActionResult> {
  await requireUser();
  const id = idSchema.safeParse(input.spaceId);
  if (!id.success) return fail("Espaço inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("leave_space", { p_space_id: id.data });
  if (error || !data) {
    return fail(error?.message.includes("única pessoa")
      ? "Você é a única pessoa no espaço. Arquive-o em vez de sair."
      : "Não foi possível sair do espaço.");
  }
  const store = await cookies();
  if (store.get(ACTIVE_SPACE_COOKIE)?.value === id.data) store.delete(ACTIVE_SPACE_COOKIE);
  revalidateAll();
  return ok(undefined);
}

export async function removeSpaceMember(input: { spaceId: string; userId: string }): Promise<ActionResult> {
  await requireUser();
  const spaceId = idSchema.safeParse(input.spaceId);
  const userId = idSchema.safeParse(input.userId);
  if (!spaceId.success || !userId.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_space_member", {
    p_space_id: spaceId.data, p_user_id: userId.data,
  });
  if (error || !data) return fail("Não foi possível remover o acesso.");
  revalidatePath(`/spaces/${spaceId.data}`);
  return ok(undefined);
}

export async function archiveSpace(input: { spaceId: string }): Promise<ActionResult> {
  await requireUser();
  const id = idSchema.safeParse(input.spaceId);
  if (!id.success) return fail("Espaço inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("archive_space", { p_space_id: id.data });
  if (error || !data) return fail("Não foi possível arquivar. Apenas o responsável pode arquivar.");
  revalidateAll();
  return ok(undefined);
}

const moveSchema = z.object({
  sourceId: idSchema,
  targetId: idSchema,
  dateIds: z.array(idSchema).max(1000),
  noteIds: z.array(idSchema).max(1000),
  eventIds: z.array(idSchema).max(1000),
});

export async function moveLegacyRecords(
  input: z.input<typeof moveSchema>,
): Promise<ActionResult<{ dates: number; notes: number; events: number }>> {
  await requireUser();
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return fail("Seleção inválida.");
  const { sourceId, targetId, dateIds, noteIds, eventIds } = parsed.data;
  if (dateIds.length + noteIds.length + eventIds.length === 0) return fail("Selecione ao menos um item.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("move_legacy_records", {
    p_source: sourceId, p_target: targetId,
    p_date_ids: dateIds, p_note_ids: noteIds, p_event_ids: eventIds,
  });
  if (error || !data) {
    console.error("[actions/moveLegacyRecords]", error);
    return fail("Não foi possível mover. Confira se o espaço de destino está ativo.");
  }
  revalidateAll();
  return ok(data);
}

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

/** Data de início do relacionamento (qualquer pessoa ativa do espaço). */
export async function setSpaceStartedOn(input: { spaceId: string; startedOn: string | null }): Promise<ActionResult> {
  await requireUser();
  const id = idSchema.safeParse(input.spaceId);
  const day = dateOnly.safeParse(input.startedOn || null);
  if (!id.success || !day.success) return fail("Data inválida.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_space_started_on", {
    p_space_id: id.data, p_started_on: day.data,
  });
  if (error) {
    console.error("[actions/setSpaceStartedOn]", error);
    return fail(error.message.includes("futuro")
      ? "A data de início não pode estar no futuro."
      : "Não foi possível salvar a data. Espaços arquivados são somente leitura.");
  }
  revalidateAll();
  return ok(undefined);
}
