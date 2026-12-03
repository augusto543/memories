import "server-only";
import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { getSignedUrls } from "@/lib/supabase/storage";
import { getMySpaces, type SpaceSummary } from "@/lib/spaces/active-space";

export interface SpaceMember {
  userId: string;
  name: string;
  avatarUrl: string | null;
  role: "owner" | "member";
  joinedAt: string;
  leftAt: string | null;
  /** Aniversário (YYYY-MM-DD), só para participantes ativos. */
  birthday: string | null;
}

export interface SpaceInvite {
  id: string;
  createdAt: string;
  expiresAt: string;
  status: "pending" | "accepted" | "revoked" | "expired";
}

export interface LegacyItems {
  dates: { id: string; title: string; happened_at: string }[];
  notes: { id: string; content: string; created_at: string }[];
  events: { id: string; title: string; event_date: string }[];
}

export interface SpaceDetail {
  space: SpaceSummary;
  coverUrl: string | null;
  viewerId: string;
  members: SpaceMember[];
  invites: SpaceInvite[];
  legacy: LegacyItems | null;
  /** Espaços para onde registros antigos podem ser movidos. */
  moveTargets: { id: string; name: string }[];
}

/** Nome e foto de quem participa ou participou de um espaço. */
export async function getSpaceMembers(spaceId: string): Promise<SpaceMember[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_space_members", { p_space_id: spaceId });
  if (error) {
    console.error("[queries/getSpaceMembers]", error);
    return [];
  }
  return (data ?? []).map((m) => ({
    userId: m.user_id,
    name: m.full_name || "Sem nome",
    avatarUrl: m.avatar_url,
    role: m.role,
    joinedAt: m.joined_at,
    leftAt: m.left_at,
    birthday: m.birthday ?? null,
  }));
}

export async function getSpaceCoverUrls(spaces: SpaceSummary[]): Promise<Map<string, string>> {
  const withCover = spaces.filter((s) => s.coverPath);
  const urls = await getSignedUrls(withCover.map((s) => s.coverPath!));
  return new Map(withCover.map((s, i) => [s.id, urls[i]]).filter(([, url]) => !!url) as [string, string][]);
}

export async function getSpaceDetail(spaceId: string): Promise<SpaceDetail> {
  const user = await requireUser();
  const spaces = await getMySpaces();
  const space = spaces.find((s) => s.id === spaceId);
  if (!space) notFound();

  const supabase = await createClient();
  const [members, coverUrls, invitesRes] = await Promise.all([
    getSpaceMembers(spaceId),
    getSpaceCoverUrls([space]),
    space.role === "owner"
      ? supabase.rpc("list_space_invites", { p_space_id: spaceId })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const now = Date.now();
  const invites: SpaceInvite[] = (invitesRes.data ?? []).map((i) => ({
    id: i.id,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
    status: i.accepted_at ? "accepted"
      : i.revoked_at ? "revoked"
      : new Date(i.expires_at).getTime() < now ? "expired"
      : "pending",
  }));

  let legacy: LegacyItems | null = null;
  if (space.isLegacy) {
    const [dates, notes, events] = await Promise.all([
      supabase.from("dates").select("id, title, happened_at")
        .eq("space_id", spaceId).eq("user_id", user.id).eq("is_deleted", false)
        .order("happened_at", { ascending: false }).limit(1000),
      supabase.from("notes").select("id, content, created_at")
        .eq("space_id", spaceId).eq("user_id", user.id).eq("is_deleted", false)
        .order("created_at", { ascending: false }).limit(1000),
      supabase.from("special_events").select("id, title, event_date")
        .eq("space_id", spaceId).eq("user_id", user.id).eq("is_deleted", false)
        .order("event_date", { ascending: true }).limit(1000),
    ]);
    legacy = {
      dates: dates.data ?? [],
      notes: notes.data ?? [],
      events: events.data ?? [],
    };
  }

  return {
    space,
    coverUrl: coverUrls.get(spaceId) ?? null,
    viewerId: user.id,
    members,
    invites,
    legacy,
    moveTargets: spaces
      .filter((s) => s.id !== spaceId && !s.isLegacy && !s.archivedAt)
      .map((s) => ({ id: s.id, name: s.name })),
  };
}

export interface InvitePreview {
  spaceName: string;
  inviterName: string;
  isValid: boolean;
  alreadyMember: boolean;
}

export async function getInvitePreview(token: string): Promise<InvitePreview | null> {
  await requireUser();
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_space_invite_preview", {
    p_token_hash: createHash("sha256").update(token).digest("hex"),
  });
  if (error) {
    console.error("[queries/getInvitePreview]", error);
    return null;
  }
  const row = data?.[0];
  if (!row) return null;
  return {
    spaceName: row.space_name,
    inviterName: row.inviter_name,
    isValid: row.is_valid,
    alreadyMember: row.already_member,
  };
}
