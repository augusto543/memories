import type { Metadata } from "next";
import Link from "next/link";
import {
  BarChart3, BookHeart, ChevronRight, Compass, HardDrive, Heart, Hourglass, MessagesSquare,
  Settings2, StickyNote, Trash2, UserRound, type LucideIcon,
} from "lucide-react";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { PageHeader } from "@/components/layout/page-header";
import { ThemeToggle } from "@/components/shared/theme-toggle";

export const metadata: Metadata = { title: "Nosso espaço" };

type Entry = { href: string; label: string; text: string; icon: LucideIcon };

/**
 * "Nosso espaço": tudo o que não cabe no menu inferior, organizado por
 * intenção. Os itens só levam a páginas que já existem.
 */
export default async function MorePage() {
  const space = await requireActiveSpace();
  const shared = space.memberCount > 1;

  const groups: { title: string; items: Entry[] }[] = [
    {
      title: shared ? "Juntos" : "Para você",
      items: [
        { href: "/capsules", label: "Cápsulas do tempo", text: "Guardadas para abrir no futuro.", icon: Hourglass },
        { href: "/retrospectives", label: "Retrospectivas", text: "Meses, anos, marcos e cards.", icon: BookHeart },
        { href: "/notes", label: "Notas", text: "Recados e pensamentos rápidos.", icon: StickyNote },
        { href: "/dreams", label: "Sonhos e planos", text: shared ? "O que vocês querem viver." : "O que você quer viver.", icon: Compass },
        ...(shared ? [{ href: "/interactions", label: "Entre nós", text: "Perguntas da semana e conversas.", icon: MessagesSquare }] : []),
        { href: "/dashboard", label: "Resumo", text: "Números da história.", icon: BarChart3 },
      ],
    },
    {
      title: space.name,
      items: [
        { href: `/spaces/${space.id}`, label: "Configurações do espaço", text: "Capa, pessoas, convites e armazenamento.", icon: Settings2 },
        { href: `/spaces/${space.id}#storage-title`, label: "Armazenamento", text: "Quanto o espaço ocupa.", icon: HardDrive },
        { href: `/spaces/${space.id}/trash`, label: "Lixeira", text: "Restaurar o que foi excluído.", icon: Trash2 },
        { href: "/spaces", label: "Todos os espaços", text: "Trocar, criar ou arquivar.", icon: Heart },
      ],
    },
    {
      title: "Conta",
      items: [{ href: "/profile", label: "Meu perfil", text: "Nome, foto e preferências.", icon: UserRound }],
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Espaço ativo" title={space.name} />
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="space-y-2">
          <h2 className="px-1 text-sm font-medium text-muted-foreground break-anywhere">{g.title}</h2>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
            {g.items.map(({ href, label, text, icon: Icon }) => (
              <li key={href}>
                <Link href={href} className="flex min-h-[60px] items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60 active:bg-muted">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-tight">{label}</span>
                    <span className="block text-sm text-muted-foreground">{text}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section aria-label="Preferências" className="space-y-2">
        <h2 className="px-1 text-sm font-medium text-muted-foreground">Preferências</h2>
        <div className="overflow-hidden rounded-2xl border bg-card"><ThemeToggle withLabel /></div>
      </section>
    </div>
  );
}
