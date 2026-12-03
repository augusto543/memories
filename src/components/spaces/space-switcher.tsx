"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Archive, Check, ChevronsUpDown, Plus, Settings2, Users } from "lucide-react";
import { toast } from "sonner";
import { switchSpace } from "@/actions/spaces";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface SwitcherSpace {
  id: string;
  name: string;
  archived: boolean;
  memberCount: number;
}

export function SpaceSwitcher({ activeId, spaces }: { activeId: string | null; spaces: SwitcherSpace[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const active = spaces.find((s) => s.id === activeId);

  function choose(id: string) {
    if (id === activeId) return;
    start(async () => {
      const res = await switchSpace({ id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      router.push("/home");
      router.refresh();
    });
  }

  if (!active) {
    return (
      <Link href="/spaces" className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs text-primary">
        <Plus className="size-3.5" /> Criar espaço
      </Link>
    );
  }

  const activeList = spaces.filter((s) => !s.archived);
  const archivedList = spaces.filter((s) => s.archived);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-full border border-border/60 px-3 text-sm transition hover:border-primary/40 sm:max-w-[14rem] sm:text-xs",
          pending && "opacity-60",
        )}
        aria-label="Trocar de espaço"
      >
        {active.archived ? <Archive className="size-3.5 shrink-0 text-muted-foreground" /> : <Users className="size-3.5 shrink-0 text-primary" />}
        <span className="truncate font-medium">{active.name}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[min(18rem,calc(100vw-1.5rem))]">
        <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">Seus espaços</DropdownMenuLabel>
        {activeList.map((s) => (
          <DropdownMenuItem key={s.id} onSelect={() => choose(s.id)}>
            <span className="flex-1 truncate">{s.name}</span>
            <span className="text-[10px] text-muted-foreground">{s.memberCount > 1 ? "compartilhado" : "individual"}</span>
            {s.id === activeId && <Check className="size-4 text-primary" />}
          </DropdownMenuItem>
        ))}
        {archivedList.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">Arquivados</DropdownMenuLabel>
            {archivedList.map((s) => (
              <DropdownMenuItem key={s.id} onSelect={() => choose(s.id)} className="text-muted-foreground">
                <Archive className="size-4" />
                <span className="flex-1 truncate">{s.name}</span>
                {s.id === activeId && <Check className="size-4 text-primary" />}
              </DropdownMenuItem>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/spaces"><Settings2 className="size-4" /><span>Gerenciar espaços</span></Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
