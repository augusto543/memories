import type { Metadata } from "next";
import { getTags } from "@/lib/queries/tags";
import { DateForm } from "@/components/dates/date-form";
import { requireActiveSpace } from "@/lib/spaces/active-space";

export const metadata: Metadata = { title: "Novo encontro" };

export default async function NewDatePage() {
  const space = await requireActiveSpace();
  if (!space.canWrite) {
    return (
      <p className="mx-auto max-w-xl rounded-2xl border p-6 text-sm text-muted-foreground">
        “{space.name}” está arquivado e não recebe novos encontros. Escolha um espaço ativo no topo da tela.
      </p>
    );
  }
  const tags = await getTags(space.id);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">Novo encontro</h1>
        <p className="text-sm text-muted-foreground">
          Capture um momento que vale a pena lembrar em “{space.name}”.
        </p>
      </div>
      <DateForm mode="create" tagSuggestions={tags.map((t) => t.name)} />
    </div>
  );
}
