import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireActiveSpace, type ActiveSpace } from "@/lib/spaces/active-space";
import { getSpaceCoverUrls, getSpaceMembers } from "@/lib/queries/spaces";
import { getSignedUrls } from "@/lib/supabase/storage";
import { getCapsules, type CapsuleCard } from "@/lib/queries/capsules";
import {
  APP_TIME_ZONE,
  dayDifference,
  encounterLocalDay,
  nextOccurrence,
  todayInAppTimeZone,
} from "@/lib/calendar";
import {
  monthsBefore,
  nextAnniversary,
  nextMonthiversary,
  withinDays,
} from "@/lib/home/time-together";
import { contextualPhrase, greeting } from "@/lib/home/phrases";

export interface HomeMember {
  userId: string;
  name: string;
  firstName: string;
  avatarUrl: string | null;
  birthday: string | null;
  isViewer: boolean;
}

export interface ReliveItem {
  id: string;
  title: string;
  day: string;
  location: string | null;
  coverUrl: string | null;
  perspectives: number;
  label: string;
}

export type UpcomingKind = "anniversary" | "monthiversary" | "birthday" | "trip" | "plan" | "encounter" | "event" | "capsule";

export interface UpcomingItem {
  id: string;
  kind: UpcomingKind;
  title: string;
  subtitle: string | null;
  /** YYYY-MM-DD no fuso do app. */
  day: string;
  /** Instante exato, quando existe (encontro futuro, abertura de cápsula). */
  at: string | null;
  daysUntil: number;
  href: string | null;
}

export interface HomeOverview {
  space: ActiveSpace;
  coverUrl: string | null;
  members: HomeMember[];
  shared: boolean;
  today: string;
  serverNow: string;
  greeting: string;
  phrase: string;
  /** Data que ancora o "tempo juntos". */
  together: { since: string; source: "started_on" | "first_memory" } | null;
  stats: {
    memories: number;
    encounters: number;
    places: number;
    dreamsDone: number;
    upcoming: number;
  };
  relive: ReliveItem[];
  upcoming: UpcomingItem[];
  capsules: {
    ready: CapsuleCard[];
    soon: CapsuleCard[];
    preparing: CapsuleCard[];
    total: number;
  };
  hasMemories: boolean;
}

type DateLite = {
  id: string;
  title: string;
  happened_at: string;
  location: string | null;
  rating: number | null;
};

function hourInAppTimeZone(now = new Date()): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: APP_TIME_ZONE, hour: "numeric", hourCycle: "h23" }).format(now);
  return Number(h) % 24;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

async function allDates(spaceId: string): Promise<DateLite[]> {
  const supabase = await createClient();
  const out: DateLite[] = [];
  const batch = 1000;
  for (let offset = 0; offset < 10_000; offset += batch) {
    const { data, error } = await supabase.from("dates")
      .select("id, title, happened_at, location, rating")
      .eq("space_id", spaceId)
      .eq("is_deleted", false)
      .order("happened_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + batch - 1);
    if (error) {
      console.error("[queries/home] dates", error);
      break;
    }
    out.push(...(data ?? []));
    if (!data || data.length < batch) break;
  }
  return out;
}

/** Escolhe memórias reais para "Reviva nossa história", sem inventar nada. */
function pickRelive(past: (DateLite & { day: string })[], today: string, shared: boolean): { id: string; label: string }[] {
  const picked: { id: string; label: string }[] = [];
  const used = new Set<string>();
  const add = (d: { id: string } | undefined, label: string) => {
    if (!d || used.has(d.id) || picked.length >= 4) return;
    used.add(d.id);
    picked.push({ id: d.id, label });
  };
  const md = today.slice(5);
  const year = Number(today.slice(0, 4));

  // Mesmo dia em anos anteriores (mais recente primeiro).
  const sameDay = past.filter((d) => d.day.slice(5) === md && d.day < today)
    .sort((a, b) => b.day.localeCompare(a.day));
  for (const d of sameDay) {
    const years = year - Number(d.day.slice(0, 4));
    add(d, years === 1 ? "Há um ano, neste dia" : `Há ${years} anos, neste dia`);
  }
  // Há seis meses e há um mês (com alguns dias de tolerância).
  const sixMonths = monthsBefore(today, 6);
  add(past.find((d) => withinDays(d.day, sixMonths, 3)),
    shared ? "Há seis meses, vocês viveram este momento" : "Há seis meses");
  const oneMonth = monthsBefore(today, 1);
  add(past.find((d) => withinDays(d.day, oneMonth, 2)), "Há um mês");
  // Mesmo período (mesmo mês) de anos anteriores.
  const sameMonth = past.filter((d) => d.day.slice(5, 7) === today.slice(5, 7) && d.day.slice(0, 4) !== today.slice(0, 4))
    .sort((a, b) => b.day.localeCompare(a.day));
  add(sameMonth[0], "Nesta época, em outro ano");
  // O primeiro encontro.
  if (past.length >= 3) add(past[0], shared ? "Relembre o primeiro encontro de vocês" : "Sua primeira memória registrada");
  // Uma memória especial (melhor avaliada), depois uma escolha do dia.
  const best = [...past].filter((d) => d.rating !== null).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0];
  add(best, shared ? "Uma memória especial da nossa história" : "Uma memória especial");
  if (picked.length < 2 && past.length) {
    let h = 0;
    for (const ch of today) h = (h * 31 + ch.charCodeAt(0)) | 0;
    add(past[Math.abs(h) % past.length], "Uma lembrança para hoje");
  }
  return picked;
}

