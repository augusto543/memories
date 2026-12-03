"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const CLAMP: Record<number, string> = {
  2: "line-clamp-2",
  3: "line-clamp-3",
  4: "line-clamp-4",
  5: "line-clamp-5",
  6: "line-clamp-6",
};

/**
 * Texto escrito por pessoas (notas, relatos, respostas, descrições).
 *
 * - Preserva parágrafos e quebras de linha.
 * - Quebra palavras enormes e URLs sem espaço (`.text-user`), sem nunca
 *   alargar o container.
 * - Com `lines`, mostra um resumo e o botão "Ler mais" só quando o texto
 *   realmente passa do limite. Sem `lines`, mostra tudo (telas de detalhe).
 */
export function ExpandableText({
  text,
  lines,
  className,
  as: Tag = "p",
}: {
  text: string;
  lines?: 2 | 3 | 4 | 5 | 6;
  className?: string;
  as?: "p" | "div" | "blockquote";
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !lines || open) return;
    const check = () => setOverflows(el.scrollHeight - el.clientHeight > 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, lines, open]);

  return (
    <div className="min-w-0">
      <Tag
        ref={ref as never}
        className={cn("text-user", lines && !open && CLAMP[lines], className)}
      >
        {text}
      </Tag>
      {lines && (overflows || open) && (
        <button
          type="button"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v); }}
          aria-expanded={open}
          className="mt-1 -ml-1 inline-flex min-h-9 items-center rounded-lg px-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {open ? "Mostrar menos" : "Ler mais"}
        </button>
      )}
    </div>
  );
}
