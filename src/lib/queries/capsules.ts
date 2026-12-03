import "server-only";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireActiveSpace, type ActiveSpace } from "@/lib/spaces/active-space";
import { getSpaceMembers, type SpaceMember } from "@/lib/queries/spaces";
import {
  CAPSULE_MEDIA_BUCKET,
  capsuleStage,
  type CapsuleItemKind,
  type CapsuleMode,
  type CapsuleStage,
  type CapsuleStatus,
} from "@/lib/capsules/model";
import type { TimeCapsuleRow } from "@/types/database";

/**
 * URLs de mídia das cápsulas: curtas (5 min) e emitidas só depois de o
 * Storage validar a permissão e a data de abertura (policy capsule_media_select).
 */
export const CAPSULE_URL_TTL_SECONDS = 5 * 60;

export async function signCapsulePaths(paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from(CAPSULE_MEDIA_BUCKET)
    .createSignedUrls(unique, CAPSULE_URL_TTL_SECONDS);
  if (error || !data) {
    console.error("[capsules] sign", error);
    return new Map();
  }
  const out = new Map<string, string>();
  data.forEach((d, i) => { if (d.signedUrl) out.set(unique[i], d.signedUrl); });
  return out;
}

export interface CapsuleSummaryKind {
  kind: CapsuleItemKind;
  count: number;
}

export interface CapsuleCard {
  id: string;
  title: string;
  description: string | null;
  mode: CapsuleMode;
  status: CapsuleStatus;
  stage: CapsuleStage;
  opensAt: string;
  createdAt: string;
  sealedAt: string | null;
  coverUrl: string | null;
  createdBy: string;
  recipientId: string | null;
  secret: boolean;
  notifyDaysBefore: number;
  notifyOnContribution: boolean;
  isAuthor: boolean;
  isRecipient: boolean;
  kinds: CapsuleSummaryKind[];
  contributors: string[];
  openedByMe: boolean;
}

export interface CapsuleListData {
  space: ActiveSpace;
  serverNow: string;
  members: SpaceMember[];
  capsules: CapsuleCard[];
}

async function summaries(ids: string[]): Promise<Map<string, { kinds: CapsuleSummaryKind[]; contributors: string[] }>> {
  const supabase = await createClient();
  const out = new Map<string, { kinds: CapsuleSummaryKind[]; contributors: string[] }>();
  await Promise.all(ids.map(async (id) => {
    const { data } = await supabase.rpc("capsule_content_summary", { p_capsule_id: id });
    const kinds = new Map<CapsuleItemKind, number>();
    const contributors = new Set<string>();
    for (const r of data ?? []) {
      kinds.set(r.kind as CapsuleItemKind, (kinds.get(r.kind as CapsuleItemKind) ?? 0) + r.items);
      contributors.add(r.author_id);
    }
    out.set(id, {
      kinds: [...kinds.entries()].map(([kind, count]) => ({ kind, count })),
      contributors: [...contributors],
    });
  }));
  return out;
}

function toCard(
  c: TimeCapsuleRow,
  viewerId: string,
  nowMs: number,
  openedIds: Set<string>,
  coverUrls: Map<string, string>,
  sum?: { kinds: CapsuleSummaryKind[]; contributors: string[] },
): CapsuleCard {
  const openedByMe = openedIds.has(c.id);
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    mode: c.mode,
    status: c.status,
    stage: capsuleStage(c, nowMs, openedByMe),
    opensAt: c.opens_at,
    createdAt: c.created_at,
    sealedAt: c.sealed_at,
    coverUrl: c.cover_path ? coverUrls.get(c.cover_path) ?? null : null,
    createdBy: c.created_by,
    recipientId: c.recipient_id,
    secret: c.secret_contributions,
    notifyDaysBefore: c.notify_days_before,
    notifyOnContribution: c.notify_on_contribution,
    isAuthor: c.created_by === viewerId,
    isRecipient: c.recipient_id === viewerId,
    kinds: sum?.kinds ?? [],
    contributors: sum?.contributors ?? [],
    openedByMe,
  };
}

