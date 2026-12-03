"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/require-user";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { getWritableActiveSpace, READ_ONLY_SPACE_MESSAGE } from "@/lib/spaces/active-space";
import { PHOTOS_BUCKET, buildDraftStoragePath } from "@/lib/supabase/storage";
import { photoFileSchema } from "@/lib/validations/photo";
import { trackEvent } from "@/actions/metrics";
import {
  CAPSULE_DEFAULT_LIMITS_MB,
  CAPSULE_MEDIA_BUCKET,
  CAPSULE_MIME,
  extensionForMime,
} from "@/lib/capsules/model";
import { PHOTO_LIMITS } from "@/lib/constants";

const id = z.string().uuid();

function friendly(error: { message?: string } | null, fallback: string): string {
  const msg = error?.message ?? "";
  const known = [
    "futuro", "Limite", "limite", "selada", "Adicione ao menos", "não aceita", "destinatário",
    "Ainda não chegou", "Somente", "esgotado", "maior que o limite", "segredo", "abertas fazem parte",
  ];
  return known.some((k) => msg.includes(k)) ? msg : fallback;
}

function revalidateCapsules(capsuleId?: string) {
  revalidatePath("/capsules");
  revalidatePath("/home");
  if (capsuleId) revalidatePath(`/capsules/${capsuleId}`);
}

// ---------------------------------------------------------------------------
// Criação e configurações
// ---------------------------------------------------------------------------

const capsuleFields = z.object({
  title: z.string().trim().min(1, "Dê um título à cápsula").max(120),
  description: z.string().trim().max(2000).optional().transform((v) => v || null),
  opensAt: z.string().datetime({ offset: true }),
  notifyDaysBefore: z.number().int().min(0).max(365).default(7),
  notifyOnContribution: z.boolean().default(true),
});

const createSchema = capsuleFields.extend({
  mode: z.enum(["self", "partner", "together"]),
  recipientId: id.nullable().optional(),
  secret: z.boolean().default(true),
});

export async function createCapsule(input: z.input<typeof createSchema>): Promise<ActionResult<{ id: string }>> {
  await requireUser();
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return fail("Confira os campos da cápsula.", parsed.error.flatten().fieldErrors);
  const space = await getWritableActiveSpace();
  if (!space) return fail(READ_ONLY_SPACE_MESSAGE);
  const d = parsed.data;
  if (d.mode === "partner" && !d.recipientId) return fail("Escolha para quem é a surpresa.");
  if (new Date(d.opensAt).getTime() <= Date.now() + 60_000) return fail("A data de abertura precisa estar no futuro.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("time_capsules").insert({
    space_id: space.id,
    title: d.title,
    description: d.description,
    mode: d.mode,
    recipient_id: d.mode === "partner" ? d.recipientId! : null,
    secret_contributions: d.mode === "together" ? d.secret : true,
    opens_at: d.opensAt,
    notify_days_before: d.notifyDaysBefore,
    notify_on_contribution: d.notifyOnContribution,
  }).select("id").single();
  if (error || !data) {
    console.error("[actions/createCapsule]", error);
    return fail(friendly(error, "Não foi possível criar a cápsula."));
  }
  void trackEvent("capsule_created", { mode: d.mode });
  revalidateCapsules();
  return ok({ id: data.id });
}

const updateSchema = capsuleFields.extend({ id, secret: z.boolean().optional() });

