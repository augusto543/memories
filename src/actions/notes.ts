"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { getWritableActiveSpace, READ_ONLY_SPACE_MESSAGE } from "@/lib/spaces/active-space";
import {
  createNoteSchema,
  noteIdSchema,
  type CreateNoteInput,
} from "@/lib/validations/note";
import type { NoteRow } from "@/types/database";

export async function createNote(
  input: CreateNoteInput,
): Promise<ActionResult<NoteRow>> {
  const user = await requireUser();
  const parsed = createNoteSchema.safeParse(input);
  if (!parsed.success) {
    return fail("Dados inválidos", parsed.error.flatten().fieldErrors);
  }
  const space = await getWritableActiveSpace();
  if (!space) return fail(READ_ONLY_SPACE_MESSAGE);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notes")
    .insert({
      space_id: space.id,
      user_id: user.id,
      content: parsed.data.content,
      mood: parsed.data.mood ?? null,
    })
    .select("*")
    .single();
  if (error || !data) {
    console.error("[actions/createNote]", error);
    return fail("Não foi possível salvar.");
  }
  revalidatePath("/home");
  revalidatePath("/notes");
  return ok(data as NoteRow);
}

/** Qualquer membro do espaço pode curtir; cada clique soma uma curtida. */
export async function incrementNoteLike(
  input: { id: string },
): Promise<ActionResult<{ likes_count: number }>> {
  await requireUser();
  const parsed = noteIdSchema.safeParse({ id: input.id });
  if (!parsed.success) return fail("ID inválido");
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("like_note", { p_note_id: parsed.data.id });
  if (error || data == null) {
    console.error("[actions/incrementNoteLike]", error);
    return fail("Não foi possível curtir.");
  }
  revalidatePath("/home");
  revalidatePath("/notes");
  return ok({ likes_count: data });
}

export async function deleteNote(
  input: { id: string },
): Promise<ActionResult> {
  await requireUser();
  const parsed = noteIdSchema.safeParse(input);
  if (!parsed.success) return fail("ID inválido");

  const supabase = await createClient();
  // A RPC verifica auth.uid(), a autoria e o espaço ativo no próprio banco.
  const { data: deleted, error } = await supabase.rpc("soft_delete_my_note", {
    p_note_id: parsed.data.id,
  });
  if (error) {
    console.error("[actions/deleteNote] RPC failed", error);
    return fail("Não foi possível apagar a nota.");
  }
  if (!deleted) return fail("Somente quem escreveu a nota pode apagá-la.");

  revalidatePath("/home");
  revalidatePath("/notes");
  return ok(undefined);
}
