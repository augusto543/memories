import type { Metadata } from "next";
import Link from "next/link";
import { Hourglass, Plus } from "lucide-react";
import { getCapsules } from "@/lib/queries/capsules";
import { CapsuleTile } from "@/components/capsules/capsule-card";
import { Button } from "@/components/ui/button";
import type { CapsuleStage } from "@/lib/capsules/model";

export const metadata: Metadata = { title: "Cápsulas do tempo" };

const GROUPS: { title: string; hint: string; stages: CapsuleStage[] }[] = [
  { title: "Disponíveis para abrir", hint: "Chegou a hora.", stages: ["ready"] },
  { title: "Próximas da abertura", hint: "Faltam poucos dias.", stages: ["soon"] },
  { title: "Seladas", hint: "Guardadas até a data escolhida.", stages: ["sealed"] },
  { title: "Em preparação", hint: "Rascunhos e cápsulas recebendo contribuições.", stages: ["draft", "collecting"] },
  { title: "Já abertas", hint: "Fazem parte da história.", stages: ["opened"] },
  { title: "Arquivadas e canceladas", hint: "", stages: ["archived", "cancelled"] },
];

export default async function CapsulesPage() {
  const data = await getCapsules();
  const names = new Map(data.members.map((m) => [m.userId, m.name.split(" ")[0]]));
  const shared = data.members.filter((m) => !m.leftAt).length > 1;

  return (
    <div className="space-y-10">
      <header className="space-y-3">
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Preparar surpresas para o futuro</p>
        <h1 className="font-display text-4xl md:text-6xl">Cápsulas do tempo</h1>
        <p className="max-w-xl text-sm text-muted-foreground">
          Cartas, fotos, vídeos e áudios guardados agora para serem abertos numa data futura. O conteúdo só é liberado
          pelo servidor quando a data chega, nem quem guardou consegue espiar antes.
        </p>
        {data.space.canWrite && (
          <Button asChild><Link href="/capsules/new"><Plus className="size-4" /> Nova cápsula</Link></Button>
        )}
      </header>

      {data.capsules.length === 0 ? (
        <section className="rounded-3xl border border-dashed p-10 text-center space-y-3">
          <Hourglass className="mx-auto size-8 text-primary" />
          <p className="font-display text-3xl">Nenhuma cápsula ainda</p>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">
            {shared
              ? "Escreva uma carta para daqui a um ano, prepare uma surpresa ou guardem juntos algo para o próximo aniversário."
              : "Escreva uma carta para você mesmo e escolha quando ela poderá ser aberta."}
          </p>
        </section>
      ) : (
        GROUPS.map((g) => {
          const list = data.capsules.filter((c) => g.stages.includes(c.stage));
          if (!list.length) return null;
          return (
            <section key={g.title} className="space-y-4" aria-label={g.title}>
              <header>
                <h2 className="font-display text-2xl md:text-3xl">{g.title}</h2>
                {g.hint && <p className="text-xs text-muted-foreground">{g.hint}</p>}
              </header>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((c) => <CapsuleTile key={c.id} capsule={c} serverNow={data.serverNow} names={names} />)}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
