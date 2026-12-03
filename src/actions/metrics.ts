"use server";

import { createClient } from "@/lib/supabase/server";
import { getActiveSpace } from "@/lib/spaces/active-space";
import type { MetricEvent, MetricProps } from "@/lib/metrics/events";
import type { Json } from "@/types/database";

/**
 * Registra um evento de uso. Nunca lança erro nem atrasa a experiência: a
 * função do banco ignora chaves desconhecidas e valores que pareçam conteúdo.
 */
export async function trackEvent(event: MetricEvent, props: MetricProps = {}): Promise<void> {
  try {
    const space = await getActiveSpace();
    const supabase = await createClient();
    await supabase.rpc("track_event", {
      p_event: event,
      p_space_id: space?.id ?? null,
      p_props: props as Json,
    });
  } catch (error) {
    console.error("[actions/trackEvent]", error);
  }
}
