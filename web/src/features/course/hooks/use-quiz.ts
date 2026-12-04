import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { type TAttempt, type TAttemptMode, useCourseLoaded, useCourseStore } from "@/store/course-store";

import { resultsHref } from "../lib/links";
import { missedQuestions } from "../model/missed";
import type { TQuestion } from "../model/schema";
import { answerKeyOf, shuffled, tally } from "../model/score";
import type { TQuestionSet } from "../model/types";
import { useNow } from "./use-now";

/** How many options a question wants: 1, or its "Select TWO". */
export const pickCount = (q: TQuestion) => q.pick ?? 1;

/** Whether a stored attempt can be continued on this set: unfinished, and its questions are still the set's. */
function continues(a: TAttempt, set: TQuestionSet, ids: string[]): boolean {
  if (a.setId !== set.id || a.finishedAt) return false;
  // A missed-question attempt has some of the set's questions; the others, exactly the set's (content may have changed since).
  if (set.kind === "missed") return a.order.length > 0 && a.order.every((id) => ids.includes(id));
  return a.order.length === ids.length && a.order.every((id) => ids.includes(id));
}

/**
 * A test page: the latest unfinished attempt on this set, or a new one in a new random order.
 * A unit quiz starts one at once; a practice exam waits for the learner to pick practice or exam
 * mode; a missed-question set starts one with the set's questions still in the deck.
 * Practice mode: picks are a draft until Submit, and submitting again replaces the earlier answer.
 * Exam mode: picks are saved as they're made, nothing is marked, and time running out finishes it.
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
  const attempt = loaded ? attempts.find((a) => continues(a, set, ids)) : undefined;
  const examMode = attempt?.mode === "exam";

  // The questions of this set still in the deck (only a missed-question set asks).
  const key = useMemo(() => answerKeyOf(set.questions), [set.questions]);
  const deck = set.kind === "missed" && loaded ? missedQuestions(key, attempts).map((m) => m.id) : [];
  const deckKey = deck.join(",");

  // Start one when there's none (a practice exam waits for start()). The ref stops a second start before the store's update renders (Strict Mode runs effects twice).
  const starting = useRef(false);
  useEffect(() => {
    if (attempt) {
      starting.current = false;
      return;
    }
    if (!loaded || starting.current || set.kind === "exam") return;
    if (set.kind === "missed") {
      if (!deckKey) return;
      starting.current = true;
      startAttempt(set.id, shuffled(deckKey.split(",")));
      return;
    }
    starting.current = true;
    startAttempt(set.id, shuffled(ids));
  }, [attempt, loaded, ids, set.id, set.kind, deckKey, startAttempt]);

  const start = (mode: TAttemptMode) => {
    if (attempt || !loaded) return;
    setDrafts({});
    startAttempt(set.id, shuffled(ids), mode === "exam" && set.minutes ? { minutes: set.minutes } : undefined);
    window.scrollTo({ top: 0 });
  };

  // Exam mode's clock: 0 until it runs in the browser.
  const now = useNow(1000);
  const left = examMode && attempt?.endsAt && now ? new Date(attempt.endsAt).getTime() - now : Number.POSITIVE_INFINITY;
  const timeUp = left <= 0;

  const byId = useMemo(() => new Map(set.questions.map((q) => [q.id, q])), [set.questions]);
  const questions = attempt ? attempt.order.flatMap((id) => byId.get(id) ?? []) : [];
  const answers = attempt?.answers ?? {};
  const score = tally(questions, answers);

  /** What's ticked: the draft if there is one, else the submitted answer. */
  const picksOf = (id: string) => drafts[id] ?? answers[id] ?? [];

  const toggle = (q: TQuestion, index: number) => {
    const current = drafts[q.id] ?? answers[q.id] ?? [];
    const next = pickCount(q) === 1 ? [index] : current.includes(index) ? current.filter((i) => i !== index) : [...current, index];
    if (examMode && attempt) {
      if (!timeUp) answer(attempt.id, q.id, next);
      return;
    }
    setDrafts((d) => ({ ...d, [q.id]: next }));
  };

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

  // Time's up: finish and show the result, once (also when the page is opened after the time ran out).
  const attemptId = attempt?.id;
  useEffect(() => {
    if (!timeUp || !attemptId) return;
    finish(attemptId);
    router.push(resultsHref(attemptId));
  }, [timeUp, attemptId, finish, router]);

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
    examMode,
    /** A practice exam with no attempt running: show the choice of mode. */
    needsStart: loaded && !attempt && set.kind === "exam",
    /** A missed-question set with nothing left in the deck. */
    nothingMissed: loaded && !attempt && set.kind === "missed" && deck.length === 0,
    start,
    left,
    questions,
    answers,
    score,
    answered: questions.filter((q) => (answers[q.id]?.length ?? 0) > 0).length,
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
