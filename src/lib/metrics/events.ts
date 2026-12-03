/**
 * Eventos de produto. Só rótulos técnicos: nunca títulos, textos, nomes,
 * fotos ou relatos. A lista é espelhada no CHECK de public.usage_events.
 *
 * share_triggered  = o menu de compartilhamento foi aberto / acionado.
 * share_completed  = o sistema operacional confirmou o envio. Não garante que
 *                    a imagem foi publicada numa rede social.
 */
export type MetricEvent =
  | "home_view"
  | "quick_memory_created"
  | "capsule_created"
  | "capsule_item_added"
  | "capsule_sealed"
  | "capsule_opened"
  | "recap_generated"
  | "card_customized"
  | "card_exported"
  | "share_triggered"
  | "share_completed"
  | "caption_copied"
  | "card_preset_saved";

/** Chaves aceitas pelo banco (as demais são descartadas). */
export type MetricProps = Partial<Record<
  "template" | "format" | "kind" | "mode" | "source" | "count" | "quality" | "recap" | "method" | "items",
  string | number | boolean
>>;
