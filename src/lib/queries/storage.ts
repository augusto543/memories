import "server-only";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type StorageCategory =
  | "photos" | "thumbnails" | "videos" | "audios" | "trash" | "temporary" | "protected" | "other";

export interface StorageOverview {
  used: number;
  /** null = plano sem limite definido. */
  limit: number | null;
  reserved: number;
  /** false: o limite é calculado e exibido, mas ainda não bloqueia envios. */
  enforced: boolean;
  plan: string;
  trashRetentionDays: number;
  categories: { key: StorageCategory; bytes: number; files: number }[];
  /** 0..1 (ou mais, se passou do limite); null sem limite. */
  ratio: number | null;
  alert: 75 | 90 | 100 | null;
  largest: { photoId: string; dateId: string; dateTitle: string; bytes: number; createdAt: string }[];
}

const ORDER: StorageCategory[] = ["photos", "thumbnails", "videos", "audios", "trash", "temporary", "protected", "other"];

export const PLAN_LABEL: Record<string, string> = {
  free: "Gratuito",
  premium: "Premium",
  premium_plus: "Premium Plus",
};

/** Uso real (metadados do Storage) do espaço, por categoria. */
export async function getStorageOverview(spaceId: string): Promise<StorageOverview> {
  const supabase = await createClient();
  const [summaryRes, largestRes] = await Promise.all([
    supabase.rpc("space_storage_summary", { p_space_id: spaceId }),
    supabase.rpc("space_largest_photos", { p_space_id: spaceId, p_limit: 8 }),
  ]);
  if (summaryRes.error || !summaryRes.data) {
    if (summaryRes.error) console.error("[queries/getStorageOverview]", summaryRes.error.code);
    notFound();
  }
  const s = summaryRes.data as {
    used: number; limit: number | null; reserved: number; enforced: boolean; plan: string | null;
    trash_retention_days: number | null;
    categories: Partial<Record<StorageCategory, { bytes: number; files: number }>>;
  };
  const used = Number(s.used ?? 0);
  const limit = s.limit === null || s.limit === undefined ? null : Number(s.limit);
  const ratio = limit ? used / limit : null;
  const alert = ratio === null ? null : ratio >= 1 ? 100 : ratio >= 0.9 ? 90 : ratio >= 0.75 ? 75 : null;

  // Métrica técnica (sem conteúdo): a tela foi aberta.
  void supabase.rpc("track_event", { p_event: "storage_viewed", p_space_id: spaceId, p_props: {} });

  return {
    used,
    limit,
    reserved: Number(s.reserved ?? 0),
    enforced: !!s.enforced,
    plan: s.plan ?? "free",
    trashRetentionDays: Number(s.trash_retention_days ?? 30),
    categories: ORDER
      .map((key) => ({ key, bytes: Number(s.categories?.[key]?.bytes ?? 0), files: Number(s.categories?.[key]?.files ?? 0) }))
      .filter((c) => c.files > 0),
    ratio,
    alert,
    largest: (largestRes.data ?? []).map((r) => ({
      photoId: r.photo_id, dateId: r.date_id, dateTitle: r.date_title, bytes: Number(r.bytes), createdAt: r.created_at,
    })),
  };
}

export interface TrashEntry {
  kind: "memory" | "photo";
  id: string;
  dateId: string;
  title: string | null;
  deletedAt: string;
  deletedByName: string | null;
  restoreUntil: string;
  canRestore: boolean;
}

/** Itens excluídos (exclusão lógica) do espaço, dentro e fora do prazo. */
export async function getTrash(spaceId: string): Promise<TrashEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_space_trash", { p_space_id: spaceId });
  if (error) {
    console.error("[queries/getTrash]", error.code);
    return [];
  }
  return (data ?? []).map((r) => ({
    kind: r.kind,
    id: r.id,
    dateId: r.date_id,
    title: r.title,
    deletedAt: r.deleted_at,
    deletedByName: r.deleted_by_name,
    restoreUntil: r.restore_until,
    canRestore: r.can_restore,
  }));
}
