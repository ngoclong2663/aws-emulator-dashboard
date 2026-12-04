import { useEffect, useSyncExternalStore } from "react";
import { z } from "zod";
import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";

import { attemptId } from "@/features/course/lib/links";

export const COURSE_STORAGE_KEY = "emulator-console-course";

/** Attempts kept, newest first: older ones are dropped. */
const MAX_ATTEMPTS = 200;

const attemptSchema = z.object({
  id: z.string().min(1),
  setId: z.string().min(1),
  startedAt: z.string(),
  updatedAt: z.string(),
  /** Set when the learner finished it and went to the results. */
  finishedAt: z.string().nullable(),
  /** The question IDs in the order shown. */
  order: z.array(z.string()),
  /** The submitted picks by question ID: indexes into the question's options. */
  answers: z.record(z.string(), z.array(z.number().int().min(0))),
  /** The first picks submitted for each question (practice mode): what the missed-question deck goes by. */
  first: z.record(z.string(), z.array(z.number().int().min(0))).default({}),
  /** Practice: Submit marks each answer. Exam: timed, nothing marked until the end. */
  mode: z.enum(["practice", "exam"]).default("practice"),
  /** When an exam-mode attempt's time runs out. */
  endsAt: z.string().nullable().default(null),
});

export type TAttempt = z.infer<typeof attemptSchema>;
export type TAttemptMode = TAttempt["mode"];

const scoreSchema = z.object({ passed: z.number().int().min(0), total: z.number().int().min(0) });

/** When a lab's design first passed every requirement, and when the deployed stack did. */
const labProgressSchema = z.object({ designAt: z.string().optional(), deployedAt: z.string().optional() });
export type TLabProgress = z.infer<typeof labProgressSchema>;

const practicalSchema = z.object({
  id: z.string().min(1),
  lab: z.string().min(1),
  startedAt: z.string(),
  /** When time runs out. */
  endsAt: z.string(),
  gradedAt: z.string().nullable(),
  design: scoreSchema.nullable(),
  /** Null until the deployed stack is checked (after grading). */
  deployed: scoreSchema.nullable(),
});
export type TPractical = z.infer<typeof practicalSchema>;
export type TScore = z.infer<typeof scoreSchema>;

/** Practical attempts kept, newest first. */
const MAX_PRACTICALS = 20;

type TCourseState = {
  /** When each lesson was marked done, by `<unit>/<lesson>`. */
  lessonsDone: Record<string, string>;
  attempts: TAttempt[];
  labs: Record<string, TLabProgress>;
  practicals: TPractical[];
  /** Records that the lab passed, in the design or deployed; the first time is kept. */
  labPassed: (lab: string, where: "design" | "deployed") => void;
  /** Starts a practical exam on a lab; returns its ID. */
  startPractical: (lab: string, minutes: number) => string;
  /** Grades the design once: at Finish, or when time runs out. */
  gradePractical: (id: string, design: TScore) => void;
  /** The deployed stack's score, after grading; a later check replaces it. */
  practicalDeployed: (id: string, deployed: TScore) => void;
  setLessonDone: (key: string, done: boolean) => void;
  /** Starts an attempt on these questions, in this order; returns its ID. Exam mode needs the time limit. */
  startAttempt: (setId: string, order: string[], exam?: { minutes: number }) => string;
  /** Submitting again replaces the earlier answer. */
  answer: (attempt: string, question: string, picks: number[]) => void;
  finish: (attempt: string) => void;
  removeAttempt: (attempt: string) => void;
};

const now = () => new Date().toISOString();

const randomPart = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10));

function edit(attempts: TAttempt[], id: string, change: (a: TAttempt) => TAttempt): { attempts: TAttempt[] } | Record<string, never> {
  if (!attempts.some((a) => a.id === id)) return {};
  return { attempts: attempts.map((a) => (a.id === id ? { ...change(a), updatedAt: now() } : a)) };
}

