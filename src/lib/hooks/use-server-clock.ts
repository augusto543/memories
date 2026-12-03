"use client";

import { useEffect, useState } from "react";

/**
 * Relógio alinhado ao horário do servidor. Calcula a diferença uma única vez
 * (servidor x dispositivo) e a aplica a cada tique: mudar o relógio do
 * aparelho não adianta contagens regressivas. A liberação real de conteúdo é
 * sempre decidida pelo banco.
 */
export function useServerClock(serverNowIso: string, intervalMs = 1000): number {
  const [offset] = useState(() => new Date(serverNowIso).getTime() - Date.now());
  const [now, setNow] = useState(() => new Date(serverNowIso).getTime());
  useEffect(() => {
    const tick = () => setNow(Date.now() + offset);
    tick();
    const id = window.setInterval(tick, intervalMs);
    return () => window.clearInterval(id);
  }, [offset, intervalMs]);
  return now;
}

export interface Countdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  done: boolean;
}

export function countdownTo(targetMs: number, nowMs: number): Countdown {
  let delta = Math.max(0, targetMs - nowMs);
  const days = Math.floor(delta / 86_400_000);
  delta -= days * 86_400_000;
  const hours = Math.floor(delta / 3_600_000);
  delta -= hours * 3_600_000;
  const minutes = Math.floor(delta / 60_000);
  delta -= minutes * 60_000;
  return { days, hours, minutes, seconds: Math.floor(delta / 1000), done: targetMs <= nowMs };
}
