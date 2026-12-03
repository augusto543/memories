"use client";

import { createClient } from "@/lib/supabase/client";
import { uploadWithProgress, UploadAbortedError } from "@/lib/capsules/upload";
import { MEDIA_CONFIG } from "./config";

export { uploadWithProgress, UploadAbortedError };

/** A conexão caiu no meio do envio: dá para continuar de onde parou. */
export class UploadInterruptedError extends Error {}

/**
 * Supabase Storage aceita envio retomável pelo protocolo TUS em
 * /storage/v1/upload/resumable, com blocos de exatamente 6 MB (o último pode
 * ser menor). Implementação mínima do protocolo, sem dependências:
 *
 *  POST  → cria o envio e devolve a URL (Location)
 *  HEAD  → informa quantos bytes o servidor já tem (Upload-Offset)
 *  PATCH → envia o próximo bloco a partir desse ponto
 *
 * A URL do envio é guardada no job (e no sessionStorage), então "tentar de
 * novo" continua do último bloco confirmado em vez de recomeçar.
 */
const CHUNK = 6 * 1024 * 1024;
const TUS = "1.0.0";

async function authHeaders() {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Sua sessão expirou. Entre novamente.");
  return {
    Authorization: `Bearer ${session.access_token}`,
    apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    "Tus-Resumable": TUS,
  };
}

const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
const storeKey = (bucket: string, path: string) => `tus:${bucket}:${path}`;

function remember(bucket: string, path: string, url: string | null) {
  try {
    if (url) sessionStorage.setItem(storeKey(bucket, path), url);
    else sessionStorage.removeItem(storeKey(bucket, path));
  } catch { /* sem armazenamento: só não retoma após recarregar */ }
}

function sendChunk(url: string, headers: Record<string, string>, offset: number, chunk: Blob,
  onProgress: (sent: number) => void, signal?: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PATCH", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.setRequestHeader("Upload-Offset", String(offset));
    xhr.setRequestHeader("Content-Type", "application/offset+octet-stream");
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status === 204 || xhr.status === 200) {
        resolve(Number(xhr.getResponseHeader("Upload-Offset") ?? offset + chunk.size));
      } else if (xhr.status === 409 || xhr.status === 412) {
        reject(new UploadInterruptedError("offset mismatch"));
      } else if (xhr.status === 413) {
        reject(new Error("Arquivo maior que o permitido."));
      } else if (xhr.status === 401 || xhr.status === 403) {
        reject(new Error("O envio foi recusado."));
      } else {
        reject(new UploadInterruptedError(`status ${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new UploadInterruptedError("network"));
    xhr.ontimeout = () => reject(new UploadInterruptedError("timeout"));
    xhr.onabort = () => reject(new UploadAbortedError("Envio cancelado."));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(chunk);
  });
}

async function createUpload(base: string, headers: Record<string, string>, opts: {
  bucket: string; path: string; size: number; contentType: string;
}): Promise<string> {
  const res = await fetch(`${base}/storage/v1/upload/resumable`, {
    method: "POST",
    headers: {
      ...headers,
      "Upload-Length": String(opts.size),
      "x-upsert": "false",
      "Upload-Metadata": [
        `bucketName ${b64(opts.bucket)}`,
        `objectName ${b64(opts.path)}`,
        `contentType ${b64(opts.contentType)}`,
        `cacheControl ${b64("3600")}`,
      ].join(","),
    },
  });
  if (res.status === 413) throw new Error("Arquivo maior que o permitido.");
  if (res.status === 409) throw new Error("Este arquivo já foi enviado.");
  if (!res.ok) throw new Error("O envio foi recusado.");
  const location = res.headers.get("Location");
  if (!location) throw new Error("O servidor não aceitou o envio retomável.");
  return new URL(location, base).toString();
}

async function serverOffset(url: string, headers: Record<string, string>): Promise<number | null> {
  try {
    const res = await fetch(url, { method: "HEAD", headers });
    if (!res.ok) return null;
    return Number(res.headers.get("Upload-Offset") ?? "0");
  } catch {
    return null;
  }
}

export async function uploadResumable(opts: {
  bucket: string;
  path: string;
  file: Blob;
  contentType: string;
  onProgress?: (fraction: number) => void;
  /** Chamado quando o envio continua de um ponto anterior. */
  onResumed?: (offset: number) => void;
  signal?: AbortSignal;
  /** Tentativas automáticas por bloco antes de declarar "interrompido". */
  retries?: number;
}): Promise<void> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
  const headers = await authHeaders();
  const size = opts.file.size;

  let url: string | null = null;
  try { url = sessionStorage.getItem(storeKey(opts.bucket, opts.path)); } catch { /* ignore */ }
  let offset = 0;
  if (url) {
    const known = await serverOffset(url, headers);
    if (known === null) url = null;
    else {
      offset = known;
      if (offset > 0) opts.onResumed?.(offset);
    }
  }
  if (!url) {
    url = await createUpload(base, headers, { bucket: opts.bucket, path: opts.path, size, contentType: opts.contentType });
    remember(opts.bucket, opts.path, url);
  }

  const retries = opts.retries ?? 3;
  let failures = 0;
  while (offset < size) {
    if (opts.signal?.aborted) throw new UploadAbortedError("Envio cancelado.");
    const chunk = opts.file.slice(offset, Math.min(offset + CHUNK, size));
    try {
      offset = await sendChunk(url, headers, offset, chunk,
        (sent) => opts.onProgress?.(Math.min(1, (offset + sent) / size)), opts.signal);
      failures = 0;
      opts.onProgress?.(offset / size);
    } catch (err) {
      if (!(err instanceof UploadInterruptedError)) throw err;
      failures++;
      if (failures > retries) throw new UploadInterruptedError("A conexão caiu. O envio pode continuar de onde parou.");
      await new Promise((r) => setTimeout(r, 1000 * 2 ** failures));
      const known = await serverOffset(url, headers);
      if (known !== null) {
        offset = known;
        opts.onResumed?.(offset);
      }
    }
  }
  remember(opts.bucket, opts.path, null);
  opts.onProgress?.(1);
}

/** Escolhe envio retomável para arquivos grandes; simples para os pequenos. */
export function uploadMedia(opts: Parameters<typeof uploadResumable>[0]): Promise<void> {
  if (opts.file.size > MEDIA_CONFIG.video.resumableAboveBytes) return uploadResumable(opts);
  return uploadWithProgress(opts);
}
