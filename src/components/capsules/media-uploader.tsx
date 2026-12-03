"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Film, ImagePlus, Loader2, Mic, RotateCcw, Square, X } from "lucide-react";
import { toast } from "sonner";
import { addCapsuleItem, discardCapsuleUpload, prepareCapsuleUpload } from "@/actions/capsules";
import { trackEvent } from "@/actions/metrics";
import { readMediaDuration } from "@/lib/capsules/upload";
import { formatBytes, kindForMime } from "@/lib/capsules/model";
import { MEDIA_CONFIG, PHOTO_ACCEPT } from "@/lib/media/config";
import { processPhoto, videoPoster } from "@/lib/media/image-pipeline";
import {
  uploadMedia, uploadWithProgress, UploadAbortedError, UploadInterruptedError,
} from "@/lib/media/upload";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

/**
 * Estados do envio, na linguagem da tela:
 * queued = aguardando envio · preparing = preparando · uploading = enviando ·
 * interrupted = upload interrompido (dá para continuar) · saving = guardando ·
 * done = disponível · error = falha · canceled = cancelado.
 * (Vídeos são guardados como enviados: não existe etapa de processamento no
 * servidor nesta versão — ver docs/media-storage-rollout.md.)
 */
type JobState = "queued" | "preparing" | "uploading" | "interrupted" | "saving" | "done" | "error" | "canceled";

interface PreparedUpload {
  bucket: string;
  path: string;
  thumbPath: string | null;
  reservationId: string | null;
  file: Blob;
  type: string;
  duration: number | null;
  thumb: Blob | null;
  /** Arquivo principal já está inteiro no Storage. */
  uploaded: boolean;
}

interface Job {
  key: string;
  file: File;
  kind: "photo" | "video" | "audio";
  progress: number;
  state: JobState;
  error?: string;
  preview?: string;
  controller?: AbortController;
  prepared?: PreparedUpload;
}

const STATE_LABEL: Record<JobState, string> = {
  queued: "Aguardando envio",
  preparing: "Preparando…",
  uploading: "Enviando",
  interrupted: "Upload interrompido",
  saving: "Guardando…",
  done: "Disponível na cápsula",
  error: "Falha",
  canceled: "Cancelado",
};

/* Fila: no máximo N envios ao mesmo tempo (a otimização de fotos já é serial). */
let running = 0;
const waiting: Array<() => void> = [];
async function slot(): Promise<() => void> {
  if (running >= MEDIA_CONFIG.uploadConcurrency) await new Promise<void>((r) => waiting.push(r));
  running++;
  return () => { running--; waiting.shift()?.(); };
}

function guessKind(file: File): Job["kind"] | null {
  return kindForMime(file.type)
    ?? (file.type.startsWith("image/") || /\.(heic|heif|avif)$/i.test(file.name) ? "photo" : null);
}

/**
 * Envio de fotos, vídeos e áudios (galeria, câmera ou microfone) com
 * pré-visualização, progresso, cancelamento e nova tentativa. Vídeos grandes
 * usam envio retomável: se a conexão cair, "tentar de novo" continua do
 * último bloco confirmado.
 */
