import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { getSpaceMembers } from "@/lib/queries/spaces";
import { encounterLocalDay, nextOccurrence, todayInAppTimeZone } from "@/lib/calendar";
import { durationBetween, formatDuration } from "@/lib/home/time-together";
import { computeMilestones } from "@/lib/recap/milestones";
import { recapRange } from "@/lib/recap/periods";
import type {
  Milestone, RecapData, RecapMemory, RecapPhoto, RecapQuote, RecapRequest,
} from "@/lib/recap/types";

type DateRow = { id: string; title: string; happened_at: string; location: string | null; rating: number | null };

const norm = (s: string) => s.trim().toLocaleLowerCase("pt-BR");

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const loadDates = cache(async (spaceId: string): Promise<DateRow[]> => {
  const supabase = await createClient();
  const out: DateRow[] = [];
  for (let offset = 0; offset < 20_000; offset += 1000) {
    const { data, error } = await supabase.from("dates")
      .select("id, title, happened_at, location, rating")
      .eq("space_id", spaceId).eq("is_deleted", false)
      .order("happened_at", { ascending: true }).order("id", { ascending: true })
      .range(offset, offset + 999);
    if (error) throw new Error("Não foi possível carregar as memórias.");
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
});

/** Tags por encontro (para marcos como "primeira viagem"). */
const loadTags = cache(async (spaceId: string): Promise<Map<string, string[]>> => {
  const supabase = await createClient();
  const { data } = await supabase.from("date_tags")
    .select("date_id, tag:tags(name), dates!inner(space_id)")
    .eq("dates.space_id", spaceId).eq("is_deleted", false).limit(5000);
  const out = new Map<string, string[]>();
  for (const r of (data ?? []) as unknown as { date_id: string; tag: { name: string } | null }[]) {
    if (!r.tag) continue;
    out.set(r.date_id, [...(out.get(r.date_id) ?? []), r.tag.name]);
  }
  return out;
});

export interface MilestoneList {
  milestones: Milestone[];
  shared: boolean;
}

export async function getMilestones(): Promise<MilestoneList> {
  const space = await requireActiveSpace();
  const [dates, tags, members] = await Promise.all([loadDates(space.id), loadTags(space.id), getSpaceMembers(space.id)]);
  const today = todayInAppTimeZone();
  const now = Date.now();
  const shared = members.filter((m) => !m.leftAt).length > 1;
  const past = dates.filter((d) => new Date(d.happened_at).getTime() <= now)
    .map((d) => ({ day: encounterLocalDay(d.happened_at), title: d.title, tags: tags.get(d.id) ?? [] }));
  return { milestones: computeMilestones({ today, startedOn: space.startedOn, dates: past, shared }), shared };
}

/**
 * Monta a retrospectiva com dados reais do espaço selecionado. Privacidade:
 * relatos de outras pessoas só entram com allow_external_share; fotos de
 * outras pessoas só se quem enviou não restringiu o uso externo; notinhas,
 * só as do próprio usuário.
 */
export async function getRecap(request: RecapRequest): Promise<RecapData> {
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const today = todayInAppTimeZone();
  const now = Date.now();
  const viewer = space.viewerId;

  const [allDates, tags, members] = await Promise.all([
    loadDates(space.id), loadTags(space.id), getSpaceMembers(space.id),
  ]);
  const active = members.filter((m) => !m.leftAt);
  const shared = active.length > 1;
  const firstNames = new Map(members.map((m) => [m.userId, m.name.split(" ")[0] || "Alguém"]));
  const withDay = allDates.map((d) => ({ ...d, day: encounterLocalDay(d.happened_at) }));
  const past = withDay.filter((d) => new Date(d.happened_at).getTime() <= now);

  const { range, label: baseLabel, kindLabel } = recapRange(request, { today, startedOn: space.startedOn });
  let label = baseLabel;
  let milestone: Milestone | null = null;

  // --- Quais encontros entram ---------------------------------------------
  let selected = past;
  if (range) selected = past.filter((d) => d.day >= range.from && d.day <= range.to);
  if (request.kind === "trip" && request.place) {
    selected = past.filter((d) => d.location && norm(d.location) === norm(request.place!));
    label = request.place;
  }
  if (request.kind === "memory") {
    selected = withDay.filter((d) => d.id === request.id);
    if (selected[0]) label = selected[0].title;
  }
  if (request.kind === "dreams") selected = [];
  if (request.kind === "milestone") {
    const all = computeMilestones({
      today, startedOn: space.startedOn, shared,
      dates: past.map((d) => ({ day: d.day, title: d.title, tags: tags.get(d.id) ?? [] })),
    });
    milestone = all.find((m) => m.id === request.id) ?? null;
    if (milestone) {
      label = milestone.title;
      const near = past.filter((d) => Math.abs(new Date(d.day).getTime() - new Date(milestone!.day).getTime()) <= 7 * 86_400_000);
      selected = near.length ? near : past;
    } else {
      selected = [];
    }
  }
  const ids = selected.map((d) => d.id);

  // --- Fotos, relatos e notas ----------------------------------------------
  type PhotoRow = { id: string; date_id: string; is_cover: boolean; position: number; uploaded_by: string; share_externally: boolean };
  type PerspRow = { id: string; date_id: string; user_id: string; content: string; allow_external_share: boolean };
  const photoRows: PhotoRow[] = [];
  const perspRows: PerspRow[] = [];
  for (const part of chunk(ids, 150)) {
    const [p, q] = await Promise.all([
      supabase.from("photos").select("id, date_id, is_cover, position, uploaded_by, share_externally")
        .in("date_id", part).eq("is_deleted", false),
      supabase.from("memory_perspectives").select("id, date_id, user_id, content, allow_external_share")
        .in("date_id", part).eq("is_deleted", false),
    ]);
    photoRows.push(...((p.data ?? []) as PhotoRow[]));
    perspRows.push(...((q.data ?? []) as PerspRow[]));
  }
  const byId = new Map(selected.map((d) => [d.id, d]));
  const photoCount = new Map<string, number>();
  for (const p of photoRows) photoCount.set(p.date_id, (photoCount.get(p.date_id) ?? 0) + 1);

  const shareable = photoRows.filter((p) => p.share_externally || p.uploaded_by === viewer);
  const photos: RecapPhoto[] = shareable
    .map((p) => {
      const d = byId.get(p.date_id)!;
      return {
        id: p.id, src: `/api/media/photo/${p.id}`, dateId: p.date_id, dateTitle: d.title, day: d.day,
        isCover: p.is_cover, rating: d.rating, position: p.position,
      };
    })
    .sort((a, b) => Number(b.isCover) - Number(a.isCover) || (b.rating ?? 0) - (a.rating ?? 0)
      || a.position - b.position || b.day.localeCompare(a.day))
    .slice(0, 40)
    .map((p): RecapPhoto => ({ id: p.id, src: p.src, dateId: p.dateId, dateTitle: p.dateTitle, day: p.day, isCover: p.isCover, rating: p.rating }));

  const coverByDate = new Map<string, string>();
  for (const p of shareable.sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.position - b.position)) {
    if (!coverByDate.has(p.date_id)) coverByDate.set(p.date_id, p.id);
  }
  const memories: RecapMemory[] = [...selected]
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (photoCount.get(b.id) ?? 0) - (photoCount.get(a.id) ?? 0) || b.day.localeCompare(a.day))
    .slice(0, 12)
    .map((d) => ({
      id: d.id, title: d.title, day: d.day, location: d.location, rating: d.rating,
      photoCount: photoCount.get(d.id) ?? 0, coverPhotoId: coverByDate.get(d.id) ?? null,
    }));

  const quotes: RecapQuote[] = perspRows
    .filter((q) => q.user_id === viewer || q.allow_external_share)
    .filter((q) => q.content.trim().length >= 8)
    .map((q) => ({
      id: q.id, text: q.content.trim().slice(0, 280), authorName: firstNames.get(q.user_id) ?? "Alguém",
      source: "perspective" as const, mine: q.user_id === viewer,
    }));

  let notesCount = 0;
  {
    let nq = supabase.from("notes").select("id, content, user_id, created_at")
      .eq("space_id", space.id).eq("is_deleted", false).order("created_at", { ascending: false }).limit(500);
    if (range) nq = nq.gte("created_at", `${range.from}T00:00:00-03:00`).lte("created_at", `${range.to}T23:59:59-03:00`);
    const { data: notes } = request.kind === "memory" || request.kind === "trip" || request.kind === "milestone"
      || request.kind === "dreams" || request.kind === "places"
      ? { data: [] as { id: string; content: string; user_id: string; created_at: string }[] }
      : await nq;
    notesCount = notes?.length ?? 0;
    for (const n of notes ?? []) {
      if (n.user_id !== viewer || n.content.trim().length < 8 || n.content.length > 240) continue;
      quotes.push({ id: n.id, text: n.content.trim(), authorName: firstNames.get(viewer) ?? "Você", source: "note", mine: true });
      if (quotes.length >= 30) break;
    }
  }

  // --- Sonhos, lugares e datas especiais -----------------------------------
  const { data: dreamRows } = await supabase.from("couple_dreams")
    .select("id, title, completed_at, status")
    .eq("space_id", space.id).eq("is_deleted", false).eq("status", "realizado").limit(500);
  let dreams = (dreamRows ?? []).map((d) => ({
    id: d.id, title: d.title, day: d.completed_at ? encounterLocalDay(d.completed_at) : null,
  }));
  if (range) dreams = dreams.filter((d) => d.day && d.day >= range.from && d.day <= range.to);

  const placeCounts = new Map<string, { name: string; count: number }>();
  for (const d of request.kind === "places" ? past : selected) {
    if (!d.location?.trim()) continue;
    const key = norm(d.location);
    const cur = placeCounts.get(key);
    placeCounts.set(key, { name: cur?.name ?? d.location.trim(), count: (cur?.count ?? 0) + 1 });
  }
  const places = [...placeCounts.values()].sort((a, b) => b.count - a.count).slice(0, 20);

  let specialDates: { title: string; day: string }[] = [];
  if (range) {
    const { data: events } = await supabase.from("special_events")
      .select("title, event_date, repeats_annually").eq("space_id", space.id).eq("is_deleted", false).limit(500);
    specialDates = (events ?? []).flatMap((e) => {
      const day = nextOccurrence(e.event_date, e.repeats_annually, range.from);
      return day && day <= range.to ? [{ title: e.title, day }] : [];
    });
  }

  // --- Tempo juntos ------------------------------------------------------------
  const anchor = space.startedOn ?? past[0]?.day ?? null;
  const end = range && range.to < today ? range.to : today;
  const together = anchor && anchor <= end
    ? (() => { const d = durationBetween(anchor, end); return { since: anchor, days: d.totalDays, text: formatDuration(d) }; })()
    : null;

  const statsSource = request.kind === "places" ? past : selected;
  return {
    request,
    kindLabel,
    label,
    range,
    shared,
    names: active.map((m) => m.name.split(" ")[0]).filter(Boolean),
    together,
    stats: {
      memories: statsSource.length + notesCount,
      encounters: statsSource.length,
      photos: request.kind === "places" ? 0 : photoRows.length,
      places: places.length,
      dreamsDone: dreams.length,
      notes: notesCount,
    },
    photos,
    memories,
    places,
    dreams,
    quotes: quotes.slice(0, 30),
    specialDates,
    milestone,
    empty: request.kind === "dreams" ? dreams.length === 0
      : request.kind === "milestone" ? !milestone
      : request.kind === "places" ? places.length === 0
      : selected.length === 0,
  };
}

/** Lugares distintos já registrados (para o filtro "Viagem ou lugar"). */
export async function getPlaces(): Promise<string[]> {
  const space = await requireActiveSpace();
  const dates = await loadDates(space.id);
  const map = new Map<string, string>();
  for (const d of dates) if (d.location?.trim()) map.set(norm(d.location), d.location.trim());
  return [...map.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/** Encontros para escolher uma "memória especial". */
export async function getMemoryOptions(): Promise<{ id: string; title: string; day: string }[]> {
  const space = await requireActiveSpace();
  const dates = await loadDates(space.id);
  return [...dates].reverse().slice(0, 300).map((d) => ({ id: d.id, title: d.title, day: encounterLocalDay(d.happened_at) }));
}
