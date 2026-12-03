import { getDateById } from "@/lib/queries/dates";
import { getTags } from "@/lib/queries/tags";
import { DateForm } from "@/components/dates/date-form";
import { DatePhotosManager } from "@/components/dates/date-photos-manager";
import { Label } from "@/components/ui/label";
import { getMySpaces } from "@/lib/spaces/active-space";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function EditDatePage({ params }: PageProps) {
  const { id } = await params;
  const [user, date] = await Promise.all([requireUser(), getDateById(id)]);
  const [tags, spaces] = await Promise.all([getTags(date.space_id), getMySpaces()]);
  const space = spaces.find((s) => s.id === date.space_id);
  // Espaço arquivado é somente leitura.
  if (!space || space.archivedAt) notFound();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">Editar encontro</h1>
        <p className="text-sm text-muted-foreground">
          Ajuste os detalhes deste momento.
        </p>
      </div>
      <DateForm
        mode="edit"
        initial={{
          id: date.id,
          title: date.title,
          description: date.description,
          location: date.location,
          rating: date.rating,
          happened_at: date.happened_at,
          tags: date.tags.map((t) => t.name),
        }}
        tagSuggestions={tags.map((t) => t.name)}
      />

      <div className="space-y-2 border-t pt-6">
        <Label>Fotos</Label>
        <DatePhotosManager
          dateId={date.id}
          initial={date.photos.map((p, i) => ({
            id: p.id,
            url: date.thumbUrls[i] || date.photoUrls[i] || "",
            isCover: p.is_cover,
            canDelete: p.uploaded_by === user.id || date.user_id === user.id,
            shareExternally: p.share_externally,
            canToggleShare: p.uploaded_by === user.id,
          }))}
        />
      </div>
    </div>
  );
}
