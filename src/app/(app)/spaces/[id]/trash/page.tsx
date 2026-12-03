import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getSpaceDetail } from "@/lib/queries/spaces";
import { getTrash } from "@/lib/queries/storage";
import { TrashList } from "@/components/spaces/trash-list";

export const metadata: Metadata = { title: "Lixeira" };

export default async function TrashPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // getSpaceDetail confere a participação (404 para quem não é membro).
  const [detail, items] = await Promise.all([getSpaceDetail(id), getTrash(id)]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href={`/spaces/${id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {detail.space.name}
      </Link>
      <header className="space-y-1">
        <h1 className="font-display text-3xl">Lixeira</h1>
        <p className="text-sm text-muted-foreground">
          Memórias e fotos excluídas continuam guardadas e podem ser restauradas dentro do prazo. Nenhum
          arquivo é apagado automaticamente.
        </p>
      </header>
      <TrashList spaceId={id} items={items} />
    </div>
  );
}
