import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export interface AppNotification {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  read: boolean;
}

/**
 * Gera os avisos que dependem do horário do servidor (cápsula abre em breve /
 * disponível) e devolve os mais recentes. Falhas nunca quebram a página.
 */
export const getNotifications = cache(async (): Promise<AppNotification[]> => {
  try {
    const supabase = await createClient();
    await supabase.rpc("sync_capsule_notifications");
    const { data, error } = await supabase.from("notifications")
      .select("id, title, body, link, created_at, read_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) return [];
    return (data ?? []).map((n) => ({
      id: n.id, title: n.title, body: n.body, link: n.link, createdAt: n.created_at, read: !!n.read_at,
    }));
  } catch {
    return [];
  }
});
