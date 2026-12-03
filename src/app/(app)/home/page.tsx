import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { getHomeOverview } from "@/lib/queries/home";
import { getMilestones } from "@/lib/queries/recap";
import { dayDifference } from "@/lib/calendar";
import { HomeMilestone } from "@/components/home/home-milestone";
import { getRecentNotes } from "@/lib/queries/notes";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { HomeBackground } from "@/components/home/home-background";
import { SpaceHero } from "@/components/home/space-hero";
import { QuickMemory } from "@/components/home/quick-memory";
import { StorySummary } from "@/components/home/story-summary";
import { ReliveSection } from "@/components/home/relive-section";
import { UpcomingStrip } from "@/components/home/upcoming-strip";
import { HomeCapsules } from "@/components/home/home-capsules";
import { HomeShortcuts } from "@/components/home/home-shortcuts";
import { HomeViewTracker } from "@/components/home/home-view-tracker";
import { NoteComposer } from "@/components/home/note-composer";
import { NotesList } from "@/components/home/notes-list";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Início" };

export default async function HomePage() {
  // Sem espaço ainda: leva para a criação antes de começar o streaming.
  const space = await requireActiveSpace();
  return (
    <>
      <HomeBackground />
      <HomeViewTracker />
      <div className="space-y-12 md:space-y-16 pt-0 md:pt-2">
        <Suspense fallback={<HomeSkeleton />}>
          <HomeContent />
        </Suspense>

        <section className="space-y-5" aria-labelledby="notes-title">
          <header>
            <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">No dia a dia</p>
            <h2 id="notes-title" className="font-display text-3xl md:text-4xl">Notinhas</h2>
          </header>
          {space.canWrite && <NoteComposer />}
          <Suspense fallback={<Skeleton className="h-32 rounded-2xl shimmer" />}>
            <NotesSection viewerId={space.viewerId} canWrite={space.canWrite} />
          </Suspense>
        </section>
      </div>
    </>
  );
}

async function HomeContent() {
  const [h, milestones] = await Promise.all([getHomeOverview(), getMilestones()]);
  // Só destaca marcos dos últimos 30 dias.
  const recentMilestone = milestones.milestones.find((m) => dayDifference(m.day, h.today) <= 30) ?? null;
  const viewer = h.members.find((m) => m.isViewer);
  return (
    <>
      <SpaceHero
        spaceId={h.space.id}
        name={h.space.name}
        coverUrl={h.coverUrl}
        members={h.members}
        shared={h.shared}
        canWrite={h.space.canWrite}
        today={h.today}
        greeting={h.greeting}
        phrase={h.phrase}
        together={h.together}
        startedOn={h.space.startedOn}
        viewerFirstName={viewer?.firstName ?? ""}
      />

      {h.space.canWrite && <QuickMemory spaceId={h.space.id} today={h.today} />}

      {h.hasMemories ? (
        <>
          <StorySummary stats={h.stats} shared={h.shared} />
          <HomeMilestone milestone={recentMilestone} />
          <ReliveSection items={h.relive} shared={h.shared} />
        </>
      ) : (
        <section className="rounded-3xl border border-dashed p-8 md:p-10 text-center space-y-3">
          <p className="font-display text-3xl">A primeira página ainda está em branco</p>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">
            {h.shared
              ? "Registrem um momento, mesmo que simples. Com o tempo, este espaço vai trazer de volta as lembranças de vocês nos dias certos."
              : "Registre um momento, mesmo que simples. Com o tempo, este espaço vai trazer suas lembranças de volta nos dias certos."}
          </p>
          {h.space.canWrite && (
            <Link href="/dates/new" className="inline-block text-sm text-primary underline">Prefere o cadastro completo?</Link>
          )}
        </section>
      )}

      <UpcomingStrip items={h.upcoming} serverNow={h.serverNow} />

      <HomeCapsules
        ready={h.capsules.ready}
        soon={h.capsules.soon}
        preparing={h.capsules.preparing}
        total={h.capsules.total}
        canWrite={h.space.canWrite}
        serverNow={h.serverNow}
        shared={h.shared}
      />

      {!viewer?.birthday && (
        <Link href="/profile" className="block rounded-2xl border border-dashed p-4 text-sm text-muted-foreground hover:border-primary/40">
          Adicione seu aniversário para ele aparecer nas próximas datas{h.shared ? " de vocês" : ""}.
        </Link>
      )}

      <HomeShortcuts hasMemories={h.hasMemories} canWrite={h.space.canWrite} shared={h.shared} />
    </>
  );
}

async function NotesSection({ viewerId, canWrite }: { viewerId: string; canWrite: boolean }) {
  const notes = await getRecentNotes(6);
  return <NotesList notes={notes} viewerId={viewerId} canWrite={canWrite} />;
}

function HomeSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="-mx-4 md:mx-0 h-[22rem] md:h-[26rem] md:rounded-[2rem] shimmer" />
      <Skeleton className="h-20 rounded-3xl shimmer" />
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl shimmer" />)}
      </div>
      <Skeleton className="h-72 rounded-3xl shimmer" />
    </div>
  );
}
