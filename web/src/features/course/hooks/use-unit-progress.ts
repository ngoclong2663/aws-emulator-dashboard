import { useCourseLoaded, useCourseStore } from "@/store/course-store";

import { lessonKey } from "../lib/links";
import { keyTally, type TAnswerKey, type TTally } from "../model/score";
import type { TLessonLink } from "../model/types";

/** One unit's progress: which lessons are done, and the best finished quiz attempt. */
export function useUnitProgress(unit: string, lessons: TLessonLink[], quiz: { setId: string; answerKey: TAnswerKey } | null) {
  const loaded = useCourseLoaded();
  const lessonsDone = useCourseStore((s) => s.lessonsDone);
  const attempts = useCourseStore((s) => s.attempts);
  const setLessonDone = useCourseStore((s) => s.setLessonDone);

  const isDone = (lesson: string) => loaded && Boolean(lessonsDone[lessonKey(unit, lesson)]);
  const best = quiz
    ? attempts
        .filter((a) => a.setId === quiz.setId && a.finishedAt)
        .map((a) => keyTally(quiz.answerKey, a.order, a.answers))
        .reduce<TTally | null>((b, t) => (!b || t.correct > b.correct ? t : b), null)
    : null;

  return {
    loaded,
    isDone,
    done: lessons.filter((l) => isDone(l.id)).length,
    /** The first lesson not done, or null when all are. */
    nextLesson: lessons.find((l) => !isDone(l.id)) ?? null,
    best,
    setDone: (lesson: string, done: boolean) => setLessonDone(lessonKey(unit, lesson), done),
  };
}
