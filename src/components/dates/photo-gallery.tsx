"use client";

import * as React from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";

export function PhotoGallery({ urls }: { urls: string[] }) {
  const [open, setOpen] = React.useState<number | null>(null);

  if (urls.length === 0) return null;

  return (
    <>
      <div
        className={cn(
          "grid gap-2",
          urls.length === 1 && "grid-cols-1",
          urls.length === 2 && "grid-cols-2",
          urls.length >= 3 && "grid-cols-2 sm:grid-cols-3",
        )}
      >
        {urls.map((url, i) =>
          url ? (
            <button
              key={i}
              type="button"
              onClick={() => setOpen(i)}
              className={cn(
                "relative overflow-hidden rounded-xl bg-muted",
                urls.length === 1 ? "aspect-[16/10]" : "aspect-square",
              )}
            >
              <Image
                src={url}
                alt={`Foto ${i + 1}`}
                fill
                sizes="(max-width: 768px) 50vw, 33vw"
                unoptimized
                className="object-cover transition-transform hover:scale-[1.02]"
              />
            </button>
          ) : null,
        )}
      </div>

      {open !== null && (
        <Lightbox
          urls={urls}
          index={open}
          onClose={() => setOpen(null)}
          onChange={(i) => setOpen(i)}
        />
      )}
    </>
  );
}

function Lightbox({
  urls,
  index,
  onClose,
  onChange,
}: {
  urls: string[];
  index: number;
  onClose: () => void;
  onChange: (i: number) => void;
}) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const touch = React.useRef<{ x: number; y: number } | null>(null);
  const hasPrev = index > 0;
  const hasNext = index < urls.length - 1;

  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && index > 0) onChange(index - 1);
      if (e.key === "ArrowRight" && index < urls.length - 1)
        onChange(index + 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, urls.length, onClose, onChange]);

  // Foco no fechar, rolagem da página travada e foco devolvido ao sair.
  React.useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  // Deslizar para os lados troca a foto; para baixo fecha.
  function onTouchEnd(e: React.TouchEvent) {
    const start = touch.current;
    touch.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0 && hasNext) onChange(index + 1);
      if (dx > 0 && hasPrev) onChange(index - 1);
    } else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) {
      onClose();
    }
  }

  const navButton =
    "absolute top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:grid";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Foto ${index + 1} de ${urls.length}`}
      className="fixed inset-0 z-50 flex touch-pan-y touch-pinch-zoom items-center justify-center bg-black/95 backdrop-blur-sm"
      onClick={onClose}
      onTouchStart={(e) => {
        const t = e.touches[0];
        touch.current = t ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={onTouchEnd}
    >
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-safe pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <span className="text-sm tabular-nums text-white/80" aria-live="polite">
          {urls.length > 1 ? `${index + 1} / ${urls.length}` : ""}
        </span>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="grid size-11 place-items-center rounded-full bg-white/10 hover:bg-white/20"
          aria-label="Fechar"
        >
          <X className="size-5" />
        </button>
      </div>

      {hasPrev && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange(index - 1);
          }}
          className={cn(navButton, "left-4")}
          aria-label="Anterior"
        >
          <ChevronLeft className="size-5" />
        </button>
      )}
      {hasNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange(index + 1);
          }}
          className={cn(navButton, "right-4")}
          aria-label="Próxima"
        >
          <ChevronRight className="size-5" />
        </button>
      )}

      <div
        className="relative h-[calc(100dvh-8rem)] w-full max-w-5xl sm:w-[85vw]"
        onClick={(e) => e.stopPropagation()}
      >
        <Image
          src={urls[index]!}
          alt={`Foto ${index + 1}`}
          fill
          sizes="(max-width: 640px) 100vw, 85vw"
          unoptimized
          className="object-contain"
          priority
        />
      </div>

      {urls.length > 1 && (
        <p className="absolute inset-x-0 bottom-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-xs text-white/60 sm:hidden">
          Deslize para ver as outras fotos
        </p>
      )}
    </div>
  );
}
