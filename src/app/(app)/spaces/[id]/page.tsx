import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getSpaceDetail } from "@/lib/queries/spaces";
import { getActiveSpace } from "@/lib/spaces/active-space";
import { SpaceSettings } from "@/components/spaces/space-settings";
import { LegacyMover } from "@/components/spaces/legacy-mover";
import { SelectSpaceButton } from "@/components/spaces/select-space-button";
import { StorageSection } from "@/components/spaces/storage-section";
import { getStorageOverview } from "@/lib/queries/storage";

export const metadata: Metadata = { title: "Gerenciar espaço" };

export default async function SpacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, active] = await Promise.all([getSpaceDetail(id), getActiveSpace()]);
  const storage = await getStorageOverview(id);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="flex items-center justify-between gap-3">
        <Link href="/spaces" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Espaços
        </Link>
        {active?.id === id
          ? <span className="text-xs text-primary">Espaço selecionado</span>
          : <SelectSpaceButton id={id} />}
      </div>
      {detail.legacy && (
        <LegacyMover sourceId={id} items={detail.legacy} targets={detail.moveTargets} />
      )}
      <SpaceSettings detail={detail} />
      <StorageSection spaceId={id} overview={storage} />
    </div>
  );
}
