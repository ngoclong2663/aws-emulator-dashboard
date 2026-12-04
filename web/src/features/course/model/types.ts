import type { TQuestion } from "./schema";

/** A lesson as the pages link to it. */
export type TLessonLink = { id: string; title: string; href: string };

/** What a test page and its results page need: the questions and where to read up on them. */
export type TQuestionSet = {
  id: string;
  title: string;
  /** Where "Back" goes: the unit. */
  backHref: string;
  backLabel: string;
  /** Where a new attempt starts: the quiz page. */
  retryHref: string;
  questions: TQuestion[];
  /** The lessons the questions point to, by lesson ID. */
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
