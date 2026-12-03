import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { getSpaceMembers } from "@/lib/queries/spaces";
import { todayInAppTimeZone } from "@/lib/calendar";
import { nextAnniversary } from "@/lib/home/time-together";
import { CapsuleForm } from "@/components/capsules/capsule-form";

export const metadata: Metadata = { title: "Nova cápsula do tempo" };

export default async function NewCapsulePage() {
  const space = await requireActiveSpace();
  if (!space.canWrite) redirect("/capsules");
  const members = await getSpaceMembers(space.id);
  const today = todayInAppTimeZone();
  const anniv = space.startedOn ? nextAnniversary(space.startedOn, today) : null;
  const partners = members
    .filter((m) => !m.leftAt && m.userId !== space.viewerId)
    .map((m) => ({ userId: m.userId, name: m.name }));

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header className="space-y-2">
        <Link href="/capsules" className="text-xs text-muted-foreground underline">Cápsulas do tempo</Link>
        <h1 className="font-display text-4xl md:text-5xl">Nova cápsula</h1>
        <p className="text-sm text-muted-foreground">
          Primeiro, o envelope: para quem é e quando abre. Depois você adiciona cartas, fotos, vídeos e áudios, e sela quando estiver pronta.
        </p>
      </header>
      <CapsuleForm today={today} nextAnniversary={anniv && anniv.years > 0 ? anniv.date : null} partners={partners} />
    </div>
  );
}
