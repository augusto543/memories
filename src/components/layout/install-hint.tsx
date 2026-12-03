"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const KEY = "memories:install-hint";
const VISITS_BEFORE_HINT = 3;
const SNOOZE_DAYS = 30;

/**
 * Sugestão discreta para adicionar o Memories à tela inicial.
 * Aparece só no celular, fora do modo instalado, a partir da 3ª visita, e
 * some por 30 dias ao ser dispensada. Android/Chrome: botão "Instalar"
 * nativo. iPhone/Safari: instrução (o iOS não oferece botão).
 */
export function InstallHint() {
  const [mode, setMode] = useState<"android" | "ios" | null>(null);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const mobile = window.matchMedia("(max-width: 767px) and (pointer: coarse)").matches;
    if (standalone || !mobile) return;

    let state = { visits: 0, snoozedUntil: 0 };
    try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { /* ignore */ }
    state.visits += 1;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
    if (state.visits < VISITS_BEFORE_HINT || Date.now() < state.snoozedUntil) return;

    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    if (ios) { setMode("ios"); return; }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setMode("android");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  function dismiss() {
    setMode(null);
    try {
      const state = JSON.parse(localStorage.getItem(KEY) ?? "{}");
      localStorage.setItem(KEY, JSON.stringify({ ...state, snoozedUntil: Date.now() + SNOOZE_DAYS * 86_400_000 }));
    } catch { /* ignore */ }
  }

  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice.catch(() => null);
    setDeferred(null);
    dismiss();
  }

  if (!mode) return null;
  return (
    <div role="region" aria-label="Adicionar à tela inicial"
      className="fixed inset-x-3 z-30 bottom-nav-offset rounded-2xl border bg-card/95 p-3 shadow-lg backdrop-blur md:hidden">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          {mode === "ios" ? <Share className="size-5" aria-hidden /> : <Download className="size-5" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">Tenha o Memories na tela inicial</p>
          <p className="text-muted-foreground">
            {mode === "ios"
              ? "No Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”."
              : "Abre em tela cheia, como um aplicativo."}
          </p>
          {mode === "android" && <Button size="sm" className="mt-2" onClick={install}>Instalar</Button>}
        </div>
        <button type="button" onClick={dismiss} aria-label="Agora não"
          className="-m-1 grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
