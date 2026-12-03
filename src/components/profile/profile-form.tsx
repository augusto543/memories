"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { setMyBirthday } from "@/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ProfileForm({ birthday }: { birthday: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(birthday ?? "");
  const [pending, start] = useTransition();

  function save() {
    start(async () => {
      const res = await setMyBirthday({ birthday: value || null });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Perfil atualizado.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4 rounded-2xl border bg-card p-5">
      <div className="space-y-2">
        <Label htmlFor="birthday">Aniversário</Label>
        <Input id="birthday" type="date" value={value} onChange={(e) => setValue(e.target.value)} />
        <p className="text-xs text-muted-foreground">Visível só para as pessoas dos seus espaços. Deixe vazio para não exibir.</p>
      </div>
      <Button type="button" onClick={save} disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" />} Salvar
      </Button>
    </div>
  );
}
