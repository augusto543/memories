import type { Metadata } from "next";
import Link from "next/link";
import { Eye, Heart, PenLine, ShieldCheck } from "lucide-react";
import { getInvitePreview } from "@/lib/queries/spaces";
import { AcceptInvite } from "@/components/spaces/accept-invite";

export const metadata: Metadata = { title: "Convite" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const preview = await getInvitePreview(token);

  if (!preview || !preview.isValid) {
    return (
      <section className="mx-auto max-w-xl space-y-4 rounded-3xl border p-6">
        <h1 className="font-display text-3xl">Convite indisponível</h1>
        <p className="text-sm text-muted-foreground">Este convite é inválido, expirou ou já foi usado. Peça um novo link a quem convidou você.</p>
        <Link href="/home" className="text-sm underline">Voltar ao início</Link>
      </section>
    );
  }
  if (preview.alreadyMember) {
    return (
      <section className="mx-auto max-w-xl space-y-4 rounded-3xl border p-6">
        <h1 className="font-display text-3xl">Você já participa de “{preview.spaceName}”</h1>
        <Link href="/spaces" className="text-sm underline">Ver meus espaços</Link>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-xl space-y-6">
      <header className="space-y-2">
        <Heart className="size-8 text-primary" fill="currentColor" />
        <h1 className="font-display text-3xl md:text-4xl">{preview.inviterName} convidou você para “{preview.spaceName}”</h1>
      </header>
      <ul className="space-y-3 rounded-3xl border bg-card p-5 text-sm">
        <li className="flex gap-3"><Eye className="size-5 shrink-0 text-primary" />
          <span>Ao entrar, você terá acesso a <strong>todas as memórias deste espaço</strong> — inclusive as registradas antes da sua entrada — e às futuras.</span></li>
        <li className="flex gap-3"><PenLine className="size-5 shrink-0 text-primary" />
          <span>Vocês poderão criar e editar memórias juntos, e cada um terá um espaço para contar a própria lembrança de cada momento.</span></li>
        <li className="flex gap-3"><ShieldCheck className="size-5 shrink-0 text-primary" />
          <span>Somente este espaço é compartilhado. Seus outros espaços continuam invisíveis para quem convidou você, e vice-versa.</span></li>
      </ul>
      <AcceptInvite token={token} spaceName={preview.spaceName} />
      <Link href="/home" className="block text-sm underline text-muted-foreground">Agora não</Link>
    </section>
  );
}
