import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/require-user";
import { requireActiveSpace } from "@/lib/spaces/active-space";
import { FeatureMigrationPendingError, isMissingFeatureTable } from "@/lib/queries/migration-status";
import { addCalendarDays, todayInAppTimeZone, mondayOfWeek } from "@/lib/calendar";
import { questionForWeek } from "@/lib/weekly-questions";
import type { CoupleCommentRow, WeeklyAnswerRow } from "@/types/database";

export async function getInteractionsData(): Promise<{
  viewerId: string;
  canWrite: boolean;
  memberCount: number;
  weekStart: string;
  question: string;
  answers: WeeklyAnswerRow[];
  comments: CoupleCommentRow[];
}> {
  const user = await requireUser();
  const supabase = await createClient();
  const space = await requireActiveSpace();
  const weekStart = mondayOfWeek(todayInAppTimeZone());

  const { data: answers, error: answerError } = await supabase
    .from("weekly_answers")
    .select("*")
    .eq("space_id", space.id)
    .eq("is_deleted", false)
    .gte("week_start", addCalendarDays(weekStart, -7 * 11))
    .lte("week_start", weekStart)
    .order("week_start", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(100);
  if (isMissingFeatureTable(answerError)) throw new FeatureMigrationPendingError();
  if (answerError) {
    console.error("[queries/getInteractionsData] answers", answerError);
    throw new Error("Não foi possível carregar as respostas.");
  }

  const ids = (answers ?? []).map((answer) => answer.id);
  let comments: CoupleCommentRow[] = [];
  if (ids.length) {
    const { data, error } = await supabase
      .from("couple_comments")
      .select("*")
      .eq("space_id", space.id)
      .eq("is_deleted", false)
      .in("answer_id", ids)
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) {
      console.error("[queries/getInteractionsData] comments", error);
      throw new Error("Não foi possível carregar os comentários.");
    }
    comments = data ?? [];
  }

  return {
    viewerId: user.id,
    canWrite: space.canWrite,
    memberCount: space.memberCount,
    weekStart,
    question: questionForWeek(weekStart),
    answers: answers ?? [],
    comments,
  };
}
