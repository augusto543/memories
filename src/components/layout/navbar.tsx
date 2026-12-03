import Link from "next/link";
import { Heart, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { SpaceSwitcher, type SwitcherSpace } from "@/components/spaces/space-switcher";
import { NotificationsBell, type BellNotification } from "@/components/layout/notifications-bell";

export function Navbar({ canWrite, activeSpaceId, spaces, notifications }: {
  canWrite: boolean;
  activeSpaceId: string | null;
  spaces: SwitcherSpace[];
  notifications: BellNotification[];
}) {
  return (
    <header className="sticky top-0 z-30 glass-strong border-b border-border/40 pt-safe-0">
      <div className="container flex h-14 max-w-5xl items-center justify-between gap-2 px-safe sm:gap-3">
        <Link href="/home" aria-label="Memories — início" className="flex shrink-0 items-center gap-2 group">
          <span className="relative inline-flex size-7 items-center justify-center rounded-lg bg-primary/10 ring-1 ring-primary/20 transition-all duration-500 group-hover:bg-primary/20 group-hover:shadow-glow">
            <Heart className="size-3.5 text-primary" fill="currentColor" />
          </span>
          <span className="hidden font-display italic text-xl tracking-tight sm:inline">
            Memories
          </span>
        </Link>
        <div className="mr-auto min-w-0 flex-1 sm:flex-none">
          <SpaceSwitcher activeId={activeSpaceId} spaces={spaces} />
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {canWrite && <>
          <Button asChild size="sm" className="hidden sm:inline-flex shadow-soft hover:shadow-glow transition-shadow">
            <Link href="/dates/new">
              <Plus className="size-4" />
              <span>Novo encontro</span>
            </Link>
          </Button>
          </>}
          <NotificationsBell items={notifications} />
          <span className="hidden sm:inline-flex"><ThemeToggle /></span>
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
