"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/require-user";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/actions/result";

const birthdaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

/** Aniversário do próprio usuário (aparece na Home dos espaços em que participa). */
export async function setMyBirthday(input: { birthday: string | null }): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = birthdaySchema.safeParse(input.birthday || null);
  if (!parsed.success) return fail("Data inválida.");
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ birthday: parsed.data }).eq("id", user.id);
  if (error) {
    console.error("[actions/setMyBirthday]", error);
    return fail("Não foi possível salvar o aniversário.");
  }
  revalidatePath("/", "layout");
  return ok(undefined);
}
