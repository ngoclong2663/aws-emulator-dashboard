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

export const labHref = (lab: string) => `${COURSE_HREF}/labs/${lab}`;
export const PRACTICAL_HREF = `${COURSE_HREF}/practical`;

/** The design a lab is done in, and the one a practical exam is. Both fit the designer's 32 characters (lab IDs are at most 27). */
export const labDesignName = (lab: string) => `lab-${lab}`;
export const examDesignName = (lab: string) => `exam-${lab}`;

export const EXAMS_HREF = `${COURSE_HREF}/exam`;
export const examHref = (exam: string) => `${EXAMS_HREF}/${exam}`;
/** The question set of a practice exam. */
export const examSet = (exam: string) => `exam-${exam}`;

export const MISSED_HREF = `${COURSE_HREF}/missed`;
/** The missed questions of a question set (a unit's quiz or a practice exam), practised on their own. */
export const missedSet = (set: string) => `missed-${set}`;
export const missedHref = (set: string) => `${MISSED_HREF}/${set}`;
