"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { mondayOfWeek, todayInAppTimeZone } from "@/lib/calendar";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { getWritableActiveSpace, READ_ONLY_SPACE_MESSAGE } from "@/lib/spaces/active-space";

const answerInput = z.object({ content: z.string().trim().min(1).max(1500) });
const commentInput = z.object({
  answerId: z.string().uuid(),
  parentId: z.string().uuid().nullable().optional(),
  content: z.string().trim().min(1).max(1000),
});
const idInput = z.object({ id: z.string().uuid() });

/** One current-week answer per member; editing keeps discussion attached. */
export async function saveWeeklyAnswer(input: { content: string }): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const parsed = answerInput.safeParse(input);
  if (!parsed.success) return fail("Escreva uma resposta de até 1500 caracteres.");

  const space = await getWritableActiveSpace();
  if (!space) return fail(READ_ONLY_SPACE_MESSAGE);
  const spaceId = space.id;
  const weekStart = mondayOfWeek(todayInAppTimeZone());
  const supabase = await createClient();
  const { data: current, error: selectError } = await supabase
    .from("weekly_answers")
    .select("id")
    .eq("space_id", spaceId)
    .eq("user_id", user.id)
    .eq("week_start", weekStart)
    .eq("is_deleted", false)
    .maybeSingle();
  if (selectError) return fail("Não foi possível consultar sua resposta.");

  let savedId = current?.id ?? "";
  if (current) {
    const { data, error } = await supabase
      .from("weekly_answers")
      .update({ content: parsed.data.content })
      .eq("id", current.id)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      console.error("[actions/saveWeeklyAnswer] update", error);
      return fail("Não foi possível atualizar sua resposta.");
    }
  } else {
    const { data: created, error } = await supabase.from("weekly_answers").insert({
      space_id: spaceId,
      user_id: user.id,
      week_start: weekStart,
      content: parsed.data.content,
    }).select("id").single();
    if (error || !created) {
      console.error("[actions/saveWeeklyAnswer] insert", error);
      return fail(error?.code === "23505"
        ? "Você já respondeu nesta semana. Atualize a página para editar."
        : "Não foi possível enviar sua resposta.");
    }
    savedId = created.id;
  }

  revalidatePath("/interactions");
  return ok({ id: savedId });
}

export async function addCoupleComment(input: {
  answerId: string;
  parentId?: string | null;
  content: string;
}): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = commentInput.safeParse(input);
  if (!parsed.success) return fail("Comentário inválido (limite de 1000 caracteres).");

  const space = await getWritableActiveSpace();
  if (!space) return fail(READ_ONLY_SPACE_MESSAGE);
  const spaceId = space.id;
  const supabase = await createClient();

  // Defense in depth: the DB RLS repeats these checks.
  const { data: answer } = await supabase
    .from("weekly_answers")
    .select("id")
    .eq("id", parsed.data.answerId)
    .eq("space_id", spaceId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (!answer) return fail("Resposta não encontrada.");

  if (parsed.data.parentId) {
    const { data: parent } = await supabase
      .from("couple_comments")
      .select("id")
      .eq("id", parsed.data.parentId)
      .eq("answer_id", parsed.data.answerId)
      .eq("space_id", spaceId)
      .is("parent_id", null)
      .eq("is_deleted", false)
      .maybeSingle();
    if (!parent) return fail("Comentário original não encontrado.");
  }

  const { error } = await supabase.from("couple_comments").insert({
    space_id: spaceId,
    answer_id: parsed.data.answerId,
    parent_id: parsed.data.parentId ?? null,
    user_id: user.id,
    content: parsed.data.content,
  });
  if (error) {
    console.error("[actions/addCoupleComment]", error);
    return fail("Não foi possível enviar seu comentário.");
  }
  revalidatePath("/interactions");
  return ok(undefined);
}

export async function deleteWeeklyAnswer(input: { id: string }): Promise<ActionResult> {
  await requireUser();
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return fail("Resposta inválida.");
  const supabase = await createClient();
  const { data: deleted, error } = await supabase.rpc("soft_delete_my_weekly_answer", {
    p_answer_id: parsed.data.id,
  });
  if (error) {
    console.error("[actions/deleteWeeklyAnswer]", error);
    return fail("Não foi possível apagar sua resposta.");
  }
  if (!deleted) return fail("Resposta não encontrada ou sem permissão.");
  revalidatePath("/interactions");
  return ok(undefined);
}

export async function deleteCoupleComment(input: { id: string }): Promise<ActionResult> {
  await requireUser();
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return fail("Comentário inválido.");
  const supabase = await createClient();
  const { data: deleted, error } = await supabase.rpc("soft_delete_my_comment", {
    p_comment_id: parsed.data.id,
  });
  if (error) {
    console.error("[actions/deleteCoupleComment]", error);
    return fail("Não foi possível apagar seu comentário.");
  }
  if (!deleted) return fail("Comentário não encontrado ou sem permissão.");
  revalidatePath("/interactions");
  return ok(undefined);
}
