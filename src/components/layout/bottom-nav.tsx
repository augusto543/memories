"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookHeart, CalendarDays, Compass, Heart, Hourglass, ImagePlus, LayoutGrid, Plus, Sparkles,
  StickyNote, type LucideIcon,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Outras rotas que contam como esta aba. */
  match: string[];
}

/**
 * Navegação principal, pensada para o polegar: 4 destinos + "Criar" no centro.
 * O que é secundário (notas, sonhos, cápsulas, retrospectivas, conversas,
 * gerenciamento) fica em "Nosso espaço".
 */
const LEFT: NavItem[] = [
  { href: "/home", label: "Início", icon: Sparkles, match: ["/home"] },
  { href: "/timeline", label: "Memórias", icon: Heart, match: ["/timeline", "/dates", "/dashboard"] },
];
const RIGHT: NavItem[] = [
  { href: "/calendar", label: "Calendário", icon: CalendarDays, match: ["/calendar"] },
  {
    href: "/more", label: "Espaço", icon: LayoutGrid,
    match: ["/more", "/spaces", "/capsules", "/retrospectives", "/notes", "/dreams", "/interactions", "/profile", "/couple"],
  },
];

const CREATE: { href: string; label: string; text: string; icon: LucideIcon }[] = [
  { href: "/dates/new", label: "Nova memória", text: "Fotos, lugar e o que aconteceu.", icon: ImagePlus },
  { href: "/notes#nova-nota", label: "Nova nota", text: "Um recado rápido.", icon: StickyNote },
  { href: "/calendar?novo=1", label: "Nova data especial", text: "Aniversários, viagens e planos.", icon: CalendarDays },
  { href: "/capsules/new", label: "Nova cápsula do tempo", text: "Para abrir no futuro.", icon: Hourglass },
  { href: "/dreams?novo=1", label: "Novo sonho", text: "Algo para viver.", icon: Compass },
  { href: "/retrospectives/cards?kind=all", label: "Novo card", text: "Uma retrospectiva para compartilhar.", icon: BookHeart },
];

function isActive(pathname: string, item: NavItem) {
  return item.match.some((m) => pathname === m || pathname.startsWith(m + "/"));
}

/** Esconde o menu enquanto o teclado virtual está aberto (campo em foco). */
function useEditingFocus() {
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLElement
      && (el.isContentEditable || el.matches("textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=button]):not([type=submit])"));
    const onIn = (e: FocusEvent) => { if (isField(e.target)) setEditing(true); };
    const onOut = () => window.setTimeout(() => setEditing(isField(document.activeElement)), 50);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return editing;
}

export function BottomNav({ canWrite }: { canWrite: boolean }) {
  const pathname = usePathname();
  const [createOpen, setCreateOpen] = useState(false);
  const editing = useEditingFocus();

  // Fecha o menu "Criar" ao navegar.
  useEffect(() => { setCreateOpen(false); }, [pathname]);

  const tab = (item: NavItem) => {
    const active = isActive(pathname, item);
    const Icon = item.icon;
    return (
      <li key={item.href} className="min-w-0">
        <Link
          href={item.href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex min-h-14 flex-col items-center justify-center gap-0.5 px-0.5 text-[11px] font-medium tap-scale max-[359px]:text-[10px] max-[359px]:tracking-tight",
            "md:min-h-0 md:flex-row md:gap-2 md:rounded-2xl md:px-3 md:py-2 md:text-sm",
            "transition-colors duration-200",
            active ? "text-primary" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span className={cn(
            "inline-flex h-8 w-12 items-center justify-center rounded-full transition-colors duration-200 md:h-auto md:w-auto",
            active && "bg-primary/10 md:bg-transparent",
          )}>
            <Icon className="size-[22px] md:size-[18px]" aria-hidden />
          </span>
          <span className="max-w-full truncate">{item.label}</span>
        </Link>
      </li>
    );
  };

  return (
    <>
      <nav
        aria-label="Navegação principal"
        className={cn(
          "fixed z-40 max-md:transition-transform max-md:duration-200",
          // Celular: barra inferior inteira, acima do indicador de gestos.
          "inset-x-0 bottom-0 border-t border-border/60 glass-strong pb-[env(safe-area-inset-bottom)]",
          "pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]",
          editing && "max-md:translate-y-full",
          // Desktop: dock flutuante centralizado.
          "md:bottom-6 md:left-1/2 md:right-auto md:w-max md:-translate-x-1/2 md:rounded-3xl md:border md:pb-0 md:shadow-2xl md:shadow-black/20",
        )}
      >
        <ul className="mx-auto grid max-w-lg grid-cols-5 items-stretch md:flex md:max-w-none md:gap-1 md:p-2">
          {LEFT.map(tab)}
          <li className="flex min-w-0 items-center justify-center">
            {canWrite ? (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={createOpen}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-foreground tap-scale",
                  "md:min-h-0 md:flex-row md:gap-2 md:px-2",
                )}
              >
                <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-glow md:size-9 md:rounded-xl">
                  <Plus className="size-6 md:size-5" aria-hidden />
                </span>
                <span className="sr-only md:not-sr-only">Criar</span>
              </button>
            ) : <span aria-hidden />}
          </li>
          {RIGHT.map(tab)}
        </ul>
      </nav>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Criar</DialogTitle>
            <DialogDescription>O que você quer guardar agora?</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-1 sm:grid-cols-2 sm:gap-2">
            {CREATE.map(({ href, label, text, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setCreateOpen(false)}
                  className="flex min-h-14 items-center gap-3 rounded-2xl p-2.5 transition-colors hover:bg-muted active:bg-muted"
                >
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-medium leading-tight">{label}</span>
                    <span className="block text-sm text-muted-foreground">{text}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
