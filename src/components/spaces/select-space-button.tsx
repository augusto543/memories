"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { switchSpace } from "@/actions/spaces";
import { Button } from "@/components/ui/button";

export function SelectSpaceButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => start(async () => {
      const res = await switchSpace({ id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      router.push("/home");
      router.refresh();
    })}>
      Abrir este espaço
    </Button>
  );
}
