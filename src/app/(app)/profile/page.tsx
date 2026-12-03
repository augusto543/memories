import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/require-user";
import { createClient } from "@/lib/supabase/server";
import { ProfileForm } from "@/components/profile/profile-form";

export const metadata: Metadata = { title: "Meu perfil" };

export default async function ProfilePage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("full_name, birthday").eq("id", user.id).maybeSingle();
  return (
    <div className="mx-auto max-w-lg space-y-6">
      <header className="space-y-1">
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Meu perfil</p>
        <h1 className="font-display text-4xl">{data?.full_name ?? "Você"}</h1>
        <p className="text-sm text-muted-foreground">
          Seu aniversário aparece nas próximas datas dos espaços em que você participa.
        </p>
      </header>
      <ProfileForm birthday={data?.birthday ?? null} />
    </div>
  );
}
