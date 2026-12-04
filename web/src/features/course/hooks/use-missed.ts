import { useCourseLoaded, useCourseStore } from "@/store/course-store";

import type { TSetIndex } from "../content";
import { missedQuestions, RIGHT_TO_CLEAR } from "../model/missed";
import type { TAnswerKey } from "../model/score";

export type TMissedRow = { id: string; title: string; missed: number; halfway: number };

/** The missed-question deck, by question set: how many are in it, and how many are one right answer from leaving. */
export function useMissed(sets: TSetIndex[], answerKey: TAnswerKey) {
  const loaded = useCourseLoaded();
  const attempts = useCourseStore((s) => s.attempts);
  const missed = loaded ? missedQuestions(answerKey, attempts) : [];
  const rows: TMissedRow[] = sets.flatMap((s) => {
    const mine = missed.filter((m) => s.questions.includes(m.id));
    return mine.length ? [{ id: s.id, title: s.title, missed: mine.length, halfway: mine.filter((m) => m.rightSince === RIGHT_TO_CLEAR - 1).length }] : [];
  });
  return { loaded, rows, total: missed.length };
}