/** Cápsulas visíveis no espaço selecionado (o RLS decide quais). */
export async function getCapsules(opts: { withSummary?: boolean; withCovers?: boolean } = {}): Promise<CapsuleListData> {
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const [capsRes, openRes, members] = await Promise.all([
    supabase.from("time_capsules").select("*").eq("space_id", space.id)
      .order("opens_at", { ascending: true }).limit(500),
    supabase.from("time_capsule_openings").select("capsule_id").eq("user_id", space.viewerId),
    getSpaceMembers(space.id),
  ]);
  if (capsRes.error) {
    console.error("[queries/getCapsules]", capsRes.error);
    if (capsRes.error.code === "42P01" || capsRes.error.code === "PGRST205") {
      throw new Error("A migration das cápsulas ainda não foi aplicada no banco.");
    }
    throw new Error("Não foi possível carregar as cápsulas.");
  }
  const rows = capsRes.data ?? [];
  const openedIds = new Set((openRes.data ?? []).map((o) => o.capsule_id));
  const coverUrls = opts.withCovers === false
    ? new Map<string, string>()
    : await signCapsulePaths(rows.map((r) => r.cover_path ?? "").filter(Boolean));
  const sums = opts.withSummary === false ? new Map() : await summaries(rows.map((r) => r.id));
  const nowMs = Date.now();
  return {
    space,
    serverNow: new Date(nowMs).toISOString(),
    members,
    capsules: rows.map((c) => toCard(c, space.viewerId, nowMs, openedIds, coverUrls, sums.get(c.id))),
  };
}

export interface CapsuleItemView {
  id: string;
  kind: CapsuleItemKind;
  authorId: string;
  body: string | null;
  mediaUrl: string | null;
  /** Miniatura (foto) ou pôster (vídeo); mesmas regras de acesso do arquivo. */
  thumbUrl: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  durationSeconds: number | null;
  memory: { id: string; title: string; happenedAt: string } | null;
  allowMemoryUse: boolean;
  createdAt: string;
}

export interface CapsuleDetail {
  space: ActiveSpace;
  serverNow: string;
  capsule: CapsuleCard;
  members: SpaceMember[];
  /** Conteúdo legível para quem está vendo (o RLS filtra o resto). */
  items: CapsuleItemView[];
  openings: { userId: string; openedAt: string; feeling: string | null }[];
  canContribute: boolean;
  /** Para a seleção de "referência a memória". */
  memories: { id: string; title: string; happenedAt: string }[];
}

export async function getCapsuleDetail(id: string): Promise<CapsuleDetail> {
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const { data: capsule, error } = await supabase.from("time_capsules").select("*").eq("id", id).maybeSingle();
  if (error) console.error("[queries/getCapsuleDetail]", error);
  if (!capsule || capsule.space_id !== space.id) notFound();

  const [itemsRes, openingsRes, members, sums] = await Promise.all([
    supabase.from("time_capsule_items")
      .select("*, date:dates(id, title, happened_at)")
      .eq("capsule_id", id)
      .is("withdrawn_at", null)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase.from("time_capsule_openings").select("*").eq("capsule_id", id),
    getSpaceMembers(space.id),
    summaries([id]),
  ]);

  type ItemJoin = {
    id: string; kind: CapsuleItemKind; author_id: string; body: string | null;
    storage_path: string | null; thumb_path: string | null; mime_type: string | null; size_bytes: number | null;
    duration_seconds: number | null; allow_memory_use: boolean; created_at: string;
    date: { id: string; title: string; happened_at: string } | null;
  };
  const itemRows = (itemsRes.data ?? []) as unknown as ItemJoin[];
  const urls = await signCapsulePaths([
    ...itemRows.map((i) => i.storage_path ?? ""),
    ...itemRows.map((i) => i.thumb_path ?? ""),
    capsule.cover_path ?? "",
  ]);
  const openings = (openingsRes.data ?? []).map((o) => ({
    userId: o.user_id, openedAt: o.opened_at, feeling: o.feeling,
  }));
  const openedIds = new Set(openings.some((o) => o.userId === space.viewerId) ? [id] : []);
  const card = toCard(capsule, space.viewerId, Date.now(), openedIds, urls, sums.get(id));

  const canContribute = space.canWrite && (
    (capsule.status === "draft" && capsule.created_by === space.viewerId)
    || (capsule.status === "collecting" && capsule.mode === "together")
  );

  let memories: CapsuleDetail["memories"] = [];
  if (canContribute) {
    const { data } = await supabase.from("dates").select("id, title, happened_at")
      .eq("space_id", space.id).eq("is_deleted", false)
      .order("happened_at", { ascending: false }).limit(300);
    memories = (data ?? []).map((d) => ({ id: d.id, title: d.title, happenedAt: d.happened_at }));
  }

  return {
    space,
    serverNow: new Date().toISOString(),
    capsule: card,
    members,
    items: itemRows.map((i) => ({
      id: i.id,
      kind: i.kind,
      authorId: i.author_id,
      body: i.body,
      mediaUrl: i.storage_path ? urls.get(i.storage_path) ?? null : null,
      thumbUrl: i.thumb_path ? urls.get(i.thumb_path) ?? null : null,
      mimeType: i.mime_type,
      sizeBytes: i.size_bytes,
      durationSeconds: i.duration_seconds,
      memory: i.date ? { id: i.date.id, title: i.date.title, happenedAt: i.date.happened_at } : null,
      allowMemoryUse: i.allow_memory_use,
      createdAt: i.created_at,
    })),
    openings,
    canContribute,
    memories,
  };
}
