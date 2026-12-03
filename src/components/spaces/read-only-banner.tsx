import Link from "next/link";
import { Archive } from "lucide-react";

export function ReadOnlyBanner({ name }: { name: string }) {
  return (
    <div className="mb-6 flex items-start gap-3 rounded-2xl border border-border/60 bg-muted/40 p-4 text-sm">
      <Archive className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <p>
        <strong>“{name}” está arquivado.</strong> O histórico está preservado e pode ser visto, mas não editado.{" "}
        <Link href="/spaces" className="underline text-primary">Trocar de espaço</Link>
      </p>
    </div>
  );
}
