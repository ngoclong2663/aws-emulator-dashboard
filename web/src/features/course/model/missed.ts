import { keyRight, type TAnswerKey, type TAnswers } from "./score";

/** What the deck needs of an attempt (the store's attempts have more). */
export type TAnsweredAttempt = {
  startedAt: string;
  finishedAt: string | null;
  mode: "practice" | "exam";
  answers: TAnswers;
  first: TAnswers;
};

/** A missed question: right this many times since it was last missed (it leaves the deck at RIGHT_TO_CLEAR). */
export type TMissed = { id: string; rightSince: number };

/** How many times in a row a missed question must be answered right, in separate attempts, to leave the deck. */
export const RIGHT_TO_CLEAR = 2;

/**
 * The missed-question deck: every question whose answer was wrong, until it's answered right
 * RIGHT_TO_CLEAR times in later attempts. In practice mode the first answer counts (submitting again
 * after seeing it marked doesn't clear a miss); in exam mode, the final answer of a finished attempt.
 */
export function missedQuestions(key: TAnswerKey, attempts: readonly TAnsweredAttempt[]): TMissed[] {
  const state = new Map<string, number>();
  const oldestFirst = [...attempts].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const attempt of oldestFirst) {
    if (attempt.mode === "exam" && !attempt.finishedAt) continue;
    const picks = attempt.mode === "exam" ? attempt.answers : { ...attempt.answers, ...attempt.first };
    for (const [id, chosen] of Object.entries(picks)) {
      if (!key[id] || !chosen.length) continue;
      if (!keyRight(key, id, chosen)) state.set(id, 0);
      else if (state.has(id)) {
        const right = (state.get(id) ?? 0) + 1;
        if (right >= RIGHT_TO_CLEAR) state.delete(id);
        else state.set(id, right);
      }
    }
  }
  return [...state].map(([id, rightSince]) => ({ id, rightSince }));
}
