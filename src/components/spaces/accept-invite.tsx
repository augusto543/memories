"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { acceptSpaceInvite } from "@/actions/spaces";
import { Button } from "@/components/ui/button";

export function AcceptInvite({ token, spaceName }: { token: string; spaceName: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [agreed, setAgreed] = useState(false);

  function accept() {
    start(async () => {
      const res = await acceptSpaceInvite({ token });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Bem-vindo(a) a "${spaceName}"!`);
      router.push("/home");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <label className="flex items-start gap-3 rounded-2xl border bg-card p-4 text-sm">
        <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>Entendo que vou ver e poder editar as memórias existentes e futuras deste espaço, e que o que eu registrar aqui também será visto pelas outras pessoas dele.</span>
      </label>
      <Button type="button" disabled={pending || !agreed} onClick={accept}>
        {pending && <Loader2 className="size-4 animate-spin" />}
        Entrar no espaço
      </Button>
    </div>
  );
}
