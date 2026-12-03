"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import type { Json } from "@/types/database";

const MAX_PRESETS = 30;

const presetSchema = z.object({
  name: z.string().trim().min(1, "Dê um nome ao estilo.").max(60, "Máximo 60 caracteres."),
  templateId: z.string().regex(/^[a-z0-9-]{1,40}$/),
  // O estilo é validado de novo ao ser aplicado (configFromPreset); aqui só
  // garantimos que é um objeto pequeno.
  config: z.record(z.unknown()).refine((c) => JSON.stringify(c).length <= 12000, "Estilo grande demais."),
});

export interface CardPresetItem {
  id: string;
  name: string;
  templateId: string;
  config: unknown;
}

/** Salva um estilo de card (cores, fontes, modelo). Nunca guarda fotos ou textos. */
export async function saveCardPreset(input: z.input<typeof presetSchema>): Promise<ActionResult<CardPresetItem>> {
  await requireUser();
  const parsed = presetSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Estilo inválido.");
  const supabase = await createClient();
  const { count } = await supabase.from("card_presets").select("id", { count: "exact", head: true });
  if ((count ?? 0) >= MAX_PRESETS) return fail(`Você já tem ${MAX_PRESETS} estilos salvos. Apague algum para salvar outro.`);
  const style = { ...(parsed.data.config as Record<string, unknown>) };
  delete style.texts;
  const { data, error } = await supabase.from("card_presets")
    .insert({ name: parsed.data.name, template_id: parsed.data.templateId, config: style as Json })
    .select("id, name, template_id, config").single();
  if (error || !data) {
    console.error("[actions/saveCardPreset]", error);
    return fail("Não foi possível salvar o estilo.");
  }
  return ok({ id: data.id, name: data.name, templateId: data.template_id, config: data.config });
}

export async function deleteCardPreset(id: string): Promise<ActionResult> {
  await requireUser();
  if (!z.string().uuid().safeParse(id).success) return fail("Estilo inválido.");
  const supabase = await createClient();
  const { error } = await supabase.from("card_presets").delete().eq("id", id);
  if (error) {
    console.error("[actions/deleteCardPreset]", error);
    return fail("Não foi possível apagar o estilo.");
  }
  return ok(undefined);
}
