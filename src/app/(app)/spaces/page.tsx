import type { Metadata } from "next";
import Link from "next/link";
import { Archive, ChevronRight, Lock, Users } from "lucide-react";
import { getActiveSpace, getMySpaces, type SpaceSummary } from "@/lib/spaces/active-space";
import { getSpaceCoverUrls } from "@/lib/queries/spaces";
import { CreateSpaceForm } from "@/components/spaces/create-space-form";

export const metadata: Metadata = { title: "Espaços" };

export default async function SpacesPage() {
  const [spaces, active] = await Promise.all([getMySpaces(), getActiveSpace()]);
  const covers = await getSpaceCoverUrls(spaces);
  const current = spaces.filter((s) => !s.archivedAt);
  const archived = spaces.filter((s) => s.archivedAt);
  const legacyPending = spaces.find((s) => s.isLegacy && !s.archivedAt);

  return (
    <div className="mx-auto max-w-3xl space-y-10">
      <header className="space-y-2">
        <span className="text-[10px] uppercase tracking-[0.2em] text-primary/80 font-medium">seus mundos</span>
        <h1 className="font-display italic text-4xl md:text-6xl text-gradient">espaços</h1>
        <p className="text-sm text-muted-foreground">
          Cada espaço guarda a sua própria história — encontros, fotos, notas, calendário e sonhos — sem misturar com os outros.
          Use sozinho ou convide alguém.
        </p>
      </header>

      {legacyPending && current.length > 1 && (
        <Link href={`/spaces/${legacyPending.id}`}
          className="block rounded-2xl border border-primary/30 bg-primary/5 p-4 text-sm transition hover:border-primary/60">
          <strong>Memórias anteriores aguardando você.</strong> Registros criados antes dos espaços continuam privados em
          “{legacyPending.name}”. Toque para escolher quais pertencem a um espaço compartilhado.
        </Link>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-2xl">Criar um novo espaço</h2>
        <p className="text-xs text-muted-foreground">Um novo espaço começa completamente vazio: nada dos outros espaços é importado.</p>
        <CreateSpaceForm suggestion={spaces.length === 0 ? "Nossas memórias" : ""} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-2xl">Ativos</h2>
        {current.length === 0 && <p className="text-sm text-muted-foreground">Você ainda não tem um espaço. Crie o primeiro acima.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {current.map((s) => <SpaceCard key={s.id} space={s} cover={covers.get(s.id)} active={s.id === active?.id} />)}
        </div>
      </section>

      {archived.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl">Arquivados</h2>
          <p className="text-xs text-muted-foreground">Histórico preservado, somente leitura.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {archived.map((s) => <SpaceCard key={s.id} space={s} cover={covers.get(s.id)} active={s.id === active?.id} />)}
          </div>
        </section>
      )}
    </div>
  );
}

function SpaceCard({ space, cover, active }: { space: SpaceSummary; cover?: string; active: boolean }) {
  const Icon = space.archivedAt ? Archive : space.memberCount > 1 ? Users : Lock;
  return (
    <Link href={`/spaces/${space.id}`}
      className="group relative overflow-hidden rounded-2xl border bg-card transition hover:border-primary/40">
      <div className="h-20 bg-gradient-to-br from-primary/20 via-primary/5 to-transparent bg-cover bg-center"
        style={cover ? { backgroundImage: `url("${cover}")` } : undefined} />
      <div className="flex items-center gap-3 p-4">
        <Icon className="size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{space.name}</p>
          <p className="text-xs text-muted-foreground">
            {space.isLegacy ? "memórias anteriores · " : ""}
            {space.memberCount > 1 ? `${space.memberCount} pessoas` : "individual"}
            {space.role === "owner" ? " · responsável" : ""}
            {active ? " · selecionado" : ""}
          </p>
        </div>
        <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}
