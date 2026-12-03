import Link from "next/link";
import { BookOpen, CalendarDays, Compass, Hourglass, ImagePlus, MessagesSquare } from "lucide-react";

/** Atalhos que se adaptam ao conteúdo do espaço. */
export function HomeShortcuts({ hasMemories, canWrite, shared }: {
  hasMemories: boolean;
  canWrite: boolean;
  shared: boolean;
}) {
  const items = [
    hasMemories && { href: "/retrospectives", icon: BookOpen, title: "Retrospectivas", text: "Reviva meses, anos e marcos." },
    hasMemories && { href: "/retrospectives/cards?kind=all", icon: ImagePlus, title: "Criar um card", text: "Um pedacinho da história, pronto para os Stories." },
    canWrite && { href: "/capsules/new", icon: Hourglass, title: "Nova cápsula", text: "Guarde algo para abrir no futuro." },
    { href: "/calendar", icon: CalendarDays, title: "Calendário", text: "Datas especiais e lembretes." },
    { href: "/dreams", icon: Compass, title: "Sonhos e planos", text: shared ? "O que vocês querem viver." : "O que você quer viver." },
    shared && { href: "/interactions", icon: MessagesSquare, title: "Entre nós", text: "Perguntas semanais e conversas." },
  ].filter(Boolean) as { href: string; icon: React.ComponentType<{ className?: string }>; title: string; text: string }[];

  return (
    <nav aria-label="Atalhos" className="grid grid-cols-2 gap-3 md:grid-cols-3">
      {items.map(({ href, icon: Icon, title, text }) => (
        <Link key={href} href={href} className="group rounded-2xl border bg-card/70 p-4 transition hover:border-primary/40">
          <Icon className="mb-3 size-5 text-primary transition group-hover:scale-110" />
          <span className="block font-medium text-sm">{title}</span>
          <span className="block text-xs text-muted-foreground leading-snug">{text}</span>
        </Link>
      ))}
    </nav>
  );
}