export async function getHomeOverview(): Promise<HomeOverview> {
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const now = new Date();
  const today = todayInAppTimeZone(now);

  const [dates, notesRes, dreamsRes, eventsRes, membersRaw, coverUrls, capsuleData] = await Promise.all([
    allDates(space.id),
    supabase.from("notes").select("id", { count: "exact", head: true })
      .eq("space_id", space.id).eq("is_deleted", false),
    supabase.from("couple_dreams").select("id, title, status, category, target_date")
      .eq("space_id", space.id).eq("is_deleted", false).limit(500),
    supabase.from("special_events").select("id, title, event_date, repeats_annually")
      .eq("space_id", space.id).eq("is_deleted", false).limit(500),
    getSpaceMembers(space.id),
    getSpaceCoverUrls([space]),
    getCapsules({ withSummary: false }).catch((e) => {
      console.error("[queries/home] capsules", e);
      return null;
    }),
  ]);

  const members: HomeMember[] = membersRaw.filter((m) => !m.leftAt).map((m) => ({
    userId: m.userId,
    name: m.name,
    firstName: firstName(m.name),
    avatarUrl: m.avatarUrl,
    birthday: m.birthday,
    isViewer: m.userId === space.viewerId,
  }));
  const shared = members.length > 1;

  const withDay = dates.map((d) => ({ ...d, day: encounterLocalDay(d.happened_at) }));
  const past = withDay.filter((d) => new Date(d.happened_at).getTime() <= now.getTime());
  const future = withDay.filter((d) => new Date(d.happened_at).getTime() > now.getTime());

  // --- Indicadores -----------------------------------------------------------
  const places = new Set(dates.map((d) => d.location?.trim().toLocaleLowerCase("pt-BR")).filter(Boolean));
  const dreams = dreamsRes.data ?? [];

  // --- Próximas datas --------------------------------------------------------
  const upcoming: UpcomingItem[] = [];
  const push = (item: Omit<UpcomingItem, "daysUntil">) => {
    const daysUntil = dayDifference(today, item.day);
    if (daysUntil < 0 || daysUntil > 400) return;
    upcoming.push({ ...item, daysUntil });
  };

  if (space.startedOn) {
    const anniv = nextAnniversary(space.startedOn, today);
    if (anniv.years > 0) {
      push({
        id: "anniversary", kind: "anniversary",
        title: anniv.years === 1 ? "Primeiro aniversário de namoro" : `${anniv.years} anos juntos`,
        subtitle: "Aniversário de relacionamento", day: anniv.date, at: null, href: null,
      });
    }
    const mv = nextMonthiversary(space.startedOn, today);
    if (mv && mv.months % 12 !== 0 && mv.months < 12) {
      push({
        id: "monthiversary", kind: "monthiversary",
        title: mv.months === 1 ? "Primeiro mês juntos" : `${mv.months} meses juntos`,
        subtitle: "Mêsversário", day: mv.date, at: null, href: null,
      });
    }
  }
  for (const m of members) {
    if (!m.birthday) continue;
    const day = nextOccurrence(m.birthday, true, today);
    if (!day) continue;
    push({
      id: `birthday-${m.userId}`, kind: "birthday",
      title: m.isViewer ? "Seu aniversário" : `Aniversário de ${m.firstName}`,
      subtitle: null, day, at: null, href: null,
    });
  }
  for (const d of dreams) {
    if (d.status !== "planejado" || !d.target_date || d.target_date < today) continue;
    push({
      id: `dream-${d.id}`, kind: d.category === "viagem" ? "trip" : "plan",
      title: d.title, subtitle: d.category === "viagem" ? "Viagem planejada" : "Plano",
      day: d.target_date, at: null, href: "/dreams",
    });
  }
  for (const d of future) {
    push({
      id: `date-${d.id}`, kind: "encounter", title: d.title,
      subtitle: d.location ?? "Encontro marcado", day: d.day, at: d.happened_at, href: `/dates/${d.id}`,
    });
  }
  for (const e of eventsRes.data ?? []) {
    const day = nextOccurrence(e.event_date, e.repeats_annually, today);
    if (!day) continue;
    push({
      id: `event-${e.id}`, kind: "event", title: e.title,
      subtitle: "Calendário", day, at: null, href: "/calendar",
    });
  }
  const capsules = capsuleData?.capsules ?? [];
  for (const c of capsules) {
    if (c.status !== "sealed" || new Date(c.opensAt).getTime() <= now.getTime()) continue;
    push({
      id: `capsule-${c.id}`, kind: "capsule",
      title: c.isRecipient ? "Uma surpresa para você" : c.title,
      subtitle: "Abertura de cápsula do tempo",
      day: encounterLocalDay(c.opensAt), at: c.opensAt, href: `/capsules/${c.id}`,
    });
  }
  upcoming.sort((a, b) => a.day.localeCompare(b.day) || (a.at ?? "").localeCompare(b.at ?? ""));

  // --- Reviva ----------------------------------------------------------------
  const picks = pickRelive(past, today, shared);
  const pickIds = picks.map((p) => p.id);
  let relive: ReliveItem[] = [];
  if (pickIds.length) {
    const [photosRes, perspRes] = await Promise.all([
      supabase.from("photos").select("date_id, storage_path, thumb_path, is_cover, position")
        .in("date_id", pickIds).eq("is_deleted", false)
        .order("position", { ascending: true }),
      supabase.from("memory_perspectives").select("date_id")
        .in("date_id", pickIds).eq("is_deleted", false),
    ]);
    const coverPath = new Map<string, { main: string; thumb: string | null }>();
    for (const p of photosRes.data ?? []) {
      if (!coverPath.has(p.date_id) || p.is_cover) {
        coverPath.set(p.date_id, { main: p.storage_path, thumb: p.thumb_path });
      }
    }
    const ids = [...coverPath.keys()];
    // O primeiro escolhido aparece grande; os demais em cartões de ~7 rem.
    const urls = await getSignedUrls(ids.map((id) => {
      const c = coverPath.get(id)!;
      return id === pickIds[0] ? c.main : c.thumb ?? c.main;
    }));
    const urlById = new Map(ids.map((id, i) => [id, urls[i] || null]));
    const perspCount = new Map<string, number>();
    for (const p of perspRes.data ?? []) perspCount.set(p.date_id, (perspCount.get(p.date_id) ?? 0) + 1);
    const byId = new Map(past.map((d) => [d.id, d]));
    relive = picks.map((p) => {
      const d = byId.get(p.id)!;
      return {
        id: d.id, title: d.title, day: d.day, location: d.location,
        coverUrl: urlById.get(d.id) ?? null, perspectives: perspCount.get(d.id) ?? 0, label: p.label,
      };
    });
  }

  // --- Cápsulas --------------------------------------------------------------
  const ready = capsules.filter((c) => c.stage === "ready");
  const soon = capsules.filter((c) => c.stage === "soon");
  const preparing = capsules.filter((c) => c.stage === "draft" || c.stage === "collecting");

  // --- Frase do dia ----------------------------------------------------------
  const anniversaryToday = !!space.startedOn && space.startedOn < today && space.startedOn.slice(5) === today.slice(5);
  const monthiversaryToday = !!space.startedOn && space.startedOn < today && space.startedOn.slice(8) === today.slice(8);
  const lastPast = past[past.length - 1];
  const hour = hourInAppTimeZone(now);
  const phrase = contextualPhrase({
    today, hour, shared,
    anniversaryToday,
    anniversaryYears: space.startedOn ? Number(today.slice(0, 4)) - Number(space.startedOn.slice(0, 4)) : 0,
    monthiversaryToday,
    birthdayNames: members.filter((m) => m.birthday && m.birthday.slice(5) === today.slice(5)).map((m) => m.firstName),
    capsulesReady: ready.length,
    memoriesCount: dates.length + (notesRes.count ?? 0),
    daysSinceLastMemory: lastPast ? dayDifference(lastPast.day, today) : null,
  });

  const together = space.startedOn
    ? { since: space.startedOn, source: "started_on" as const }
    : past[0] ? { since: past[0].day, source: "first_memory" as const } : null;

  return {
    space,
    coverUrl: coverUrls.get(space.id) ?? null,
    members,
    shared,
    today,
    serverNow: now.toISOString(),
    greeting: greeting(hour),
    phrase,
    together,
    stats: {
      memories: dates.length + (notesRes.count ?? 0),
      encounters: past.length,
      places: places.size,
      dreamsDone: dreams.filter((d) => d.status === "realizado").length,
      upcoming: upcoming.filter((u) => u.daysUntil <= 60).length,
    },
    relive,
    upcoming: upcoming.slice(0, 10),
    capsules: { ready, soon, preparing, total: capsules.length },
    hasMemories: dates.length > 0,
  };
}
