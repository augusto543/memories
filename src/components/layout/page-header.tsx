import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Cabeçalho padrão das páginas (Mobile First): compacto no celular —
 * título de 26–28px, voltar opcional e ações à direita — e maior no desktop.
 */
export function PageHeader({
  title,
  eyebrow,
  description,
  backHref,
  backLabel = "Voltar",
  actions,
  className,
}: {
  title: React.ReactNode;
  eyebrow?: React.ReactNode;
  description?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("space-y-2", className)}>
      {backHref && (
        <Link href={backHref}
          className="-ml-2 inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" aria-hidden /> {backLabel}
        </Link>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {eyebrow && <p className="text-xs font-medium text-primary break-anywhere">{eyebrow}</p>}
          <h1 className="font-display text-[1.75rem] leading-tight break-anywhere md:text-5xl">{title}</h1>
          {description && <p className="max-w-prose text-[15px] text-muted-foreground md:text-sm">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
