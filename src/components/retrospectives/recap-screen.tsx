"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Award, CalendarDays, Camera, Check, Heart, ImagePlus, MapPin, MessageSquareQuote, NotebookPen,
  Plane, Sparkles, Star, WandSparkles,
} from "lucide-react";
import { trackEvent } from "@/actions/metrics";
import { formatDayShort } from "@/lib/format";
import { RECAP_KINDS, recapQueryString } from "@/lib/recap/periods";
import { defaultSelection, MAX_SELECTED_PHOTOS, selectionQuery } from "@/lib/recap/selection";
import type { Milestone, RecapData, RecapKind, RecapRequest, RecapSelection } from "@/lib/recap/types";

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function defaultsFor(kind: RecapKind, today: string, current: RecapRequest): RecapRequest {
  const year = Number(today.slice(0, 4));
  return {
    kind,
    year: current.year ?? year,
    month: current.month ?? Number(today.slice(5, 7)),
    date: current.date ?? today,
    from: current.from,
    to: current.to ?? today,
    n: current.n,
    place: current.place,
    id: kind === "memory" || kind === "milestone" ? current.kind === kind ? current.id : undefined : undefined,
  };
}

export function RecapScreen({ data, milestones, places, memoryOptions, today, startedOn }: {
  data: RecapData;
  milestones: Milestone[];
  places: string[];
  memoryOptions: { id: string; title: string; day: string }[];
  today: string;
  startedOn: string | null;
}) {
  const router = useRouter();
  const request = data.request;
  const [sel, setSel] = useState<RecapSelection>(() => defaultSelection(data));
  const key = recapQueryString(request);

  useEffect(() => { setSel(defaultSelection(data)); }, [data]);
  useEffect(() => {
    if (!data.empty) void trackEvent("recap_generated", { recap: request.kind });
  }, [key, data.empty, request.kind]);

  const cardHref = `/retrospectives/cards?${key}&${selectionQuery(sel)}`;
  const go = (r: RecapRequest) => router.push(`/retrospectives?${recapQueryString(r)}`);

  const togglePhoto = (id: string) => setSel((s) => {
    if (s.photoIds.includes(id)) return { ...s, photoIds: s.photoIds.filter((p) => p !== id) };
    if (s.photoIds.length >= MAX_SELECTED_PHOTOS) return s;
    return { ...s, photoIds: [...s.photoIds, id] };
  });

  const years = useMemo(() => {
    const first = Number((startedOn ?? memoryOptions.at(-1)?.day ?? today).slice(0, 4));
    const last = Number(today.slice(0, 4));
    return Array.from({ length: Math.max(1, last - first + 1) }, (_, i) => last - i);
  }, [startedOn, memoryOptions, today]);

  const anniversaryCount = startedOn ? Math.max(1, Number(today.slice(0, 4)) - Number(startedOn.slice(0, 4)) + 1) : 0;

  return (
    <div className="space-y-8 pb-6">
      <header className="space-y-2">
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Retrospectivas</p>
        <h1 className="font-display text-4xl md:text-5xl">{data.shared ? "Nossa história em capítulos" : "Sua história em capítulos"}</h1>
        <p className="text-sm text-muted-foreground max-w-prose">
          Resumos feitos só com o que vocês registraram. Nada é publicado: você escolhe o que entra em cada card antes de exportar.
        </p>
      </header>

      {/* Tipo de retrospectiva */}
      <nav aria-label="Tipo de retrospectiva" className="-mx-4 overflow-x-auto px-4">
        <ul className="flex gap-2 w-max">
          {RECAP_KINDS.map((k) => {
            const active = request.kind === k.kind;
            return (
              <li key={k.kind}>
                <button type="button" onClick={() => go(defaultsFor(k.kind, today, request))}
                  aria-pressed={active}
                  className={"rounded-full border px-4 py-2 text-sm transition whitespace-nowrap "
                    + (active ? "bg-foreground text-background border-foreground" : "bg-card hover:border-primary/40")}>
                  {k.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <PeriodControls request={request} years={years} places={places} memoryOptions={memoryOptions}
        anniversaryCount={anniversaryCount} onChange={go} />

      {data.empty ? (
        <EmptyRecap data={data} />
      ) : (
        <>
          <RecapHero data={data} />
          <Stats data={data} />
          <CardCta href={cardHref} label={data.label} />

          {data.photos.length > 0 && (
            <section aria-labelledby="recap-photos" className="space-y-3">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h2 id="recap-photos" className="font-display text-2xl">Fotos do card</h2>
                  <p className="text-xs text-muted-foreground">
                    Escolhemos {sel.photoIds.length ? "algumas" : "nenhuma"} automaticamente. Toque para trocar (até {MAX_SELECTED_PHOTOS}).
                  </p>
                </div>
                <span className="text-xs tabular-nums text-muted-foreground">{sel.photoIds.length}/{MAX_SELECTED_PHOTOS}</span>
              </div>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {data.photos.map((p) => {
                  const order = sel.photoIds.indexOf(p.id);
                  return (
                    <li key={p.id}>
                      <button type="button" onClick={() => togglePhoto(p.id)} aria-pressed={order >= 0}
                        aria-label={`${order >= 0 ? "Remover" : "Usar"} foto de ${p.dateTitle}`}
                        className={"relative block aspect-square w-full overflow-hidden rounded-2xl border-2 transition "
                          + (order >= 0 ? "border-primary" : "border-transparent opacity-80 hover:opacity-100")}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.src} alt="" loading="lazy" className="size-full object-cover" />
                        {order >= 0 && (
                          <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-primary text-[11px] font-medium text-primary-foreground">
                            {order + 1}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {data.memories.length > 0 && (
            <section aria-labelledby="recap-memories" className="space-y-3">
              <h2 id="recap-memories" className="font-display text-2xl">Momento em destaque</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.memories.map((m) => {
                  const on = sel.memoryId === m.id;
                  return (
                    <li key={m.id}>
                      <button type="button" aria-pressed={on}
                        onClick={() => setSel((s) => ({ ...s, memoryId: on ? null : m.id }))}
                        className={"flex w-full items-start gap-3 rounded-2xl border bg-card p-3 text-left transition "
                          + (on ? "border-primary ring-1 ring-primary/30" : "hover:border-primary/40")}>
                        <span className={"mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border "
                          + (on ? "bg-primary border-primary text-primary-foreground" : "")}>
                          {on && <Check className="size-3" />}
                        </span>
                        <span className="min-w-0 space-y-0.5">
                          <span className="block font-medium break-anywhere line-clamp-2">{m.title}</span>
                          <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                            <span>{formatDayShort(m.day, true)}</span>
                            {m.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{m.location}</span>}
                            {m.rating ? <span className="inline-flex items-center gap-1"><Star className="size-3" />{m.rating}</span> : null}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section aria-labelledby="recap-quotes" className="space-y-3">
            <h2 id="recap-quotes" className="font-display text-2xl">Frase do card</h2>
            {data.quotes.length ? (
              <ul className="grid gap-2">
                <li>
                  <button type="button" onClick={() => setSel((s) => ({ ...s, quoteId: null }))}
                    aria-pressed={!sel.quoteId}
                    className={"w-full rounded-2xl border px-4 py-2.5 text-left text-sm "
                      + (!sel.quoteId ? "border-primary" : "bg-card hover:border-primary/40")}>
                    Sem frase
                  </button>
                </li>
                {data.quotes.slice(0, 12).map((q) => {
                  const on = sel.quoteId === q.id;
                  return (
                    <li key={q.id}>
                      <button type="button" aria-pressed={on} onClick={() => setSel((s) => ({ ...s, quoteId: q.id }))}
                        className={"w-full rounded-2xl border bg-card p-4 text-left transition "
                          + (on ? "border-primary ring-1 ring-primary/30" : "hover:border-primary/40")}>
                        {/* Resumo: a frase completa vai para o card; aqui só o suficiente para escolher. */}
                        <p className="font-display text-lg leading-snug text-user line-clamp-4">“{q.text}”</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {q.authorName} · {q.source === "note" ? "notinha" : "lembrança"}
                          {!q.mine && " · compartilhamento autorizado"}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                Nenhuma frase disponível. Lembranças de outras pessoas só aparecem aqui quando a autora marca
                “Pode aparecer em cards” na própria lembrança.
              </p>
            )}
          </section>

          <Details data={data} />
          <CardCta href={cardHref} label={data.label} hint="Usa as fotos, o momento e a frase escolhidos acima." />
        </>
      )}

      {milestones.length > 0 && (
        <section aria-labelledby="recap-milestones" className="space-y-3">
          <h2 id="recap-milestones" className="font-display text-2xl">Marcos alcançados</h2>
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {milestones.map((m) => {
              const on = request.kind === "milestone" && request.id === m.id;
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => go({ kind: "milestone", id: m.id })}
                    className={"flex h-full w-full flex-col items-start gap-1 rounded-2xl border bg-card p-4 text-left transition "
                      + (on ? "border-primary" : "hover:border-primary/40")}>
                    <Award className="size-4 text-primary" />
                    <span className="font-display text-3xl leading-none">{m.big}<span className="ml-1 text-sm text-muted-foreground">{m.bigLabel}</span></span>
                    <span className="text-sm font-medium">{m.title}</span>
                    <span className="text-xs text-muted-foreground">{formatDayShort(m.day, true)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

    </div>
  );
}

/** Atalho para o editor, no fluxo da página (nunca fica sob o menu inferior). */
function CardCta({ href, label, hint }: { href: string; label: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 pl-4">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm"><span className="text-muted-foreground">Card de </span>{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Link href={href}
        className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground">
        <WandSparkles className="size-4" /> Criar card
      </Link>
    </div>
  );
}

function PeriodControls({ request, years, places, memoryOptions, anniversaryCount, onChange }: {
  request: RecapRequest;
  years: number[];
  places: string[];
  memoryOptions: { id: string; title: string; day: string }[];
  anniversaryCount: number;
  onChange: (r: RecapRequest) => void;
}) {
  // max-w-full: um <select> mede pela maior opção; títulos longos não podem alargar a tela.
  const select = "h-11 min-w-0 max-w-full rounded-xl border bg-background px-3 text-sm";
  const set = (patch: Partial<RecapRequest>) => onChange({ ...request, ...patch });
  const k = request.kind;
  if (k === "all" || k === "places" || k === "milestone") return null;
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-3 rounded-2xl border bg-card p-3 [&>label]:min-w-0 [&>label]:max-w-full">
      {(k === "month" || k === "year") && (
        <label className="space-y-1 text-xs text-muted-foreground">
          <span className="block">Ano</span>
          <select className={select} value={request.year} onChange={(e) => set({ year: Number(e.target.value) })}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      )}
      {k === "month" && (
        <label className="space-y-1 text-xs text-muted-foreground">
          <span className="block">Mês</span>
          <select className={select} value={request.month} onChange={(e) => set({ month: Number(e.target.value) })}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </label>
      )}
      {k === "week" && (
        <label className="space-y-1 text-xs text-muted-foreground">
          <span className="block">Qualquer dia da semana</span>
          <input type="date" className={select} value={request.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
        </label>
      )}
      {k === "custom" && (
        <>
          <label className="space-y-1 text-xs text-muted-foreground">
            <span className="block">De</span>
            <input type="date" className={select} value={request.from} onChange={(e) => e.target.value && set({ from: e.target.value })} />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            <span className="block">Até</span>
            <input type="date" className={select} value={request.to} onChange={(e) => e.target.value && set({ to: e.target.value })} />
          </label>
        </>
      )}
      {k === "anniversary" && (anniversaryCount ? (
        <label className="space-y-1 text-xs text-muted-foreground">
          <span className="block">Ano de relacionamento</span>
          <select className={select} value={request.n ?? Math.max(1, anniversaryCount - 1)} onChange={(e) => set({ n: Number(e.target.value) })}>
            {Array.from({ length: anniversaryCount }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}º ano</option>)}
          </select>
        </label>
      ) : (
        <p className="text-sm text-muted-foreground">
          Defina a data de início da história na <Link href="/home" className="text-primary underline">Home</Link> para ver retrospectivas de aniversário.
        </p>
      ))}
      {k === "trip" && (places.length ? (
        <label className="space-y-1 text-xs text-muted-foreground min-w-0 flex-1">
          <span className="block">Lugar</span>
          <select className={select + " w-full"} value={request.place ?? ""} onChange={(e) => set({ place: e.target.value || undefined })}>
            <option value="">Escolha um lugar</option>
            {places.map((p) => <option key={p} value={p}>{p.length > 60 ? p.slice(0, 57) + "…" : p}</option>)}
          </select>
        </label>
      ) : <p className="text-sm text-muted-foreground">Nenhuma memória com local registrado ainda.</p>)}
      {k === "memory" && (
        <label className="space-y-1 text-xs text-muted-foreground min-w-0 flex-1">
          <span className="block">Memória</span>
          <select className={select + " w-full"} value={request.id ?? ""} onChange={(e) => set({ id: e.target.value || undefined })}>
            <option value="">Escolha uma memória</option>
            {memoryOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title.length > 60 ? m.title.slice(0, 57) + "…" : m.title} · {formatDayShort(m.day, true)}
              </option>
            ))}
          </select>
        </label>
      )}
      {k === "dreams" && <p className="text-sm text-muted-foreground">Todos os sonhos marcados como realizados.</p>}
    </div>
  );
}

function RecapHero({ data }: { data: RecapData }) {
  const cover = data.photos[0];
  return (
    <section className="relative isolate overflow-hidden rounded-3xl border bg-card">
      {cover ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover.src} alt="" className="absolute inset-0 -z-20 size-full object-cover" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/40 to-black/10" />
        </>
      ) : (
        <div aria-hidden className="absolute inset-0 -z-20 bg-[radial-gradient(110%_90%_at_0%_0%,hsl(var(--primary)/0.22),transparent_60%)]" />
      )}
      <div className={"flex min-h-[15rem] flex-col justify-end gap-2 p-6 md:min-h-[20rem] md:p-8 " + (cover ? "text-white" : "")}>
        <p className={"text-[11px] uppercase tracking-[0.2em] " + (cover ? "text-white/75" : "text-primary")}>{data.kindLabel}</p>
        <h2 className="font-display text-4xl md:text-5xl leading-tight first-letter:uppercase break-anywhere">{data.label}</h2>
        <p className={"text-sm " + (cover ? "text-white/80" : "text-muted-foreground")}>
          {data.range ? `${formatDayShort(data.range.from, true)} – ${formatDayShort(data.range.to, true)}` : null}
          {data.range && data.together ? " · " : null}
          {data.together && `${data.together.text} ${data.shared ? "juntos" : "de história"}`}
        </p>
        {data.milestone && (
          <p className={"font-display text-6xl leading-none " + (cover ? "" : "text-primary")}>
            {data.milestone.big}<span className="ml-2 text-lg">{data.milestone.bigLabel}</span>
          </p>
        )}
      </div>
    </section>
  );
}

function Stats({ data }: { data: RecapData }) {
  const items = [
    { v: data.stats.encounters, l: data.stats.encounters === 1 ? "encontro" : "encontros", i: Heart },
    { v: data.stats.photos, l: "fotos", i: Camera },
    { v: data.stats.places, l: data.stats.places === 1 ? "lugar" : "lugares", i: MapPin },
    { v: data.stats.dreamsDone, l: data.stats.dreamsDone === 1 ? "sonho realizado" : "sonhos realizados", i: Sparkles },
    { v: data.stats.notes, l: "notinhas", i: NotebookPen },
  ].filter((s) => s.v > 0);
  if (!items.length) return null;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
      {items.map(({ v, l, i: Icon }) => (
        <li key={l} className="rounded-2xl border bg-card p-4">
          <Icon className="size-4 text-primary" aria-hidden />
          <p className="mt-2 font-display text-3xl tabular-nums">{v}</p>
          <p className="text-xs text-muted-foreground">{l}</p>
        </li>
      ))}
    </ul>
  );
}

function Details({ data }: { data: RecapData }) {
  if (!data.places.length && !data.dreams.length && !data.specialDates.length) return null;
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {data.places.length > 0 && (
        <section className="rounded-2xl border bg-card p-4 space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-medium"><Plane className="size-4 text-primary" /> Lugares</h3>
          <ul className="space-y-1 text-sm">
            {data.places.slice(0, 8).map((p) => (
              <li key={p.name} className="flex justify-between gap-2"><span className="truncate">{p.name}</span><span className="text-muted-foreground tabular-nums">{p.count}</span></li>
            ))}
          </ul>
        </section>
      )}
      {data.dreams.length > 0 && (
        <section className="rounded-2xl border bg-card p-4 space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-primary" /> Sonhos realizados</h3>
          <ul className="space-y-1 text-sm">
            {data.dreams.slice(0, 8).map((d) => (
              <li key={d.id} className="flex justify-between gap-2"><span className="truncate">{d.title}</span>{d.day && <span className="text-muted-foreground">{formatDayShort(d.day)}</span>}</li>
            ))}
          </ul>
        </section>
      )}
      {data.specialDates.length > 0 && (
        <section className="rounded-2xl border bg-card p-4 space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-medium"><CalendarDays className="size-4 text-primary" /> Datas especiais</h3>
          <ul className="space-y-1 text-sm">
            {data.specialDates.slice(0, 8).map((d) => (
              <li key={d.title + d.day} className="flex justify-between gap-2"><span className="truncate">{d.title}</span><span className="text-muted-foreground">{formatDayShort(d.day)}</span></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function EmptyRecap({ data }: { data: RecapData }) {
  const k = data.request.kind;
  const message =
    k === "dreams" ? "Nenhum sonho foi marcado como realizado ainda."
    : k === "places" ? "Ainda não há memórias com local registrado."
    : k === "trip" ? (data.request.place ? "Nenhuma memória registrada neste lugar." : "Escolha um lugar acima.")
    : k === "memory" ? (data.request.id ? "Essa memória não está disponível." : "Escolha uma memória acima.")
    : k === "milestone" ? "Esse marco ainda não foi alcançado."
    : k === "anniversary" && !data.range ? "Defina quando a história começou para ver este resumo."
    : `Ainda não há memórias em ${data.label}.`;
  return (
    <section className="rounded-3xl border border-dashed p-8 text-center space-y-3">
      <MessageSquareQuote className="mx-auto size-6 text-muted-foreground" aria-hidden />
      <p className="font-display text-2xl">{message}</p>
      <p className="text-sm text-muted-foreground max-w-md mx-auto">
        As retrospectivas usam apenas o que foi registrado — nunca preenchemos com exemplos. Experimente outro período ou registre uma nova memória.
      </p>
      <div className="flex flex-wrap justify-center gap-2 pt-1">
        <Link href="/dates/new" className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm text-primary-foreground">
          <ImagePlus className="size-4" /> Registrar memória
        </Link>
        <Link href="/retrospectives?kind=all" className="rounded-xl border px-4 py-2.5 text-sm">Ver toda a história</Link>
      </div>
    </section>
  );
}
