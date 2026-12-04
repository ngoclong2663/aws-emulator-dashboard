import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { useCourseLoaded, useCourseStore } from "@/store/course-store";

import { resultsHref } from "../lib/links";
import type { TQuestion } from "../model/schema";
import { shuffled, tally } from "../model/score";
import type { TQuestionSet } from "../model/types";

/** How many options a question wants: 1, or its "Select TWO". */
export const pickCount = (q: TQuestion) => q.pick ?? 1;

/**
 * A test page: the latest unfinished attempt on this set, or a new one in a new random order.
 * Picks are a draft until Submit; submitting again replaces the earlier answer.
 */
export function useQuiz(set: TQuestionSet) {
  const router = useRouter();
  const loaded = useCourseLoaded();
  const attempts = useCourseStore((s) => s.attempts);
  const startAttempt = useCourseStore((s) => s.startAttempt);
  const answer = useCourseStore((s) => s.answer);
  const finish = useCourseStore((s) => s.finish);
  const removeAttempt = useCourseStore((s) => s.removeAttempt);
  const [drafts, setDrafts] = useState<Record<string, number[]>>({});
  const [explaining, setExplaining] = useState<string | null>(null);

  const ids = useMemo(() => set.questions.map((q) => q.id), [set.questions]);
  // An attempt is continued only if it has exactly this set's questions (content may have changed since).
  const attempt = loaded ? attempts.find((a) => a.setId === set.id && !a.finishedAt && a.order.length === ids.length && a.order.every((id) => ids.includes(id))) : undefined;

  // Start one when there's none. The ref stops a second start before the store's update renders (Strict Mode runs effects twice).
  const starting = useRef(false);
  useEffect(() => {
    if (attempt) {
      starting.current = false;
      return;
    }
    if (!loaded || starting.current) return;
    starting.current = true;
    startAttempt(set.id, shuffled(ids));
  }, [attempt, loaded, ids, set.id, startAttempt]);

  const byId = useMemo(() => new Map(set.questions.map((q) => [q.id, q])), [set.questions]);
  const questions = attempt ? attempt.order.flatMap((id) => byId.get(id) ?? []) : [];
  const answers = attempt?.answers ?? {};
  const score = tally(set.questions, answers);

  /** What's ticked: the draft if there is one, else the submitted answer. */
  const picksOf = (id: string) => drafts[id] ?? answers[id] ?? [];

  const toggle = (q: TQuestion, index: number) =>
    setDrafts((d) => {
      const current = d[q.id] ?? answers[q.id] ?? [];
      const next = pickCount(q) === 1 ? [index] : current.includes(index) ? current.filter((i) => i !== index) : [...current, index];
      return { ...d, [q.id]: next };
    });

  const submit = (q: TQuestion) => {
    if (!attempt) return;
    answer(attempt.id, q.id, picksOf(q.id));
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => id !== q.id)));
  };

  const finishAndReview = () => {
    if (!attempt) return;
    finish(attempt.id);
    router.push(resultsHref(attempt.id));
  };

  /** A new order and no answers. An attempt with answers is kept, as finished, so it can still be reviewed. */
  const startOver = () => {
    if (!attempt) return;
    if (Object.keys(attempt.answers).length === 0) removeAttempt(attempt.id);
    else finish(attempt.id);
    setDrafts({});
    window.scrollTo({ top: 0 });
  };

  return {
    loaded,
    attempt,
    questions,
    answers,
    score,
    picksOf,
    /** True when the ticks differ from what was submitted, or nothing was submitted yet. */
    isDraft: (id: string) => drafts[id] !== undefined || !answers[id],
    toggle,
    submit,
    explaining: explaining ? (byId.get(explaining) ?? null) : null,
    explainingNumber: explaining && attempt ? attempt.order.indexOf(explaining) + 1 : 0,
    setExplaining,
    finishAndReview,
    startOver,
  };
}
