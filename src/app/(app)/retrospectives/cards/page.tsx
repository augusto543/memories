import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { todayInAppTimeZone } from "@/lib/calendar";
import { createClient } from "@/lib/supabase/server";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { getRecap } from "@/lib/queries/recap";
import { parseRecapRequest, recapQueryString } from "@/lib/recap/periods";
import { defaultSelection, parseSelection } from "@/lib/recap/selection";
import { CardEditor } from "@/components/cards/card-editor";
import type { CardPresetItem } from "@/actions/cards";

export const metadata: Metadata = { title: "Criar card" };
export const dynamic = "force-dynamic";

type Query = Record<string, string | string[] | undefined>;

export default async function CardsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams;
  const request = parseRecapRequest(q, todayInAppTimeZone());
  const space = await requireActiveSpace();
  const supabase = await createClient();
  const [data, presetsRes, premium] = await Promise.all([
    getRecap(request),
    supabase.from("card_presets").select("id, name, template_id, config").order("created_at", { ascending: false }).limit(30),
    supabase.rpc("space_plan_limit", { p_space_id: space.id, p_key: "premium_templates" }),
  ]);
  const backHref = `/retrospectives?${recapQueryString(request)}`;

  if (data.empty) {
    return (
      <div className="space-y-4">
        <Link href={backHref} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Retrospectivas
        </Link>
        <section className="rounded-3xl border border-dashed p-8 text-center space-y-2">
          <p className="font-display text-2xl">Ainda não há dados para este card.</p>
          <p className="text-sm text-muted-foreground">Escolha outro período nas retrospectivas — os cards usam só memórias reais.</p>
        </section>
      </div>
    );
  }

  const selection = parseSelection(q) ?? defaultSelection(data);
  const presets: CardPresetItem[] = (presetsRes.data ?? []).map((p) => ({
    id: p.id, name: p.name, templateId: p.template_id, config: p.config,
  }));

  return (
    <CardEditor
      data={data}
      initialSelection={selection}
      presets={presets}
      premiumAllowed={(premium.data ?? 1) >= 1}
      backHref={backHref}
    />
  );
}
