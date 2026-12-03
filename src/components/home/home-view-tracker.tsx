"use client";

import { useEffect } from "react";
import { trackEvent } from "@/actions/metrics";

/** Conta uma visita à Home (o banco limita a uma a cada 30 minutos). */
export function HomeViewTracker() {
  useEffect(() => {
    void trackEvent("home_view");
  }, []);
  return null;
}
