import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";

/**
 * O espaço selecionado fica num cookie apenas como preferência de navegação.
 * Ele nunca concede acesso: toda leitura/escrita é autorizada pelo RLS a
 * partir da participação ativa no espaço, e o cookie é validado contra a
 * lista de espaços do usuário a cada request.
 */
export const ACTIVE_SPACE_COOKIE = "memories_space";

export interface SpaceSummary {
  id: string;
  name: string;
  coverPath: string | null;
  isLegacy: boolean;
  archivedAt: string | null;
  role: "owner" | "member";
  memberCount: number;
  createdAt: string;
  /** Início do relacionamento (YYYY-MM-DD), opcional. */
  startedOn: string | null;
}

export interface ActiveSpace extends SpaceSummary {
  /** Espaço não arquivado: pode criar e editar conteúdo. */
  canWrite: boolean;
  viewerId: string;
}

interface MembershipRow {
  role: "owner" | "member";
  space: {
    id: string;
    name: string;
    cover_path: string | null;
    is_legacy: boolean;
    archived_at: string | null;
    created_at: string;
    started_on: string | null;
  } | null;
}

/** Espaços em que o usuário participa ativamente (inclusive arquivados). */
export const getMySpaces = cache(async (): Promise<SpaceSummary[]> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("space_members")
    .select("role, space:spaces(id, name, cover_path, is_legacy, archived_at, created_at, started_on)")
    .eq("user_id", user.id)
    .is("left_at", null);
  if (error) {
    console.error("[spaces/getMySpaces]", error);
    throw new Error("Não foi possível carregar seus espaços. Verifique se a migration de espaços foi aplicada.");
  }

  const rows = ((data ?? []) as unknown as MembershipRow[]).filter((r) => r.space);
  const ids = rows.map((r) => r.space!.id);
  const counts = new Map<string, number>();
  if (ids.length) {
    const { data: members } = await supabase
      .from("space_members")
      .select("space_id")
      .in("space_id", ids)
      .is("left_at", null);
    for (const m of members ?? []) counts.set(m.space_id, (counts.get(m.space_id) ?? 0) + 1);
  }

  return rows
    .map((r) => ({
      id: r.space!.id,
      name: r.space!.name,
      coverPath: r.space!.cover_path,
      isLegacy: r.space!.is_legacy,
      archivedAt: r.space!.archived_at,
      role: r.role,
      memberCount: counts.get(r.space!.id) ?? 1,
      createdAt: r.space!.created_at,
      startedOn: r.space!.started_on ?? null,
    }))
    .sort((a, b) =>
      Number(!!a.archivedAt) - Number(!!b.archivedAt)
      || Number(a.isLegacy) - Number(b.isLegacy)
      || b.memberCount - a.memberCount
      || a.createdAt.localeCompare(b.createdAt));
});

/** Espaço atualmente selecionado, ou null se o usuário ainda não tem nenhum. */
export const getActiveSpace = cache(async (): Promise<ActiveSpace | null> => {
  const user = await requireUser();
  const spaces = await getMySpaces();
  if (spaces.length === 0) return null;
  const cookieStore = await cookies();
  const preferred = cookieStore.get(ACTIVE_SPACE_COOKIE)?.value;
  const space = spaces.find((s) => s.id === preferred) ?? spaces[0];
  return { ...space, canWrite: !space.archivedAt, viewerId: user.id };
});

/** Para server actions que criam conteúdo no espaço selecionado. */
export async function getWritableActiveSpace(): Promise<ActiveSpace | null> {
  const space = await getActiveSpace();
  return space?.canWrite ? space : null;
}

export const READ_ONLY_SPACE_MESSAGE =
  "Selecione um espaço ativo. Espaços arquivados são somente leitura.";

/** Para páginas e consultas que dependem de um espaço: sem espaço, vai para /spaces. */
export async function requireActiveSpace(): Promise<ActiveSpace> {
  const space = await getActiveSpace();
  if (!space) redirect("/spaces");
  return space;
}
