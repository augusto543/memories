import Link from "next/link";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ArrowLeft, Edit, MapPin, Star } from "lucide-react";
import { getDateById } from "@/lib/queries/dates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PhotoGallery } from "@/components/dates/photo-gallery";
import { DeleteDateButton } from "@/components/dates/delete-date-button";
import { PerspectivesSection } from "@/components/dates/perspectives-section";
import { getDatePerspectives } from "@/lib/queries/perspectives";
import { getSpaceMembers } from "@/lib/queries/spaces";
import { getMySpaces } from "@/lib/spaces/active-space";
import { requireUser } from "@/lib/auth/require-user";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function DateDetailPage({ params }: PageProps) {
  const { id } = await params;
  const [user, date] = await Promise.all([requireUser(), getDateById(id)]);
  const [perspectives, members, spaces] = await Promise.all([
    getDatePerspectives(date.id),
    getSpaceMembers(date.space_id),
    getMySpaces(),
  ]);
  const space = spaces.find((s) => s.id === date.space_id);
  const canWrite = !!space && !space.archivedAt;
  const author = members.find((m) => m.userId === date.user_id);

  const dateLabel = format(new Date(date.happened_at), "EEEE, d 'de' MMMM 'de' yyyy", {
    locale: ptBR,
  });

  return (
    <div className="mx-auto min-w-0 max-w-3xl space-y-6">
      <div className="-ml-2 flex items-center justify-between">
        <Button asChild variant="ghost" size="sm">
          <Link href="/timeline">
            <ArrowLeft className="size-4" />
            <span>Voltar</span>
          </Link>
        </Button>
        {canWrite && <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon">
            <Link href={`/dates/${date.id}/edit`} aria-label="Editar">
              <Edit className="size-4" />
            </Link>
          </Button>
          {date.user_id === user.id && <DeleteDateButton id={date.id} />}
        </div>}
      </div>

      <header className="min-w-0 space-y-3">
        <p className="text-sm text-muted-foreground first-letter:uppercase">
          {dateLabel}
        </p>
        {space && (
          <p className="text-[13px] text-muted-foreground break-anywhere">
            Em “{space.name}” · registrado por {date.user_id === user.id ? "você" : author?.name ?? "outra pessoa"}
          </p>
        )}
        <h1 className="font-display text-[1.75rem] leading-tight tracking-tight break-anywhere md:text-4xl">{date.title}</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {date.location && (
            <span className="inline-flex min-w-0 max-w-full items-start gap-1">
              <MapPin className="mt-0.5 size-4 shrink-0" />
              <span className="break-anywhere">{date.location}</span>
            </span>
          )}
          {date.rating != null && (
            <span className="inline-flex items-center gap-1">
              <Star
                className="size-4 fill-yellow-400 text-yellow-400"
              />
              <span className="font-medium text-foreground">
                {date.rating}
              </span>
              <span className="text-muted-foreground">/10</span>
            </span>
          )}
        </div>
        {date.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {date.tags.map((t) => (
              <Badge key={t.id} variant="secondary" className="max-w-full font-normal break-anywhere">
                {t.name}
              </Badge>
            ))}
          </div>
        )}
      </header>

      {date.photoUrls.length > 0 && <PhotoGallery urls={date.photoUrls} />}

      {date.description && (
        <article className="prose prose-neutral dark:prose-invert max-w-none text-user rounded-2xl border bg-card p-4 text-base leading-relaxed sm:p-6">
          {date.description}
        </article>
      )}

      <PerspectivesSection
        dateId={date.id}
        viewerId={user.id}
        canWrite={canWrite}
        people={members.map((m) => ({
          userId: m.userId, name: m.name, avatarUrl: m.avatarUrl, active: !m.leftAt,
        }))}
        entries={perspectives.map((p) => ({
          userId: p.user_id, content: p.content, updatedAt: p.updated_at, allowExternalShare: p.allow_external_share,
        }))}
      />
    </div>
  );
}
