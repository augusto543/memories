"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, Eye, EyeOff, Layers, Loader2, RectangleVertical } from "lucide-react";
import { trackEvent } from "@/actions/metrics";
import type { CardPresetItem } from "@/actions/cards";
import { buildCardContent, buildDeck, defaultConfig } from "@/lib/cards/content";
import { CARD_FONTS } from "@/lib/cards/fonts";
import { FORMATS } from "@/lib/cards/formats";
import { renderCard } from "@/lib/cards/render-canvas";
import { TEMPLATE_BY_ID } from "@/lib/cards/templates";
import type { CardConfig, CardContent, TemplateId } from "@/lib/cards/types";
import { resolveSelection } from "@/lib/recap/selection";
import type { RecapData, RecapSelection } from "@/lib/recap/types";
import { CardControls } from "./card-controls";
import { ExportDialog } from "./export-dialog";

function suggestedTemplate(data: RecapData): TemplateId {
  if (data.request.kind === "milestone" || data.request.kind === "all" || data.request.kind === "anniversary") return "typographic";
  if (data.request.kind === "trip" || data.request.kind === "places") return "polaroid";
  if (data.photos.length >= 3) return "album";
  return data.photos.length ? "editorial" : "typographic";
}

export function CardEditor({ data, initialSelection, presets, premiumAllowed, backHref }: {
  data: RecapData;
  initialSelection: RecapSelection;
  presets: CardPresetItem[];
  premiumAllowed: boolean;
  backHref: string;
}) {
  const [config, setConfigState] = useState<CardConfig>(() => defaultConfig(suggestedTemplate(data)));
  const [selection, setSelection] = useState<RecapSelection>(initialSelection);
  const [uploadSrc, setUploadSrc] = useState<string | null>(null);
  const [sequence, setSequence] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [guides, setGuides] = useState(true);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderId = useRef(0);
  const customized = useRef(false);

  const setConfig = useCallback((update: (c: CardConfig) => CardConfig) => {
    setConfigState((c) => update(c));
    if (!customized.current) {
      customized.current = true;
      void trackEvent("card_customized", { recap: data.request.kind });
    }
  }, [data.request.kind]);

  const template = TEMPLATE_BY_ID.get(config.templateId)!;
  const resolved = useMemo(() => resolveSelection(data, selection), [data, selection]);
  const content = useMemo(() => buildCardContent(data, resolved, config), [data, resolved, config]);
  const deck = useMemo(() => buildDeck(content), [content]);
  const current: CardContent = sequence ? deck[Math.min(slideIndex, deck.length - 1)]?.content ?? content : content;
  const format = FORMATS[config.format];

  useEffect(() => () => { if (uploadSrc) URL.revokeObjectURL(uploadSrc); }, [uploadSrc]);

  // Preview: o mesmo renderizador da exportação, em resolução final.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const id = ++renderId.current;
    setRendering(true);
    const frame = requestAnimationFrame(() => {
      renderCard(canvas, { template, content: current, config, uploadSrc }, () => id === renderId.current)
        .then(() => { if (id === renderId.current) setRenderError(null); })
        .catch((e) => { console.error("[cards/render]", e); setRenderError("Não foi possível desenhar o card neste navegador."); })
        .finally(() => { if (id === renderId.current) setRendering(false); });
    });
    return () => cancelAnimationFrame(frame);
  }, [template, current, config, uploadSrc]);

  const fontClasses = CARD_FONTS.map((f) => f.className).join(" ");

  return (
    <div className="space-y-5 pb-10">
      {/* Carrega as famílias de fonte para o canvas. */}
      <div aria-hidden className={`pointer-events-none absolute h-0 w-0 overflow-hidden opacity-0 ${fontClasses}`}>
        {CARD_FONTS.map((f) => <span key={f.id} className={f.className}>Aa</span>)}
      </div>

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Link href={backHref} className="-ml-1 inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Retrospectiva
          </Link>
          <h1 className="font-display text-[1.75rem] leading-tight md:text-4xl">Criar card</h1>
          <p className="text-sm text-muted-foreground break-anywhere">{data.kindLabel} · {data.label}</p>
        </div>
        <button type="button" onClick={() => setExportOpen(true)} disabled={!!renderError}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-50">
          <Download className="size-4" /> Exportar
        </button>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start">
        {/* Preview */}
        <div className="space-y-3 lg:sticky lg:top-20">
          <div className="flex flex-wrap items-center gap-2">
            <div role="radiogroup" aria-label="Card único ou sequência" className="inline-flex rounded-xl border p-1">
              <button type="button" role="radio" aria-checked={!sequence} onClick={() => setSequence(false)}
                className={"inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] " + (!sequence ? "bg-foreground text-background" : "")}>
                <RectangleVertical className="size-3.5" /> Card único
              </button>
              <button type="button" role="radio" aria-checked={sequence} onClick={() => { setSequence(true); setSlideIndex(0); }}
                className={"inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] " + (sequence ? "bg-foreground text-background" : "")}>
                <Layers className="size-3.5" /> Sequência ({deck.length})
              </button>
            </div>
            <button type="button" onClick={() => setGuides((g) => !g)} aria-pressed={guides}
              className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-[13px]">
              {guides ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} Área segura
            </button>
          </div>

          {sequence && (
            <div className="-mx-1 flex snap-x gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Cards da sequência">
              {deck.map((s, i) => (
                <button key={s.id} type="button" role="tab" aria-selected={i === slideIndex} onClick={() => setSlideIndex(i)}
                  className={"min-h-9 shrink-0 snap-start whitespace-nowrap rounded-full border px-3 text-[13px] " + (i === slideIndex ? "border-primary bg-primary/10" : "")}>
                  {i + 1}. {s.label}
                </button>
              ))}
            </div>
          )}

          <div className="relative mx-auto w-full max-w-[min(100%,calc(56dvh*var(--ar)))] overflow-hidden rounded-2xl border bg-muted shadow-sm lg:max-w-[min(100%,calc(68dvh*var(--ar)))]"
            style={{ aspectRatio: `${format.width} / ${format.height}`, ["--ar" as string]: format.width / format.height }}
            data-card-preview>
            <canvas ref={canvasRef} width={format.width} height={format.height}
              role="img" aria-label={`Prévia do card: ${current.title}`}
              className="block size-full" />
            {guides && (
              <div aria-hidden className="pointer-events-none absolute inset-0">
                <div className="absolute inset-x-0 top-0 bg-red-500/15 border-b border-dashed border-red-500/50"
                  style={{ height: `${(format.safe.top / format.height) * 100}%` }} />
                <div className="absolute inset-x-0 bottom-0 bg-red-500/15 border-t border-dashed border-red-500/50"
                  style={{ height: `${(format.safe.bottom / format.height) * 100}%` }} />
                {config.format === "story" && (
                  <span className="absolute left-2 top-1 text-[10px] text-red-700 dark:text-red-300">coberto pela interface dos Stories</span>
                )}
              </div>
            )}
            {rendering && (
              <div className="absolute right-2 top-2 rounded-full bg-background/80 p-1.5"><Loader2 className="size-4 animate-spin" /></div>
            )}
            {renderError && (
              <div className="absolute inset-0 grid place-items-center bg-background/90 p-6 text-center text-sm">{renderError}</div>
            )}
          </div>
          <p className="text-center text-xs text-muted-foreground">
            {format.width}×{format.height} · A imagem exportada é exatamente esta prévia{guides ? " (sem as marcações vermelhas)" : ""}.
          </p>
        </div>

        <CardControls
          data={data}
          config={config}
          setConfig={setConfig}
          content={content}
          selection={selection}
          setSelection={setSelection}
          uploadSrc={uploadSrc}
          setUploadSrc={setUploadSrc}
          presets={presets}
          premiumAllowed={premiumAllowed}
        />
      </div>

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        data={data}
        template={template}
        config={config}
        content={content}
        slides={sequence ? deck : null}
        uploadSrc={uploadSrc}
        photosCount={resolved.photos.length}
      />
    </div>
  );
}
