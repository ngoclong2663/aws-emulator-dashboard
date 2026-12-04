import { useCourseLoaded, useCourseStore } from "@/store/course-store";

import { lessonKey, quizHref } from "../lib/links";
import { missedQuestions } from "../model/missed";
import { keyRight, keyTally, type TAnswerKey, type TTally } from "../model/score";
import type { TUnitSummary } from "../model/types";

export type TDomainReadiness = { number: number; name: string; weight: number; correct: number; answered: number };
export type TUnitProgress = TUnitSummary & { done: number; best: TTally | null };
export type TAttemptRow = { id: string; title: string; startedAt: string; finished: boolean; score: TTally };

type TCourseProgressInput = {
  units: TUnitSummary[];
  domains: { number: number; name: string; weight: number }[];
  answerKey: TAnswerKey;
  setTitles: Record<string, string>;
};

/** The learner's progress from the store: lessons done, each unit's best quiz, readiness by domain, the next step. */
export function useCourseProgress({ units, domains, answerKey, setTitles }: TCourseProgressInput) {
  const loaded = useCourseLoaded();
  const lessonsDone = useCourseStore((s) => s.lessonsDone);
  const attempts = useCourseStore((s) => s.attempts);

  const scored = attempts.filter((a) => setTitles[a.setId]).map((a) => ({ attempt: a, score: keyTally(answerKey, a.order, a.answers) }));

  const unitRows: TUnitProgress[] = units.map((u) => {
    const done = u.lessons.filter((l) => lessonsDone[lessonKey(u.slug, l.id)]).length;
    const mine = scored.filter((s) => s.attempt.setId === u.quizSet && s.attempt.finishedAt);
    const best = mine.reduce<TTally | null>((b, s) => (!b || s.score.correct > b.correct ? s.score : b), null);
    return { ...u, done, best };
  });

  // The latest answer to each question (attempts are newest first).
  const latest = new Map<string, number[]>();
  for (const { attempt } of scored) for (const [id, picks] of Object.entries(attempt.answers)) if (!latest.has(id) && picks.length) latest.set(id, picks);
  const readiness: TDomainReadiness[] = domains.map((d) => {
    let correct = 0;
    let answered = 0;
    for (const [id, picks] of latest) {
      if (answerKey[id]?.domain !== d.number) continue;
      answered += 1;
      if (keyRight(answerKey, id, picks)) correct += 1;
    }
    return { ...d, correct, answered };
  });

  // The first lesson not done; then that unit's quiz if it was never finished.
  let next: { label: string; href: string } | null = null;
  for (const u of unitRows) {
    if (u.lessons.length === 0) continue;
    const lesson = u.lessons.find((l) => !lessonsDone[lessonKey(u.slug, l.id)]);
    if (lesson) {
      next = { label: `Unit ${u.number}: ${lesson.title}`, href: lesson.href };
      break;
    }
    if (u.quizSet && !u.best) {
      next = { label: `Unit ${u.number}: quiz`, href: quizHref(u.slug) };
      break;
    }
  }

  const written = units.filter((u) => u.lessons.length > 0);
  return {
    loaded,
    units: unitRows,
    readiness,
    next,
    started: Object.keys(lessonsDone).length > 0 || attempts.length > 0,
    lessons: { done: unitRows.reduce((n, u) => n + u.done, 0), total: written.reduce((n, u) => n + u.lessons.length, 0) },
    writtenUnits: written.length,
    answered: latest.size,
    missed: missedQuestions(answerKey, attempts).length,
    attempts: scored.map<TAttemptRow>(({ attempt, score }) => ({ id: attempt.id, title: setTitles[attempt.setId] ?? attempt.setId, startedAt: attempt.startedAt, finished: Boolean(attempt.finishedAt), score })),
  };
}
