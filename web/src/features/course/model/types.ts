import type { TQuestion } from "./schema";

/** A lesson as the pages link to it. */
export type TLessonLink = { id: string; title: string; href: string };

/** What a test page and its results page need: the questions and where to read up on them. */
export type TQuestionSet = {
  id: string;
  /** A unit's quiz, a practice exam (which can be taken in exam mode), or a set's missed questions. */
  kind: "quiz" | "exam" | "missed";
  title: string;
  /** The last breadcrumb: "Quiz", the exam's title, "Missed questions". */
  crumb: string;
  /** A practice exam's time limit in exam mode. */
  minutes: number | null;
  /** Where "Back" goes: the unit. */
  backHref: string;
  backLabel: string;
  /** Where a new attempt starts: the quiz page. */
  retryHref: string;
  questions: TQuestion[];
  /** The lessons the questions point to, by the question's `lesson` (`<unit>/<lesson>` in a practice exam). */
  lessons: Record<string, TLessonLink>;
  /** The exam's domain names, by number. */
  domains: Record<number, string>;
};

/** A unit as the course page lists it: written or still to come. */
export type TUnitSummary = {
  number: number;
  slug: string;
  title: string;
  tasks: string[];
  /** Empty when the unit isn't written yet. */
  lessons: TLessonLink[];
  quizSet: string | null;
  questions: number;
};