/** What is stored may be from another version of the console, or edited by hand: what doesn't parse is dropped. */
function storedState(value: unknown): Pick<TCourseState, "lessonsDone" | "attempts" | "labs" | "practicals"> {
  const v = (value ?? {}) as { lessonsDone?: unknown; attempts?: unknown; labs?: unknown; practicals?: unknown };
  const labs = z.record(z.string(), labProgressSchema).safeParse(v.labs);
  const practicals = Array.isArray(v.practicals) ? v.practicals.flatMap((p) => (practicalSchema.safeParse(p).success ? [p as TPractical] : [])) : [];
  const lessonsDone = z.record(z.string(), z.string()).safeParse(v.lessonsDone);
  const attempts = Array.isArray(v.attempts)
    ? v.attempts.flatMap((a) => {
        const parsed = attemptSchema.safeParse(a);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  return {
    lessonsDone: lessonsDone.success ? lessonsDone.data : {},
    attempts: attempts.slice(0, MAX_ATTEMPTS),
    labs: labs.success ? labs.data : {},
    practicals: practicals.slice(0, MAX_PRACTICALS),
  };
}

export const useCourseStore = create<TCourseState>()(
  devtools(
    persist(
      (set) => ({
        lessonsDone: {},
        attempts: [],
        labs: {},
        practicals: [],
        labPassed: (lab, where) =>
          set(
            ({ labs }) => {
              const key = where === "design" ? "designAt" : "deployedAt";
              if (labs[lab]?.[key]) return {};
              return { labs: { ...labs, [lab]: { ...labs[lab], [key]: now() } } };
            },
            false,
            "course/labPassed",
          ),
        startPractical: (lab, minutes) => {
          const id = `${lab}.${randomPart()}`;
          const start = new Date();
          const practical: TPractical = { id, lab, startedAt: start.toISOString(), endsAt: new Date(start.getTime() + minutes * 60_000).toISOString(), gradedAt: null, design: null, deployed: null };
          set(({ practicals }) => ({ practicals: [practical, ...practicals].slice(0, MAX_PRACTICALS) }), false, "course/startPractical");
          return id;
        },
        gradePractical: (id, design) =>
          set(({ practicals }) => ({ practicals: practicals.map((p) => (p.id === id && !p.gradedAt ? { ...p, gradedAt: now(), design } : p)) }), false, "course/gradePractical"),
        practicalDeployed: (id, deployed) =>
          set(({ practicals }) => ({ practicals: practicals.map((p) => (p.id === id && p.gradedAt ? { ...p, deployed } : p)) }), false, "course/practicalDeployed"),
        setLessonDone: (key, done) =>
          set(
            ({ lessonsDone }) => {
              const next = { ...lessonsDone };
              if (done) next[key] = lessonsDone[key] ?? now();
              else delete next[key];
              return { lessonsDone: next };
            },
            false,
            "course/setLessonDone",
          ),
        startAttempt: (setId, order, exam) => {
          const id = attemptId(setId, randomPart());
          const start = new Date();
          const at = start.toISOString();
          const attempt: TAttempt = {
            id,
            setId,
            startedAt: at,
            updatedAt: at,
            finishedAt: null,
            order,
            answers: {},
            first: {},
            mode: exam ? "exam" : "practice",
            endsAt: exam ? new Date(start.getTime() + exam.minutes * 60_000).toISOString() : null,
          };
          set(({ attempts }) => ({ attempts: [attempt, ...attempts].slice(0, MAX_ATTEMPTS) }), false, "course/startAttempt");
          return id;
        },
        answer: (attempt, question, picks) =>
          set(
            ({ attempts }) =>
              edit(attempts, attempt, (a) => {
                if (a.finishedAt) return a;
                const sorted = [...picks].sort((x, y) => x - y);
                // In exam mode a pick is saved as it's made: only the final one counts, so there's no first answer.
                const first = a.mode === "practice" && !a.first[question] && sorted.length ? { ...a.first, [question]: sorted } : a.first;
                return { ...a, answers: { ...a.answers, [question]: sorted }, first };
              }),
            false,
            "course/answer",
          ),
        finish: (attempt) => set(({ attempts }) => edit(attempts, attempt, (a) => ({ ...a, finishedAt: a.finishedAt ?? now() })), false, "course/finish"),
        removeAttempt: (attempt) => set(({ attempts }) => ({ attempts: attempts.filter((a) => a.id !== attempt) }), false, "course/removeAttempt"),
      }),
      {
        name: COURSE_STORAGE_KEY,
        // Read from localStorage after the first render, so the server's HTML and the browser's first render agree.
        skipHydration: true,
        partialize: ({ lessonsDone, attempts, labs, practicals }) => ({ lessonsDone, attempts, labs, practicals }),
        merge: (stored, current) => ({ ...current, ...storedState(stored) }),
      },
    ),
    { name: "course-store" },
  ),
);

/** True once the saved progress is read: before that it's empty only because it isn't loaded yet. */
export function useCourseLoaded(): boolean {
  useEffect(() => {
    if (!useCourseStore.persist.hasHydrated()) void useCourseStore.persist.rehydrate();
  }, []);
  return useSyncExternalStore(
    (onChange) => useCourseStore.persist.onFinishHydration(onChange),
    () => useCourseStore.persist.hasHydrated(),
    () => false,
  );
}
