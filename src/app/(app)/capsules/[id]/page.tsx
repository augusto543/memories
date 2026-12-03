import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCapsuleDetail } from "@/lib/queries/capsules";
import { todayInAppTimeZone } from "@/lib/calendar";
import { nextAnniversary } from "@/lib/home/time-together";
import { CapsuleDetailView } from "@/components/capsules/capsule-detail";

export const metadata: Metadata = { title: "Cápsula do tempo" };
// Conteúdo e URLs dependem do horário do servidor: nunca servir do cache.
export const dynamic = "force-dynamic";

export default async function CapsulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await getCapsuleDetail(id);
  const today = todayInAppTimeZone();
  const anniv = data.space.startedOn ? nextAnniversary(data.space.startedOn, today) : null;
  return (
    <CapsuleDetailView data={data} today={today} nextAnniversary={anniv && anniv.years > 0 ? anniv.date : null} />
  );
}
