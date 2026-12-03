"use client";

import { createClient } from "@/lib/supabase/client";

export class UploadAbortedError extends Error {}

/**
 * Envia um arquivo direto ao Storage do Supabase com progresso. A permissão
 * é verificada pelo Storage (policy capsule_media_insert) com a sessão do
 * usuário; nada passa pelo servidor do app, o que permite vídeos maiores.
 */
export async function uploadWithProgress(opts: {
  bucket: string;
  path: string;
  file: Blob;
  contentType: string;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
  const url = `${base}/storage/v1/object/${opts.bucket}/${opts.path.split("/").map(encodeURIComponent).join("/")}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
    xhr.setRequestHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("Content-Type", opts.contentType);
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        opts.onProgress?.(1);
        resolve();
      } else {
        let message = "O envio foi recusado.";
        try {
          const body = JSON.parse(xhr.responseText) as { message?: string; error?: string };
          if (/size|large/i.test(body.message ?? "")) message = "Arquivo maior que o permitido.";
          else if (/mime|type/i.test(body.message ?? "")) message = "Formato de arquivo não permitido.";
        } catch { /* resposta não-JSON */ }
        reject(new Error(message));
      }
    };
    xhr.onerror = () => reject(new Error("A conexão caiu durante o envio. Tente de novo."));
    xhr.ontimeout = () => reject(new Error("O envio demorou demais. Tente de novo com uma conexão melhor."));
    xhr.onabort = () => reject(new UploadAbortedError("Envio cancelado."));
    opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(opts.file);
  });
}

/** Duração de um áudio/vídeo local (segundos), quando o navegador informa. */
export function readMediaDuration(file: Blob, kind: "audio" | "video"): Promise<number | null> {
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    const url = URL.createObjectURL(file);
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? Math.round(el.duration) : null);
    el.onerror = () => done(null);
    window.setTimeout(() => done(null), 5000);
    el.src = url;
  });
}
