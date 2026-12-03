"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, Info, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { trackEvent } from "@/actions/metrics";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { buildCaption } from "@/lib/cards/content";
import { FORMATS } from "@/lib/cards/formats";
import { canvasToBlob, renderToCanvas } from "@/lib/cards/render-canvas";
import type { CardConfig, CardContent, CardTemplate, DeckSlide } from "@/lib/cards/types";
import type { RecapData } from "@/lib/recap/types";

type FileType = "image/png" | "image/jpeg";

function slugify(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "card";
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function ExportDialog({ open, onOpenChange, data, template, config, content, slides, uploadSrc, photosCount }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  data: RecapData;
  template: CardTemplate;
  config: CardConfig;
  content: CardContent;
  slides: DeckSlide[] | null;
  uploadSrc: string | null;
  photosCount: number;
}) {
  const [type, setType] = useState<FileType>("image/png");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<null | "save" | "share">(null);
  const [caption, setCaption] = useState("");
  const [copied, setCopied] = useState(false);
  const [canShareFiles, setCanShareFiles] = useState(false);
  // Arquivos gerados assim que a pessoa confirma: o navegador só abre o menu
  // de compartilhar logo após o toque, então a imagem precisa estar pronta.
  const [prepared, setPrepared] = useState<{ type: FileType; files: File[] } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const format = FORMATS[config.format];

  useEffect(() => {
    if (!open) return;
    setConfirmed(false);
    setCopied(false);
    setPrepared(null);
    setCaption(buildCaption(content));
    try {
      const probe = new File([new Blob(["x"], { type: "image/png" })], "x.png", { type: "image/png" });
      setCanShareFiles(typeof navigator.share === "function" && !!navigator.canShare?.({ files: [probe] }));
    } catch {
      setCanShareFiles(false);
    }
  }, [open, content]);

  const items = slides ?? [{ id: "card", label: "Card", content, durationMs: 0, transition: "fade" as const }];
  const ext = type === "image/png" ? "png" : "jpg";
  const base = `memories-${slugify(content.title)}-${config.format}`;

  async function makeFiles(): Promise<File[]> {
    const files: File[] = [];
    for (const [i, slide] of items.entries()) {
      const canvas = await renderToCanvas({ template, content: slide.content, config, uploadSrc });
      const blob = await canvasToBlob(canvas, type, 0.92);
      canvas.width = 0;
      canvas.height = 0;
      files.push(new File([blob], items.length > 1 ? `${base}-${i + 1}.${ext}` : `${base}.${ext}`, { type }));
    }
    return files;
  }

  useEffect(() => {
    if (!open || !confirmed) return;
    let cancelled = false;
    setPrepared(null);
    setPreparing(true);
    makeFiles()
      .then((files) => { if (!cancelled) setPrepared({ type, files }); })
      .catch((e) => { console.error("[cards/prepare]", e); if (!cancelled) toast.error("Não foi possível gerar a imagem."); })
      .finally(() => { if (!cancelled) setPreparing(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, confirmed, type]);

  const ready = async () => (prepared && prepared.type === type ? prepared.files : makeFiles());

  const props = { template: template.id, format: config.format, quality: ext, count: items.length, recap: data.request.kind };

  async function save() {
    setBusy("save");
    try {
      const files = await ready();
      for (const f of files) download(f, f.name);
      void trackEvent("card_exported", { ...props, method: "download" });
      toast.success(files.length > 1 ? `${files.length} imagens salvas.` : "Imagem salva.");
      onOpenChange(false);
    } catch (e) {
      console.error("[cards/export]", e);
      toast.error("Não foi possível gerar a imagem. Tente de novo ou use outro navegador.");
    } finally {
      setBusy(null);
    }
  }

  async function share() {
    setBusy("share");
    try {
      const files = await ready();
      void trackEvent("card_exported", { ...props, method: "share" });
      if (!navigator.canShare?.({ files })) {
        for (const f of files) download(f, f.name);
        toast.info("Este navegador não compartilha imagens direto. Salvamos o arquivo para você enviar pelo app.");
        return;
      }
      void trackEvent("share_triggered", { ...props, method: "native" });
      try {
        await navigator.share({ files, title: content.title });
        // O sistema confirmou o envio para algum app (não garante a publicação).
        void trackEvent("share_completed", { ...props, method: "native" });
        onOpenChange(false);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        for (const f of files) download(f, f.name);
        toast.info("O compartilhamento não abriu. Salvamos a imagem para você enviar pelo app.");
      }
    } catch (e) {
      console.error("[cards/share]", e);
      toast.error("Não foi possível gerar a imagem.");
    } finally {
      setBusy(null);
    }
  }

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      void trackEvent("caption_copied", { template: template.id });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
  }

  const included: string[] = [
    content.title && `Título: “${content.title}”`,
    content.subtitle && `Subtítulo: “${content.subtitle}”`,
    content.names ? `Nomes: ${content.names}` : "Sem nomes",
    content.dateText && `Datas: ${content.dateText}`,
    content.togetherText && `Tempo juntos: ${content.togetherText}`,
    content.stats.length ? `Números: ${content.stats.map((s) => `${s.value} ${s.label}`).join(", ")}` : "Sem números",
    content.places.length && template.id !== "typographic" ? `Lugares: ${content.places.join(", ")}` : "",
    content.quote ? `Frase: “${content.quote.text.slice(0, 80)}${content.quote.text.length > 80 ? "…" : ""}”${content.quote.author ? ` (${content.quote.author})` : ""}` : "Sem frase",
    template.photoSlots || config.background.mode === "photo" ? `${photosCount} foto(s) selecionada(s)` : "Sem fotos",
    config.background.mode === "upload" ? "Imagem de fundo enviada por você" : "",
    content.brand ? "Assinatura Memories" : "Sem assinatura",
  ].filter(Boolean) as string[];

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Exportar {items.length > 1 ? `${items.length} cards` : "card"}</DialogTitle>
          <DialogDescription>
            {format.label} · {format.width}×{format.height}. Confira exatamente o que vai na imagem antes de salvar ou compartilhar.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <ul className="space-y-1 rounded-xl border bg-muted/40 p-3 text-xs">
            {included.map((line) => <li key={line} className="break-words">• {line}</li>)}
          </ul>

          <fieldset className="flex gap-2">
            <legend className="sr-only">Tipo de arquivo</legend>
            {(["image/png", "image/jpeg"] as const).map((t) => (
              <label key={t} className={"flex-1 cursor-pointer rounded-xl border p-2.5 text-center text-xs " + (type === t ? "border-primary bg-primary/5" : "")}>
                <input type="radio" name="filetype" className="sr-only" checked={type === t} onChange={() => setType(t)} />
                <span className="block text-sm font-medium">{t === "image/png" ? "PNG" : "JPEG"}</span>
                {t === "image/png" ? "máxima qualidade" : "arquivo menor"}
              </label>
            ))}
          </fieldset>

          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5 size-4" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>Revisei o conteúdo e quero gerar esta imagem. Nada é publicado automaticamente: o envio só acontece pelo app que eu escolher.</span>
          </label>

          {preparing && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Preparando a imagem em alta resolução…</p>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">Legenda sugerida</span>
              <button type="button" onClick={copyCaption} className="inline-flex items-center gap-1 text-xs text-primary">
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copiada" : "Copiar legenda"}
              </button>
            </div>
            <textarea className="w-full rounded-xl border bg-background p-2.5 text-xs" rows={3} maxLength={600}
              value={caption} onChange={(e) => setCaption(e.target.value)} />
          </div>

          <p className="flex gap-2 rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span>
              Instagram e WhatsApp não permitem que sites publiquem direto nos Stories ou no Status.
              {canShareFiles
                ? " “Compartilhar” abre o menu do seu aparelho, onde você escolhe o app — lá você confirma a publicação."
                : " Neste navegador, salve a imagem e envie pelo app (no celular, o menu de compartilhar costuma estar disponível)."}
              {items.length > 1 && " Sequências viram várias imagens, prontas para um carrossel."}
            </span>
          </p>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <button type="button" disabled={!confirmed || !!busy} onClick={save}
            className="inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm disabled:opacity-50">
            {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Salvar imagem
          </button>
          {canShareFiles && (
            <button type="button" disabled={!confirmed || !!busy || preparing} onClick={share}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm text-primary-foreground disabled:opacity-50">
              {busy === "share" ? <Loader2 className="size-4 animate-spin" /> : <Share2 className="size-4" />} Compartilhar
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