export function MediaUploader({ capsuleId }: { capsuleId: string }) {
  const router = useRouter();
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<Job[]>([]);

  const patch = (key: string, p: Partial<Job>) =>
    setJobs((list) => list.map((j) => (j.key === key ? { ...j, ...p } : j)));

  async function prepare(job: Job): Promise<PreparedUpload> {
    let file: Blob = job.file;
    let type = job.file.type;
    let thumb: Blob | null = null;
    if (job.kind === "photo") {
      const res = await processPhoto(job.file);
      if (!res.ok) throw new Error(res.error);
      file = res.photo.main;
      type = res.photo.main.type;
      thumb = res.photo.thumb;
    } else if (job.kind === "video") {
      thumb = await videoPoster(job.file);
    }
    const duration = job.kind === "photo" ? null : await readMediaDuration(file, job.kind);
    const prep = await prepareCapsuleUpload({
      capsuleId, kind: job.kind, mime: type, size: file.size,
      withThumb: !!thumb, durationSeconds: duration,
    });
    if (!prep.ok) throw new Error(prep.error);
    return {
      bucket: prep.data.bucket, path: prep.data.path, thumbPath: prep.data.thumbPath,
      reservationId: prep.data.reservationId, file, type, duration, thumb, uploaded: false,
    };
  }

  async function run(job: Job) {
    const controller = new AbortController();
    patch(job.key, { state: "queued", error: undefined, controller });
    const release = await slot();
    const started = performance.now();
    let prepared = job.prepared;
    try {
      if (controller.signal.aborted) throw new UploadAbortedError("Envio cancelado.");
      if (!prepared) {
        patch(job.key, { state: "preparing", progress: 0 });
        prepared = await prepare(job);
        patch(job.key, { prepared });
      }
      const p = prepared;
      if (!p.uploaded) {
        patch(job.key, { state: "uploading" });
        await uploadMedia({
          bucket: p.bucket, path: p.path, file: p.file, contentType: p.type.split(";")[0],
          signal: controller.signal,
          onProgress: (f) => patch(job.key, { progress: Math.round(f * 100) }),
          onResumed: () => void trackEvent("upload_resumed", { kind: job.kind }),
        });
        p.uploaded = true;
        if (p.thumb && p.thumbPath) {
          // Miniatura/pôster é opcional: sem ela o item continua válido.
          await uploadWithProgress({
            bucket: p.bucket, path: p.thumbPath, file: p.thumb, contentType: p.thumb.type || "image/webp",
          }).catch(() => { p.thumbPath = null; });
        }
      }
      patch(job.key, { state: "saving", progress: 100 });
      const res = await addCapsuleItem({
        capsuleId, kind: job.kind, path: p.path, mime: p.type, size: p.file.size,
        durationSeconds: p.duration, thumbPath: p.thumbPath, reservationId: p.reservationId,
      });
      if (!res.ok) {
        prepared = undefined; // a ação já descartou o arquivo
        patch(job.key, { prepared: undefined });
        throw new Error(res.error);
      }
      void trackEvent("upload_completed", {
        kind: job.kind, bytes: p.file.size, original_bytes: job.file.size,
        ms: Math.round(performance.now() - started),
      });
      patch(job.key, { state: "done" });
      setTimeout(() => setJobs((l) => l.filter((j) => j.key !== job.key)), 1200);
      router.refresh();
    } catch (err) {
      if (err instanceof UploadAbortedError) {
        if (prepared) {
          void discardCapsuleUpload({
            path: prepared.path, thumbPath: prepared.thumbPath, reservationId: prepared.reservationId,
          });
        }
        patch(job.key, { state: "canceled", prepared: undefined });
        setTimeout(() => setJobs((l) => l.filter((j) => j.key !== job.key)), 1500);
        return;
      }
      const interrupted = err instanceof UploadInterruptedError;
      void trackEvent("upload_failed", { kind: job.kind, reason: interrupted ? "interrupted" : "error" });
      patch(job.key, {
        state: interrupted ? "interrupted" : "error",
        error: err instanceof Error ? err.message : "Falha no envio.",
      });
    } finally {
      release();
    }
  }

  function discard(job: Job) {
    if (job.prepared) {
      void discardCapsuleUpload({
        path: job.prepared.path, thumbPath: job.prepared.thumbPath, reservationId: job.prepared.reservationId,
      });
    }
    if (job.preview) URL.revokeObjectURL(job.preview);
    setJobs((l) => l.filter((x) => x.key !== job.key));
  }

  function enqueue(files: FileList | File[] | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      const kind = guessKind(file);
      if (!kind) {
        toast.error(`${file.name}: formato não suportado.`);
        continue;
      }
      const job: Job = {
        key: crypto.randomUUID(), file, kind, progress: 0, state: "queued",
        preview: kind === "photo" && kindForMime(file.type) ? URL.createObjectURL(file) : undefined,
      };
      setJobs((l) => [...l, job]);
      void run(job);
    }
    for (const r of [galleryRef, cameraRef, videoRef]) if (r.current) r.current.value = "";
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input ref={galleryRef} type="file" multiple className="sr-only" aria-label="Escolher da galeria"
          accept={`${PHOTO_ACCEPT},video/mp4,video/webm,video/quicktime,audio/*`}
          onChange={(e) => enqueue(e.target.files)} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only"
          aria-label="Tirar foto" onChange={(e) => enqueue(e.target.files)} />
        <input ref={videoRef} type="file" accept="video/*" capture="environment" className="sr-only"
          aria-label="Gravar vídeo" onChange={(e) => enqueue(e.target.files)} />
        <Button type="button" variant="outline" size="sm" onClick={() => galleryRef.current?.click()}>
          <ImagePlus className="size-4" /> Galeria
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => cameraRef.current?.click()}>
          <Camera className="size-4" /> Foto
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => videoRef.current?.click()}>
          <Film className="size-4" /> Vídeo
        </Button>
        <AudioRecorder onRecorded={(file) => enqueue([file])} />
      </div>
      <p className="text-xs text-muted-foreground">
        Fotos são otimizadas (até 1920 px, sem localização). Vídeos até 50 MB e áudios até 25 MB, guardados como enviados. Na câmera e no microfone, o navegador pede permissão.
      </p>

      {jobs.length > 0 && (
        <ul className="space-y-2" aria-live="polite">
          {jobs.map((j) => (
            <li key={j.key} className="flex items-center gap-3 rounded-xl border p-2.5">
              <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-muted flex items-center justify-center">
                {j.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={j.preview} alt="" className="size-full object-cover" />
                ) : j.kind === "video" ? <Film className="size-5 text-muted-foreground" /> : <Mic className="size-5 text-muted-foreground" />}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate text-xs">{j.file.name} · {formatBytes(j.file.size)}</p>
                {j.state === "error" || j.state === "interrupted" ? (
                  <p className="text-xs text-destructive">{j.error}</p>
                ) : (
                  <Progress value={j.state === "preparing" ? 3 : j.progress} className="h-1.5" />
                )}
                <p className="text-[11px] text-muted-foreground">
                  {STATE_LABEL[j.state]}
                  {j.state === "uploading" && ` ${j.progress}%`}
                  {j.state === "interrupted" && j.prepared && " · toque em tentar de novo para continuar"}
                </p>
              </div>
              {j.state === "error" || j.state === "interrupted" ? (
                <div className="flex gap-1">
                  <Button type="button" size="icon" variant="ghost" aria-label="Tentar de novo" onClick={() => run(j)}>
                    <RotateCcw className="size-4" />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" aria-label="Descartar"
                    onClick={() => discard(j)}>
                    <X className="size-4" />
                  </Button>
                </div>
              ) : j.state === "uploading" || j.state === "queued" ? (
                <Button type="button" size="icon" variant="ghost" aria-label="Cancelar envio" onClick={() => j.controller?.abort()}>
                  <X className="size-4" />
                </Button>
              ) : j.state !== "done" && j.state !== "canceled" ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Gravação direta pelo microfone (MediaRecorder), quando o navegador permite. */
function AudioRecorder({ onRecorded }: { onRecorded: (file: File) => void }) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported(typeof window.MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia);
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
  }, []);
  if (!supported) return null;

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
        .find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64_000 } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = (rec.mimeType || "audio/webm").split(";")[0];
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks, { type });
        if (blob.size > 0) onRecorded(new File([blob], `gravacao-${Date.now()}.${ext}`, { type }));
      };
      rec.start(1000);
      recRef.current = rec;
      setSeconds(0);
      setRecording(true);
      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - startedAt) / 1000);
        setSeconds(s);
        if (s >= 600) stop(); // até 10 minutos
      }, 1000);
    } catch {
      toast.error("Não foi possível acessar o microfone. Verifique a permissão do navegador.");
    }
  }

  function stop() {
    if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop();
    if (timerRef.current) window.clearInterval(timerRef.current);
    setRecording(false);
  }

  return recording ? (
    <Button type="button" variant="destructive" size="sm" onClick={stop}>
      <Square className="size-4" /> Parar · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </Button>
  ) : (
    <Button type="button" variant="outline" size="sm" onClick={start}>
      <Mic className="size-4" /> Gravar áudio
    </Button>
  );
}
