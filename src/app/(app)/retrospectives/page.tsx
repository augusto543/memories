import type { Metadata } from "next";
import { todayInAppTimeZone } from "@/lib/calendar";
import { parseRecapRequest } from "@/lib/recap/periods";
import { getMemoryOptions, getMilestones, getPlaces, getRecap } from "@/lib/queries/recap";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { RecapScreen } from "@/components/retrospectives/recap-screen";

export const metadata: Metadata = { title: "Retrospectivas" };
export const dynamic = "force-dynamic";

type Query = Record<string, string | string[] | undefined>;

export default async function RetrospectivesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams;
  const today = todayInAppTimeZone();
  const request = parseRecapRequest(q, today);
  const space = await requireActiveSpace();
  const [data, milestones, places, memories] = await Promise.all([
    getRecap(request), getMilestones(), getPlaces(), getMemoryOptions(),
  ]);
  return (
    <RecapScreen
      data={data}
      milestones={milestones.milestones}
      places={places}
      memoryOptions={memories}
      today={today}
      startedOn={space.startedOn}
    />
  );
}
