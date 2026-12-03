"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { markNotificationsRead } from "@/actions/capsules";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface BellNotification {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  read: boolean;
}

export function NotificationsBell({ items }: { items: BellNotification[] }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [seen, setSeen] = useState(false);
  const unread = seen ? 0 : items.filter((n) => !n.read).length;

  function onOpenChange(open: boolean) {
    if (open && unread > 0) {
      setSeen(true);
      start(async () => {
        await markNotificationsRead({ ids: null });
        router.refresh();
      });
    }
  }

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative rounded-full" aria-label={unread ? `${unread} avisos novos` : "Avisos"}>
          <Bell className="size-4" />
          {unread > 0 && (
            <span className="absolute right-1.5 top-1.5 inline-flex min-w-4 h-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))] max-h-[70dvh] overflow-y-auto">
        <DropdownMenuLabel>Avisos</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">Nenhum aviso por enquanto.</p>
        ) : items.map((n) => (
          <DropdownMenuItem key={n.id} asChild className="items-start">
            <Link href={n.link ?? "/home"} className={cn("flex flex-col gap-0.5 whitespace-normal", !n.read && "bg-primary/5")}>
              <span className="text-sm font-medium leading-snug">{n.title}</span>
              {n.body && <span className="text-xs text-muted-foreground">{n.body}</span>}
              <span className="text-[10px] text-muted-foreground">
                {formatDistanceToNow(new Date(n.createdAt), { locale: ptBR, addSuffix: true })}
              </span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
