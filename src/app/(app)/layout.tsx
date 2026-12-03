import { requireUser } from "@/lib/auth/require-user";
import { Navbar } from "@/components/layout/navbar";
import { BottomNav } from "@/components/layout/bottom-nav";
import { InstallHint } from "@/components/layout/install-hint";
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
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-background focus:px-3 focus:py-2">
        Pular para o conteúdo
      </a>
      <Navbar
        canWrite={canWrite}
        activeSpaceId={active?.id ?? null}
        notifications={notifications}
        spaces={spaces.map((s) => ({
          id: s.id, name: s.name, archived: !!s.archivedAt, memberCount: s.memberCount,
        }))}
      />
      <main id="conteudo" className="container max-w-5xl px-safe pt-4 pb-nav md:pt-10 md:pb-32">
        {active && !active.canWrite && <ReadOnlyBanner name={active.name} />}
        {children}
      </main>
      <BottomNav canWrite={canWrite} />
      <InstallHint />
    </div>
  );
}
