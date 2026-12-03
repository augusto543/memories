import { requireUser } from "@/lib/auth/require-user";
import { Navbar } from "@/components/layout/navbar";
import { BottomNav } from "@/components/layout/bottom-nav";
import { getActiveSpace, getMySpaces } from "@/lib/spaces/active-space";
import { ReadOnlyBanner } from "@/components/spaces/read-only-banner";
import { getNotifications } from "@/lib/queries/notifications";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Guard: middleware já protege, mas defesa em profundidade.
  await requireUser();
  const [spaces, active, notifications] = await Promise.all([getMySpaces(), getActiveSpace(), getNotifications()]);
  const canWrite = !!active?.canWrite;

  return (
    <div className="min-h-dvh relative">
      <Navbar
        canWrite={canWrite}
        activeSpaceId={active?.id ?? null}
        notifications={notifications}
        spaces={spaces.map((s) => ({
          id: s.id, name: s.name, archived: !!s.archivedAt, memberCount: s.memberCount,
        }))}
      />
      <main className="container pb-28 pt-6 md:pb-32 md:pt-10 max-w-5xl">
        {active && !active.canWrite && <ReadOnlyBanner name={active.name} />}
        {children}
      </main>
      <BottomNav canWrite={canWrite} />
    </div>
  );
}
