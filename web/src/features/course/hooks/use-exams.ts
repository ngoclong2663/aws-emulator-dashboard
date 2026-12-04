import { useCourseLoaded, useCourseStore } from "@/store/course-store";

import type { TExamSummary } from "../content";
import { keyTally, type TAnswerKey, type TTally } from "../model/score";

export type TExamAttemptRow = { id: string; exam: string; title: string; startedAt: string; mode: "practice" | "exam"; finished: boolean; score: TTally };
export type TExamRow = TExamSummary & { attempts: number; best: TTally | null; running: boolean };

/** The practice exams with the learner's attempts on them: best finished score, and every attempt newest first. */
export function useExams(exams: TExamSummary[], answerKey: TAnswerKey) {
  const loaded = useCourseLoaded();
  const attempts = useCourseStore((s) => s.attempts);
  const rows: TExamAttemptRow[] = attempts.flatMap((a) => {
    const exam = exams.find((e) => e.set === a.setId);
    if (!exam) return [];
    return [{ id: a.id, exam: exam.id, title: exam.title, startedAt: a.startedAt, mode: a.mode, finished: Boolean(a.finishedAt), score: keyTally(answerKey, a.order, a.answers) }];
  });
  const examRows: TExamRow[] = exams.map((e) => {
    const mine = rows.filter((r) => r.exam === e.id);
    const best = mine.filter((r) => r.finished).reduce<TTally | null>((b, r) => (!b || r.score.correct > b.correct ? r.score : b), null);
    return { ...e, attempts: mine.length, best, running: mine.some((r) => !r.finished) };
  });
  return { loaded, exams: examRows, attempts: rows };
}
