"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Crown, ImageUp, Loader2, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteCardPreset, saveCardPreset, type CardPresetItem } from "@/actions/cards";
import { trackEvent } from "@/actions/metrics";
import { configFromPreset, presetFromConfig } from "@/lib/cards/content";
import { CARD_FONTS } from "@/lib/cards/fonts";
import { FORMAT_LIST } from "@/lib/cards/formats";
import { renderThumbnail } from "@/lib/cards/render-canvas";
import { TEMPLATE_IDS, TEMPLATES } from "@/lib/cards/templates";
import type { BackgroundMode, CardConfig, CardContent, FontId } from "@/lib/cards/types";
import { MAX_SELECTED_PHOTOS } from "@/lib/recap/selection";
import type { RecapData, RecapSelection } from "@/lib/recap/types";

type Tab = "model" | "photos" | "background" | "text" | "privacy" | "styles";
const TABS: { id: Tab; label: string }[] = [
  { id: "model", label: "Modelo" },
  { id: "photos", label: "Fotos" },
  { id: "background", label: "Fundo" },
  { id: "text", label: "Textos" },
  { id: "privacy", label: "O que aparece" },
  { id: "styles", label: "Estilos salvos" },
];

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export function CardControls({
  data, config, setConfig, content, selection, setSelection, uploadSrc, setUploadSrc, presets: initialPresets, premiumAllowed,
}: {
  data: RecapData;
  config: CardConfig;
  setConfig: (u: (c: CardConfig) => CardConfig) => void;
  content: CardContent;
  selection: RecapSelection;
  setSelection: (u: (s: RecapSelection) => RecapSelection) => void;
  uploadSrc: string | null;
  setUploadSrc: (src: string | null) => void;
  presets: CardPresetItem[];
  premiumAllowed: boolean;
}) {
  const [tab, setTab] = useState<Tab>("model");
  const set = <K extends keyof CardConfig>(key: K, value: CardConfig[K]) => setConfig((c) => ({ ...c, [key]: value }));

  return (
    <div className="space-y-4 min-w-0">
      <div role="tablist" aria-label="Personalização" className="-mx-1 flex snap-x gap-1 overflow-x-auto px-1 pb-1">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={"min-h-10 shrink-0 snap-start whitespace-nowrap rounded-full px-3.5 text-sm transition "
              + (tab === t.id ? "bg-foreground text-background" : "border bg-card hover:border-primary/40")}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="rounded-2xl border bg-card p-4 space-y-5">
        {tab === "model" && (
          <>
            <Field label="Formato">
              <div className="grid grid-cols-3 gap-2">
                {FORMAT_LIST.map((f) => (
                  <button key={f.id} type="button" onClick={() => set("format", f.id)} aria-pressed={config.format === f.id}
                    className={"rounded-xl border p-2.5 text-left transition " + (config.format === f.id ? "border-primary bg-primary/5" : "hover:border-primary/40")}>
                    <span className="block text-sm font-medium">{f.label}</span>
                    <span className="block text-[11px] text-muted-foreground">{f.hint}</span>
                  </button>
                ))}
              </div>
            </Field>
            <TemplateGrid config={config} setConfig={setConfig} content={content} uploadSrc={uploadSrc} premiumAllowed={premiumAllowed} />
          </>
        )}

        {tab === "photos" && (
          <>
            {data.photos.length ? (
              <Field label={`Fotos do card (${selection.photoIds.length}/${MAX_SELECTED_PHOTOS})`}
                hint="A ordem dos toques define a ordem no card. Só aparecem fotos liberadas para cards por quem as enviou.">
                <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {data.photos.map((p) => {
                    const order = selection.photoIds.indexOf(p.id);
                    return (
                      <li key={p.id}>
                        <button type="button" aria-pressed={order >= 0} aria-label={`${order >= 0 ? "Remover" : "Usar"} foto de ${p.dateTitle}`}
                          onClick={() => setSelection((s) => order >= 0
                            ? { ...s, photoIds: s.photoIds.filter((id) => id !== p.id) }
                            : s.photoIds.length >= MAX_SELECTED_PHOTOS ? s : { ...s, photoIds: [...s.photoIds, p.id] })}
                          className={"relative block aspect-square w-full overflow-hidden rounded-xl border-2 " + (order >= 0 ? "border-primary" : "border-transparent opacity-70")}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.src} alt="" loading="lazy" className="size-full object-cover" />
                          {order >= 0 && <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground">{order + 1}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Field>
            ) : (
              <p className="text-sm text-muted-foreground">Não há fotos disponíveis para cards neste período.</p>
            )}
            <Field label="Enquadramento da foto principal" hint="Aproxime e posicione a primeira foto (ou a foto de fundo).">
              <Slider label="Zoom" min={1} max={3} step={0.05} value={config.photoFrame.zoom}
                onChange={(v) => set("photoFrame", { ...config.photoFrame, zoom: v })} format={(v) => `${v.toFixed(2)}×`} />
              <Slider label="Horizontal" min={-1} max={1} step={0.02} value={config.photoFrame.x}
                onChange={(v) => set("photoFrame", { ...config.photoFrame, x: v })} format={(v) => (v < -0.05 ? "esquerda" : v > 0.05 ? "direita" : "centro")} />
              <Slider label="Vertical" min={-1} max={1} step={0.02} value={config.photoFrame.y}
                onChange={(v) => set("photoFrame", { ...config.photoFrame, y: v })} format={(v) => (v < -0.05 ? "topo" : v > 0.05 ? "base" : "centro")} />
              <button type="button" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => set("photoFrame", { zoom: 1, x: 0, y: 0 })}>
                <RotateCcw className="size-3" /> Centralizar
              </button>
            </Field>
          </>
        )}

        {tab === "background" && (
          <BackgroundPanel config={config} setConfig={setConfig} hasPhotos={selection.photoIds.length > 0}
            uploadSrc={uploadSrc} setUploadSrc={setUploadSrc} />
        )}

        {tab === "text" && (
          <>
            <TextField label="Chamada" value={config.texts.eyebrow} placeholder={content.eyebrow} max={60}
              onChange={(v) => setConfig((c) => ({ ...c, texts: { ...c.texts, eyebrow: v } }))} />
            <TextField label="Título" value={config.texts.title} placeholder={content.title} max={90}
              onChange={(v) => setConfig((c) => ({ ...c, texts: { ...c.texts, title: v } }))} />
            <TextField label="Subtítulo" value={config.texts.subtitle} placeholder={content.subtitle || "Opcional"} max={120}
              onChange={(v) => setConfig((c) => ({ ...c, texts: { ...c.texts, subtitle: v } }))} />
            <Field label="Frase" hint="Escolha uma frase registrada ou escreva a sua.">
              <select className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm"
                value={config.texts.phrase !== undefined ? "__custom" : selection.quoteId ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "__custom") setConfig((c) => ({ ...c, texts: { ...c.texts, phrase: content.quote?.text ?? "" } }));
                  else {
                    setConfig((c) => ({ ...c, texts: { ...c.texts, phrase: undefined } }));
                    setSelection((s) => ({ ...s, quoteId: v || null }));
                  }
                }}>
                <option value="">Sem frase</option>
                {data.quotes.map((q) => (
                  <option key={q.id} value={q.id}>{q.authorName}: {q.text.slice(0, 70)}{q.text.length > 70 ? "…" : ""}</option>
                ))}
                <option value="__custom">Escrever minha frase…</option>
              </select>
              {config.texts.phrase !== undefined && (
                <textarea className="mt-2 w-full rounded-xl border bg-background p-3 text-sm" rows={3} maxLength={220}
                  value={config.texts.phrase} onChange={(e) => setConfig((c) => ({ ...c, texts: { ...c.texts, phrase: e.target.value } }))} />
              )}
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <FontSelect label="Fonte dos títulos" value={config.fontDisplay} onChange={(v) => set("fontDisplay", v)} />
              <FontSelect label="Fonte dos textos" value={config.fontBody} onChange={(v) => set("fontBody", v)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cor do texto" hint="Automática escolhe o contraste pelo fundo.">
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={config.textColor === "auto"}
                      onChange={(e) => set("textColor", e.target.checked ? "auto" : "#ffffff")} /> Automática
                  </label>
                  {config.textColor !== "auto" && (
                    <input type="color" aria-label="Cor do texto" value={config.textColor} onChange={(e) => set("textColor", e.target.value)} className="h-9 w-12 rounded border" />
                  )}
                </div>
              </Field>
              <Field label="Cor de destaque">
                <div className="flex items-center gap-2">
                  <input type="color" aria-label="Cor de destaque" value={config.accentColor ?? "#c9a27e"} onChange={(e) => set("accentColor", e.target.value)} className="h-9 w-12 rounded border" />
                  {config.accentColor && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => set("accentColor", null)}>Padrão do modelo</button>}
                </div>
              </Field>
            </div>
            <button type="button" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setConfig((c) => ({ ...c, texts: {}, fontDisplay: null, fontBody: null, textColor: "auto", accentColor: null }))}>
              <RotateCcw className="size-3" /> Restaurar textos e fontes
            </button>
          </>
        )}

        {tab === "privacy" && (
          <>
            <p className="text-xs text-muted-foreground">
              Nada é publicado automaticamente. Desligue o que não quer que apareça na imagem. Lembranças de outras pessoas,
              contribuições secretas de cápsulas e conteúdos privados nunca entram nos cards sem autorização.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {([
                ["names", "Nomes"],
                ["stats", "Números (encontros, fotos…)"],
                ["quote", "Frase"],
                ["dates", "Datas"],
                ["together", "Tempo juntos"],
                ["places", "Nomes de lugares"],
                ["brand", "Assinatura Memories"],
              ] as const).map(([key, label]) => (
                <Toggle key={key} label={label} checked={config.show[key]}
                  onChange={(v) => setConfig((c) => ({ ...c, show: { ...c.show, [key]: v } }))} />
              ))}
            </div>
            {config.show.brand && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Posição da assinatura">
                  <select className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm" value={config.brand.position}
                    onChange={(e) => set("brand", { ...config.brand, position: e.target.value as "top" | "bottom" })}>
                    <option value="bottom">Embaixo</option>
                    <option value="top">Em cima</option>
                  </select>
                </Field>
                <Field label="Assinatura">
                  <select className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm" value={config.brand.style}
                    onChange={(e) => set("brand", { ...config.brand, style: e.target.value as "name" | "name-url" })}>
                    <option value="name">Só o nome</option>
                    <option value="name-url">Nome e endereço</option>
                  </select>
                </Field>
              </div>
            )}
          </>
        )}

        {tab === "styles" && <PresetsPanel config={config} setConfig={setConfig} initial={initialPresets} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function TemplateGrid({ config, setConfig, content, uploadSrc, premiumAllowed }: {
  config: CardConfig; setConfig: (u: (c: CardConfig) => CardConfig) => void; content: CardContent;
  uploadSrc: string | null; premiumAllowed: boolean;
}) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const key = JSON.stringify([content, config.format, config.show, config.texts, config.background.mode, uploadSrc]);
  const lastKey = useRef("");

  // Miniaturas reais (mesmo conteúdo em cada modelo), geradas uma por vez.
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    let cancelled = false;
    const timer = setTimeout(async () => {
      for (const t of TEMPLATES) {
        if (cancelled) return;
        try {
          const url = await renderThumbnail({
            template: t, content, uploadSrc,
            config: { ...config, templateId: t.id, fontDisplay: null, fontBody: null, accentColor: null, textColor: "auto" },
          });
          if (!cancelled) setThumbs((m) => ({ ...m, [t.id]: url }));
        } catch { /* miniatura é opcional */ }
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); lastKey.current = ""; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <Field label="Modelo" hint="As miniaturas usam seus dados reais — toque para trocar o estilo.">
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
        {TEMPLATES.map((t) => {
          const locked = t.tier === "premium" && !premiumAllowed;
          const on = config.templateId === t.id;
          return (
            <li key={t.id}>
              <button type="button" disabled={locked} aria-pressed={on}
                onClick={() => setConfig((c) => ({ ...c, templateId: t.id }))}
                className={"group w-full space-y-1 rounded-xl border p-1.5 text-left transition disabled:opacity-50 "
                  + (on ? "border-primary ring-1 ring-primary/30" : "hover:border-primary/40")}>
                <span className="relative block overflow-hidden rounded-lg bg-muted" style={{ aspectRatio: config.format === "story" ? "9 / 16" : config.format === "portrait" ? "4 / 5" : "1 / 1" }}>
                  {thumbs[t.id]
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={thumbs[t.id]} alt="" className="size-full object-cover" />
                    : <span className="absolute inset-0 grid place-items-center"><Loader2 className="size-4 animate-spin text-muted-foreground" /></span>}
                  {t.tier === "premium" && (
                    <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[9px] text-white">
                      <Crown className="size-2.5" /> Premium
                    </span>
                  )}
                </span>
                <span className="block truncate px-0.5 text-xs font-medium">{t.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] text-muted-foreground">{TEMPLATES.find((t) => t.id === config.templateId)?.description}</p>
    </Field>
  );
}

function BackgroundPanel({ config, setConfig, hasPhotos, uploadSrc, setUploadSrc }: {
  config: CardConfig; setConfig: (u: (c: CardConfig) => CardConfig) => void; hasPhotos: boolean;
  uploadSrc: string | null; setUploadSrc: (s: string | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const bg = config.background;
  const setBg = (patch: Partial<CardConfig["background"]>) => setConfig((c) => ({ ...c, background: { ...c.background, ...patch } }));
  const modes: { id: BackgroundMode; label: string; disabled?: boolean }[] = [
    { id: "template", label: "Do modelo" },
    { id: "solid", label: "Cor" },
    { id: "gradient", label: "Degradê" },
    { id: "photo", label: "Foto", disabled: !hasPhotos },
    { id: "upload", label: "Imagem própria" },
  ];

  function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Escolha uma imagem."); return; }
    if (file.size > MAX_UPLOAD_BYTES) { toast.error("Imagem muito grande (máximo 15 MB)."); return; }
    setUploadSrc(URL.createObjectURL(file));
    setBg({ mode: "upload" });
  }

  return (
    <>
      <Field label="Fundo">
        <div className="flex flex-wrap gap-2">
          {modes.map((m) => (
            <button key={m.id} type="button" disabled={m.disabled} aria-pressed={bg.mode === m.id}
              onClick={() => (m.id === "upload" && !uploadSrc ? fileRef.current?.click() : setBg({ mode: m.id }))}
              className={"rounded-full border px-3 py-1.5 text-sm disabled:opacity-40 " + (bg.mode === m.id ? "border-primary bg-primary/10" : "")}>
              {m.label}
            </button>
          ))}
        </div>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      </Field>
      {(bg.mode === "solid" || bg.mode === "gradient") && (
        <div className="flex flex-wrap items-end gap-4">
          <label className="space-y-1 text-xs text-muted-foreground">
            <span className="block">{bg.mode === "gradient" ? "Cor inicial" : "Cor"}</span>
            <input type="color" value={bg.color} onChange={(e) => setBg({ color: e.target.value })} className="h-10 w-14 rounded border" />
          </label>
          {bg.mode === "gradient" && (
            <>
              <label className="space-y-1 text-xs text-muted-foreground">
                <span className="block">Cor final</span>
                <input type="color" value={bg.color2} onChange={(e) => setBg({ color2: e.target.value })} className="h-10 w-14 rounded border" />
              </label>
              <div className="min-w-40 flex-1">
                <Slider label="Direção" min={0} max={360} step={5} value={bg.angle} onChange={(v) => setBg({ angle: v })} format={(v) => `${v}°`} />
              </div>
            </>
          )}
          <div className="flex flex-wrap gap-1.5">
            {[["#1f1a17", "#6b4f3f"], ["#f4efe6", "#e2d6c4"], ["#0f172a", "#334155"], ["#2a1520", "#7a3b4f"], ["#12312b", "#4b7a6a"], ["#f7e7d3", "#e7b8a0"]].map(([a, b]) => (
              <button key={a} type="button" aria-label={`Combinação ${a} e ${b}`} onClick={() => setBg({ color: a, color2: b })}
                className="touch-target size-9 rounded-full border" style={{ background: bg.mode === "gradient" ? `linear-gradient(135deg, ${a}, ${b})` : a }} />
            ))}
          </div>
        </div>
      )}
      {bg.mode === "upload" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2">
            <ImageUp className="size-4" /> Trocar imagem
          </button>
          <span className="text-xs text-muted-foreground">A imagem fica só no seu aparelho; não é enviada ao servidor.</span>
        </div>
      )}
      {(bg.mode === "photo" || bg.mode === "upload" || config.templateId === "modern" || config.templateId === "cinematic") && (
        <Field label="Ajustes da foto de fundo">
          <Slider label="Desfoque" min={0} max={40} step={1} value={config.blur} onChange={(v) => setConfig((c) => ({ ...c, blur: v }))} format={(v) => `${v}`} />
          <Slider label="Escurecer" min={0} max={0.8} step={0.02} value={config.dim} onChange={(v) => setConfig((c) => ({ ...c, dim: v }))} format={(v) => `${Math.round(v * 100)}%`} />
        </Field>
      )}
    </>
  );
}

function PresetsPanel({ config, setConfig, initial }: {
  config: CardConfig; setConfig: (u: (c: CardConfig) => CardConfig) => void; initial: CardPresetItem[];
}) {
  const [presets, setPresets] = useState(initial);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();

  function save() {
    start(async () => {
      const res = await saveCardPreset({ name, templateId: config.templateId, config: presetFromConfig(config) as unknown as Record<string, unknown> });
      if (!res.ok) { toast.error(res.error); return; }
      setPresets((p) => [res.data, ...p]);
      setName("");
      toast.success("Estilo salvo.");
      void trackEvent("card_preset_saved", { template: config.templateId });
    });
  }

  function remove(id: string) {
    start(async () => {
      const res = await deleteCardPreset(id);
      if (!res.ok) { toast.error(res.error); return; }
      setPresets((p) => p.filter((x) => x.id !== id));
    });
  }

  return (
    <>
      <Field label="Salvar o estilo atual" hint="Guarda modelo, formato, cores, fontes e o que aparece. Não guarda fotos nem textos.">
        <div className="flex gap-2">
          <input className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2.5 text-sm" maxLength={60}
            placeholder="Ex.: Stories escuros" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" disabled={pending || !name.trim()} onClick={save}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm text-primary-foreground disabled:opacity-50">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Salvar
          </button>
        </div>
      </Field>
      {presets.length ? (
        <ul className="divide-y rounded-xl border">
          {presets.map((p) => (
            <li key={p.id} className="flex items-center gap-2 p-2.5">
              <button type="button" className="min-w-0 flex-1 text-left"
                onClick={() => { setConfig((c) => configFromPreset(p.config, TEMPLATE_IDS, c)); toast.success(`Estilo “${p.name}” aplicado.`); }}>
                <span className="block truncate text-sm font-medium">{p.name}</span>
                <span className="block text-xs text-muted-foreground">{TEMPLATES.find((t) => t.id === p.templateId)?.name ?? p.templateId}</span>
              </button>
              <button type="button" aria-label={`Apagar estilo ${p.name}`} disabled={pending} onClick={() => remove(p.id)}
                className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:text-destructive">
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum estilo salvo ainda.</p>
      )}
    </>
  );
}

// --- Controles básicos ------------------------------------------------------

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Slider({ label, min, max, step, value, onChange, format }: {
  label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; format: (v: number) => string;
}) {
  return (
    <label className="block space-y-1">
      <span className="flex justify-between text-xs text-muted-foreground"><span>{label}</span><span className="tabular-nums">{format(value)}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[hsl(var(--primary))]" />
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[hsl(var(--primary))]" />
    </label>
  );
}

function TextField({ label, value, placeholder, max, onChange }: {
  label: string; value: string | undefined; placeholder: string; max: number; onChange: (v: string | undefined) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="flex justify-between text-sm font-medium">
        {label}
        {value !== undefined && (
          <button type="button" className="text-xs font-normal text-muted-foreground underline" onClick={() => onChange(undefined)}>automático</button>
        )}
      </span>
      <input className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm" maxLength={max}
        value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function FontSelect({ label, value, onChange }: { label: string; value: FontId | null; onChange: (v: FontId | null) => void }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      <select className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm" value={value ?? ""}
        onChange={(e) => onChange((e.target.value || null) as FontId | null)}>
        <option value="">Padrão do modelo</option>
        {CARD_FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select>
    </label>
  );
}
