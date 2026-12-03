"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { createSpace } from "@/actions/spaces";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CreateSpaceForm({ suggestion = "" }: { suggestion?: string }) {
  const router = useRouter();
  const [name, setName] = useState(suggestion);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await createSpace({ name });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Espaço criado! Ele começa vazio, só com o que vocês registrarem nele.");
      router.push(`/spaces/${res.data.id}`);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Ex: Nós dois, Minhas memórias..."
        maxLength={80}
        aria-label="Nome do novo espaço"
        required
      />
      <Button type="submit" disabled={pending || !name.trim()} className="shrink-0">
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Criar espaço
      </Button>
    </form>
  );
}