export async function updateCapsule(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  await requireUser();
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return fail("Confira os campos da cápsula.", parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.from("time_capsules").update({
    title: d.title,
    description: d.description,
    opens_at: d.opensAt,
    notify_days_before: d.notifyDaysBefore,
    notify_on_contribution: d.notifyOnContribution,
    ...(d.secret !== undefined ? { secret_contributions: d.secret } : {}),
  }).eq("id", d.id).select("id").maybeSingle();
  if (error || !data) {
    console.error("[actions/updateCapsule]", error);
    return fail(friendly(error, "Só quem criou a cápsula pode alterá-la, e apenas antes de selar."));
  }
  revalidateCapsules(d.id);
  return ok(undefined);
}

export async function setCapsuleCover(formData: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const capsuleId = id.safeParse(formData.get("capsuleId"));
  const file = photoFileSchema.safeParse(formData.get("file"));
  if (!capsuleId.success) return fail("Cápsula inválida.");
  if (!file.success) return fail(file.error.issues[0]?.message ?? "Imagem inválida.");
  const supabase = await createClient();
  const { data: capsule } = await supabase.from("time_capsules")
    .select("id, space_id, created_by, status").eq("id", capsuleId.data).maybeSingle();
  if (!capsule || capsule.created_by !== user.id || !["draft", "collecting"].includes(capsule.status)) {
    return fail("Só quem criou a cápsula troca a capa, antes de selar.");
  }
  const path = `capsules/${capsule.space_id}/${capsule.id}/${user.id}/cover-${crypto.randomUUID()}.${extensionForMime(file.data.type)}`;
  const { error: upErr } = await supabase.storage.from(CAPSULE_MEDIA_BUCKET)
    .upload(path, file.data, { contentType: file.data.type, upsert: false });
  if (upErr) {
    console.error("[actions/setCapsuleCover] upload", upErr);
    return fail("Não foi possível enviar a capa.");
  }
  const { data: updated, error } = await supabase.from("time_capsules")
    .update({ cover_path: path }).eq("id", capsule.id).select("id").maybeSingle();
  if (error || !updated) {
    console.error("[actions/setCapsuleCover] update", error);
    await supabase.storage.from(CAPSULE_MEDIA_BUCKET).remove([path]);
    return fail("Não foi possível salvar a capa.");
  }
  revalidateCapsules(capsule.id);
  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Conteúdo
// ---------------------------------------------------------------------------

const prepareSchema = z.object({
  capsuleId: id,
  kind: z.enum(["photo", "video", "audio"]),
  mime: z.string().min(3).max(100),
  size: z.number().int().positive(),
  /** Miniatura (foto) ou pôster (vídeo) gerado no navegador. */
  withThumb: z.boolean().optional(),
  durationSeconds: z.number().nonnegative().max(60 * 60 * 6).nullable().optional(),
});

/**
 * Valida o arquivo e devolve o caminho de destino. O envio em si é feito pelo
 * navegador direto ao Storage (com progresso), autorizado pela policy
 * capsule_media_insert; depois o item é registrado com addCapsuleItem.
 */
export async function prepareCapsuleUpload(
  input: z.input<typeof prepareSchema>,
): Promise<ActionResult<{
  path: string; thumbPath: string | null; bucket: string; maxBytes: number; reservationId: string | null;
}>> {
  const user = await requireUser();
  const parsed = prepareSchema.safeParse(input);
  if (!parsed.success) return fail("Arquivo inválido.");
  const { capsuleId, kind, mime, size, withThumb, durationSeconds } = parsed.data;
  const base = mime.split(";")[0].trim().toLowerCase();
  if (!CAPSULE_MIME[kind].includes(base)) {
    return fail(`Formato não suportado para ${kind === "photo" ? "fotos" : kind === "video" ? "vídeos" : "áudios"}.`);
  }
  const supabase = await createClient();
  const { data: capsule } = await supabase.from("time_capsules")
    .select("id, space_id, status, mode, created_by").eq("id", capsuleId).maybeSingle();
  if (!capsule) return fail("Cápsula não encontrada.");
  const canAdd = (capsule.status === "draft" && capsule.created_by === user.id)
    || (capsule.status === "collecting" && capsule.mode === "together");
  if (!canAdd) return fail("Esta cápsula não aceita novos conteúdos.");

  const key = kind === "photo" ? "capsule_image_mb" : kind === "video" ? "capsule_video_mb" : "capsule_audio_mb";
  const { data: limitMb } = await supabase.rpc("space_plan_limit", { p_space_id: capsule.space_id, p_key: key });
  const maxBytes = Math.min(
    Number(limitMb ?? CAPSULE_DEFAULT_LIMITS_MB[kind]) * 1024 * 1024,
    50 * 1024 * 1024, // limite do bucket
  );
  if (size > maxBytes) {
    return fail(`Arquivo grande demais. O limite atual é ${Math.floor(maxBytes / 1024 / 1024)} MB.`);
  }
  if (kind !== "photo" && durationSeconds) {
    const { data: maxSeconds } = await supabase.rpc("space_plan_limit", {
      p_space_id: capsule.space_id, p_key: kind === "video" ? "video_max_seconds" : "audio_max_seconds",
    });
    if (maxSeconds && durationSeconds > Number(maxSeconds) + 1) {
      const min = Math.floor(Number(maxSeconds) / 60);
      return fail(`${kind === "video" ? "Vídeo" : "Áudio"} longo demais. O limite atual é de ${min} minutos.`);
    }
  }

  // Reserva o espaço durante o envio (só bloqueia quando o limite do plano
  // estiver ativado; hoje ele é apenas calculado e exibido).
  const { data: reservation } = await supabase.rpc("reserve_storage", {
    p_space_id: capsule.space_id, p_bytes: size, p_kind: kind,
  });
  const r = (reservation ?? {}) as { ok?: boolean; reason?: string; reservation_id?: string };
  if (r.ok === false && r.reason === "quota") {
    return fail("O espaço atingiu o limite de armazenamento do plano.");
  }

  const folder = `capsules/${capsule.space_id}/${capsule.id}/${user.id}`;
  const uuid = crypto.randomUUID();
  const path = `${folder}/${uuid}.${extensionForMime(base)}`;
  const thumbPath = withThumb && kind !== "audio" ? `${folder}/${uuid}.thumb.webp` : null;
  return ok({ path, thumbPath, bucket: CAPSULE_MEDIA_BUCKET, maxBytes, reservationId: r.reservation_id ?? null });
}

const addSchema = z.discriminatedUnion("kind", [
  z.object({ capsuleId: id, kind: z.enum(["text", "letter"]), body: z.string().trim().min(1, "Escreva algo").max(20000) }),
  z.object({ capsuleId: id, kind: z.literal("memory"), dateId: id }),
  z.object({
    capsuleId: id,
    kind: z.enum(["photo", "video", "audio"]),
    path: z.string().min(10).max(500),
    mime: z.string().min(3).max(100),
    size: z.number().int().positive(),
    durationSeconds: z.number().nonnegative().max(60 * 60 * 6).nullable().optional(),
    thumbPath: z.string().min(10).max(500).nullable().optional(),
    reservationId: id.nullable().optional(),
  }),
]);

export async function addCapsuleItem(input: z.input<typeof addSchema>): Promise<ActionResult<{ id: string }>> {
  await requireUser();
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Conteúdo inválido.");
  const d = parsed.data;
  const supabase = await createClient();
  const { count } = await supabase.from("time_capsule_items")
    .select("id", { count: "exact", head: true }).eq("capsule_id", d.capsuleId);
  const row =
    "body" in d ? { capsule_id: d.capsuleId, kind: d.kind, body: d.body }
    : "dateId" in d ? { capsule_id: d.capsuleId, kind: d.kind, date_id: d.dateId }
    : {
      capsule_id: d.capsuleId, kind: d.kind, storage_path: d.path,
      mime_type: d.mime.split(";")[0].trim().toLowerCase(), size_bytes: d.size,
      duration_seconds: d.durationSeconds ?? null,
      thumb_path: d.thumbPath ?? null,
    };
  const { data, error } = await supabase.from("time_capsule_items")
    .insert({ ...row, position: count ?? 0 }).select("id").single();
  if ("reservationId" in d && d.reservationId) {
    await supabase.rpc("release_storage_reservation", { p_id: d.reservationId });
  }
  if (error || !data) {
    console.error("[actions/addCapsuleItem]", error?.code);
    // Envio órfão: o próprio autor pode apagar o arquivo que não foi usado.
    if ("path" in d) {
      await supabase.storage.from(CAPSULE_MEDIA_BUCKET)
        .remove([d.path, ...(d.thumbPath ? [d.thumbPath] : [])]);
    }
    return fail(friendly(error, "Não foi possível guardar este conteúdo."));
  }
  void trackEvent("capsule_item_added", { kind: d.kind });
  revalidateCapsules(d.capsuleId);
  return ok({ id: data.id });
}

/** Apaga um arquivo enviado que não chegou a virar conteúdo (envio interrompido). */
export async function discardCapsuleUpload(input: {
  path: string; thumbPath?: string | null; reservationId?: string | null;
}): Promise<ActionResult> {
  const user = await requireUser();
  const own = (p: unknown): p is string => typeof p === "string" && p.startsWith("capsules/")
    && !p.includes("..") && p.split("/")[3] === user.id;
  if (!own(input.path)) return fail("Caminho inválido.");
  const supabase = await createClient();
  if (input.reservationId && id.safeParse(input.reservationId).success) {
    await supabase.rpc("release_storage_reservation", { p_id: input.reservationId });
  }
  // A policy capsule_media_delete_own_unused só permite apagar arquivos
  // próprios que não viraram conteúdo de nenhuma cápsula.
  await supabase.storage.from(CAPSULE_MEDIA_BUCKET)
    .remove([input.path, ...(own(input.thumbPath) ? [input.thumbPath] : [])]);
  return ok(undefined);
}

export async function updateCapsuleText(input: { itemId: string; body: string }): Promise<ActionResult> {
  await requireUser();
  const itemId = id.safeParse(input.itemId);
  const body = z.string().trim().min(1).max(20000).safeParse(input.body);
  if (!itemId.success || !body.success) return fail("Texto inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("time_capsule_items")
    .update({ body: body.data }).eq("id", itemId.data).select("capsule_id").maybeSingle();
  if (error || !data) return fail(friendly(error, "Não foi possível salvar o texto."));
  revalidateCapsules(data.capsule_id);
  return ok(undefined);
}

export async function removeCapsuleItem(input: { itemId: string; capsuleId: string }): Promise<ActionResult> {
  await requireUser();
  const itemId = id.safeParse(input.itemId);
  if (!itemId.success) return fail("Conteúdo inválido.");
  const supabase = await createClient();
  const { data: paths, error } = await supabase.rpc("remove_capsule_item", { p_item_id: itemId.data });
  if (error) return fail(friendly(error, "Não foi possível remover."));
  // Conteúdo próprio de cápsula ainda não aberta: o arquivo principal e a miniatura saem juntos.
  if (paths?.length) await supabase.storage.from(CAPSULE_MEDIA_BUCKET).remove(paths);
  revalidateCapsules(input.capsuleId);
  return ok(undefined);
}

/** Retira tudo o que eu guardei numa cápsula ainda não aberta (privacidade). */
export async function withdrawMyContributions(input: { capsuleId: string }): Promise<ActionResult<{ count: number }>> {
  await requireUser();
  const capsuleId = id.safeParse(input.capsuleId);
  if (!capsuleId.success) return fail("Cápsula inválida.");
  const supabase = await createClient();
  const { data: paths, error } = await supabase.rpc("withdraw_my_capsule_items", { p_capsule_id: capsuleId.data });
  if (error) return fail(friendly(error, "Não foi possível retirar suas contribuições."));
  if (paths?.length) await supabase.storage.from(CAPSULE_MEDIA_BUCKET).remove(paths);
  revalidateCapsules(capsuleId.data);
  return ok({ count: paths?.length ?? 0 });
}

// ---------------------------------------------------------------------------
// Ciclo de vida
// ---------------------------------------------------------------------------

async function lifecycle(rpc: "seal_capsule" | "cancel_capsule" | "archive_capsule", capsuleId: string, fallback: string) {
  await requireUser();
  const parsed = id.safeParse(capsuleId);
  if (!parsed.success) return fail("Cápsula inválida.");
  const supabase = await createClient();
  const { error } = await supabase.rpc(rpc, { p_capsule_id: parsed.data });
  if (error) {
    console.error(`[actions/${rpc}]`, error);
    return fail(friendly(error, fallback));
  }
  revalidateCapsules(parsed.data);
  return ok(undefined);
}

export async function sealCapsule(input: { capsuleId: string }): Promise<ActionResult> {
  const res = await lifecycle("seal_capsule", input.capsuleId, "Não foi possível selar a cápsula.");
  if (res.ok) void trackEvent("capsule_sealed");
  return res;
}

export async function cancelCapsule(input: { capsuleId: string }): Promise<ActionResult> {
  return lifecycle("cancel_capsule", input.capsuleId, "Não foi possível cancelar a cápsula.");
}

export async function archiveCapsule(input: { capsuleId: string }): Promise<ActionResult> {
  return lifecycle("archive_capsule", input.capsuleId, "Não foi possível arquivar a cápsula.");
}

/** Abertura: o banco confere a data com o horário do servidor. */
export async function openCapsule(input: { capsuleId: string }): Promise<ActionResult<{ openedAt: string }>> {
  await requireUser();
  const parsed = id.safeParse(input.capsuleId);
  if (!parsed.success) return fail("Cápsula inválida.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("open_capsule", { p_capsule_id: parsed.data });
  if (error || !data) {
    console.error("[actions/openCapsule]", error);
    return fail(friendly(error, "Esta cápsula ainda não pode ser aberta."));
  }
  void trackEvent("capsule_opened");
  revalidateCapsules(parsed.data);
  return ok({ openedAt: data });
}

export async function setCapsuleFeeling(input: { capsuleId: string; feeling: string }): Promise<ActionResult> {
  await requireUser();
  const parsed = id.safeParse(input.capsuleId);
  const feeling = z.string().max(1000).safeParse(input.feeling ?? "");
  if (!parsed.success || !feeling.success) return fail("Texto inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_capsule_feeling", {
    p_capsule_id: parsed.data, p_feeling: feeling.data,
  });
  if (error || !data) return fail("Não foi possível guardar.");
  revalidateCapsules(parsed.data);
  return ok(undefined);
}

export async function setItemMemoryUse(input: { itemId: string; capsuleId: string; allow: boolean }): Promise<ActionResult> {
  await requireUser();
  const itemId = id.safeParse(input.itemId);
  if (!itemId.success) return fail("Conteúdo inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("time_capsule_items")
    .update({ allow_memory_use: !!input.allow }).eq("id", itemId.data).select("id").maybeSingle();
  if (error || !data) return fail("Só o autor decide, e depois da abertura.");
  revalidateCapsules(input.capsuleId);
  return ok(undefined);
}

/**
 * Transforma uma cápsula aberta numa memória do espaço. Só entram itens do
 * próprio usuário ou que o autor autorizou (allow_memory_use). Fotos são
 * copiadas para a pasta de memórias; vídeos e áudios continuam na cápsula.
 */
export async function capsuleToMemory(input: { capsuleId: string; itemIds: string[] }): Promise<ActionResult<{ dateId: string; skipped: number }>> {
  const user = await requireUser();
  const capsuleId = id.safeParse(input.capsuleId);
  const itemIds = z.array(id).max(200).safeParse(input.itemIds);
  if (!capsuleId.success || !itemIds.success || itemIds.data.length === 0) return fail("Selecione o que entra na memória.");
  const space = await getWritableActiveSpace();
  if (!space) return fail(READ_ONLY_SPACE_MESSAGE);
  const supabase = await createClient();

  const { data: capsule } = await supabase.from("time_capsules")
    .select("id, space_id, title, status, opens_at").eq("id", capsuleId.data).maybeSingle();
  if (!capsule || capsule.space_id !== space.id || !["opened", "archived"].includes(capsule.status)) {
    return fail("A cápsula precisa estar aberta e no espaço selecionado.");
  }
  // RLS: só retorna itens legíveis (cápsula aberta e pessoa destinatária).
  const { data: items } = await supabase.from("time_capsule_items")
    .select("id, kind, author_id, body, storage_path, mime_type, size_bytes, allow_memory_use")
    .in("id", itemIds.data).eq("capsule_id", capsule.id).is("withdrawn_at", null);
  const allowed = (items ?? []).filter((i) => i.author_id === user.id || i.allow_memory_use);
  if (!allowed.length) return fail("Nenhum dos itens escolhidos foi autorizado pelos autores.");

  const { data: profiles } = await supabase.rpc("get_space_members", { p_space_id: space.id });
  const nameOf = new Map((profiles ?? []).map((p) => [p.user_id, (p.full_name ?? "").split(" ")[0] || "Alguém"]));

  const texts = allowed.filter((i) => (i.kind === "text" || i.kind === "letter") && i.body)
    .map((i) => `${i.body!.trim()}\n— ${nameOf.get(i.author_id) ?? "Alguém"}`);
  const description = [
    `Memória criada a partir da cápsula do tempo aberta em ${new Date(capsule.opens_at).toLocaleDateString("pt-BR")}.`,
    ...texts,
  ].join("\n\n").slice(0, 5000);

  let skipped = 0;
  const photoPaths: string[] = [];
  for (const p of allowed.filter((i) => i.kind === "photo" && i.storage_path)) {
    if ((p.size_bytes ?? 0) > PHOTO_LIMITS.MAX_BYTES || !PHOTO_LIMITS.ALLOWED_MIME_TYPES.includes(p.mime_type as never)) {
      skipped++;
      continue;
    }
    const { data: blob, error: dlErr } = await supabase.storage.from(CAPSULE_MEDIA_BUCKET).download(p.storage_path!);
    if (dlErr || !blob) { skipped++; continue; }
    const target = buildDraftStoragePath(user.id, `foto.${extensionForMime(p.mime_type ?? "image/jpeg")}`);
    const { error: upErr } = await supabase.storage.from(PHOTOS_BUCKET)
      .upload(target, blob, { contentType: p.mime_type ?? "image/jpeg", upsert: false });
    if (upErr) { skipped++; continue; }
    photoPaths.push(target);
  }
  skipped += allowed.filter((i) => i.kind === "video" || i.kind === "audio").length;

  const { data: dateId, error } = await supabase.rpc("create_date_with_relations", {
    p_space_id: space.id,
    p_title: capsule.title.slice(0, 120),
    p_description: description,
    p_location: null,
    p_rating: null,
    p_happened_at: new Date().toISOString(),
    p_tag_names: ["cápsula do tempo"],
    p_photo_paths: photoPaths.slice(0, PHOTO_LIMITS.MAX_PER_DATE),
  });
  if (error || !dateId) {
    console.error("[actions/capsuleToMemory]", error);
    return fail("Não foi possível criar a memória.");
  }
  revalidatePath("/timeline");
  revalidatePath("/home");
  return ok({ dateId, skipped });
}

// ---------------------------------------------------------------------------
// Notificações
// ---------------------------------------------------------------------------

export async function markNotificationsRead(input: { ids: string[] | null }): Promise<ActionResult> {
  await requireUser();
  const ids = input.ids === null ? null : z.array(id).max(100).safeParse(input.ids);
  if (ids && !ids.success) return fail("Inválido.");
  const supabase = await createClient();
  await supabase.rpc("mark_notifications_read", { p_ids: ids ? ids.data : null });
  revalidatePath("/", "layout");
  return ok(undefined);
}
