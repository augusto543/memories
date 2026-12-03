import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { FeatureMigrationPendingError, isMissingFeatureTable } from "@/lib/queries/migration-status";
import { todayInAppTimeZone } from "@/lib/calendar";
import type { SpecialEventRow } from "@/types/database";

export interface EncounterCalendarItem {
  id: string;
  title: string;
  happened_at: string;
}

export async function getCalendarData(): Promise<{
  today: string;
  viewerId: string;
  canWrite: boolean;
  events: SpecialEventRow[];
  encounters: EncounterCalendarItem[];
}> {
  const user = await requireUser();
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const [eventsRes, encountersRes] = await Promise.all([
    supabase.from("special_events")
      .select("*")
      .eq("space_id", space.id)
      .eq("is_deleted", false)
      .order("event_date", { ascending: true })
      .limit(500),
    supabase.from("dates")
      .select("id,title,happened_at")
      .eq("space_id", space.id)
      .eq("is_deleted", false)
      .order("happened_at", { ascending: false })
      .limit(1000),
  ]);
  if (isMissingFeatureTable(eventsRes.error)) throw new FeatureMigrationPendingError();
  if (eventsRes.error) {
    console.error("[queries/getCalendarData] events", eventsRes.error);
    throw new Error("Não foi possível carregar as datas especiais.");
  }
  if (encountersRes.error) {
    console.error("[queries/getCalendarData] encounters", encountersRes.error);
  }
  return {
    today: todayInAppTimeZone(),
    viewerId: user.id,
    canWrite: space.canWrite,
    events: eventsRes.data ?? [],
    encounters: encountersRes.data ?? [],
  };
}
