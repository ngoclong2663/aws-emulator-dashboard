export const COURSE_HREF = "/course";

export const unitHref = (unit: string) => `${COURSE_HREF}/${unit}`;
export const lessonHref = (unit: string, lesson: string) => `${COURSE_HREF}/${unit}/${lesson}`;
export const quizHref = (unit: string) => `${COURSE_HREF}/${unit}/quiz`;
export const resultsHref = (attempt: string) => `${COURSE_HREF}/results/${encodeURIComponent(attempt)}`;

/** The question set of a unit's quiz. */
export const unitQuizSet = (unit: string) => `unit-${unit}`;

/** An attempt's ID starts with its question set's: `<set>.<random>`, so its results page knows which questions to load. */
export const attemptId = (set: string, random: string) => `${set}.${random}`;
export const setOfAttempt = (attempt: string) => attempt.split(".")[0] ?? "";

/** The key of a lesson in the progress store. */
export const lessonKey = (unit: string, lesson: string) => `${unit}/${lesson}`;
