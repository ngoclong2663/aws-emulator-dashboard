import { useMemo, useState } from "react";

import { useCourseLoaded, useCourseStore } from "@/store/course-store";

import { byDomain, isRight, tally } from "../model/score";
import type { TQuestionSet } from "../model/types";

export type TResultsFilter = "all" | "wrong" | "unanswered";

/** One attempt's result: the score, by domain, and its questions in the order they were shown. */
export function useResults(set: TQuestionSet, attemptId: string) {
  const loaded = useCourseLoaded();
  const attempt = useCourseStore((s) => s.attempts.find((a) => a.id === attemptId));
  const [filter, setFilter] = useState<TResultsFilter>("all");

  const byId = useMemo(() => new Map(set.questions.map((q) => [q.id, q])), [set.questions]);
  // Questions removed from the course since the attempt are left out.
  const questions = attempt ? attempt.order.flatMap((id) => byId.get(id) ?? []) : [];
  const answers = attempt?.answers ?? {};
  const rows = questions
    .map((question, i) => ({ number: i + 1, question, picks: answers[question.id] ?? [] }))
    .filter((r) => (filter === "wrong" ? r.picks.length > 0 && !isRight(r.question, r.picks) : filter === "unanswered" ? r.picks.length === 0 : true));

  return {
    loaded,
    attempt,
    score: tally(questions, answers),
    domains: byDomain(questions, answers),
    filter,
    setFilter,
    rows,
  };
}
