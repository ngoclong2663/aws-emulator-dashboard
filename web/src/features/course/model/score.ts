import type { TQuestion } from "./schema";

/** The learner's picks, by question ID: indexes into the question's options. */
export type TAnswers = Record<string, number[]>;

/** The indexes of a question's correct options. */
export const rightOptions = (question: TQuestion): number[] => question.options.flatMap((o, i) => (o.correct ? [i] : []));

const samePicks = (right: number[], picks: number[] | undefined) => Boolean(picks?.length) && picks?.length === right.length && right.every((i) => picks.includes(i));

/** Right when the picks are exactly the correct options. */
export function isRight(question: TQuestion, picks: number[] | undefined): boolean {
  return samePicks(rightOptions(question), picks);
}

/** Each question's domain and correct options, by ID: enough to score attempts without the questions. */
export type TAnswerKey = Record<string, { domain: number; right: number[] }>;

export const answerKeyOf = (questions: TQuestion[]): TAnswerKey => Object.fromEntries(questions.map((q) => [q.id, { domain: q.domain, right: rightOptions(q) }]));

/** Correct and answered counts of an attempt, by its answers and the key. Questions no longer in the key don't count. */
export function keyTally(key: TAnswerKey, order: string[], answers: TAnswers): TTally {
  const known = order.filter((id) => key[id]);
  let correct = 0;
  let incorrect = 0;
  for (const id of known) {
    const picks = answers[id];
    if (!picks?.length) continue;
    if (samePicks(key[id]?.right ?? [], picks)) correct += 1;
    else incorrect += 1;
  }
  return { correct, incorrect, unanswered: known.length - correct - incorrect, total: known.length };
}

/** Whether these picks answer the question right, by the key (false for an unknown question). */
export const keyRight = (key: TAnswerKey, id: string, picks: number[] | undefined): boolean => samePicks(key[id]?.right ?? [], picks);

export type TTally = { correct: number; incorrect: number; unanswered: number; total: number };

export function tally(questions: TQuestion[], answers: TAnswers): TTally {
  let correct = 0;
  let incorrect = 0;
  for (const q of questions) {
    const picks = answers[q.id];
    if (!picks?.length) continue;
    if (isRight(q, picks)) correct += 1;
    else incorrect += 1;
  }
  return { correct, incorrect, unanswered: questions.length - correct - incorrect, total: questions.length };
}

export type TDomainScore = { domain: number; correct: number; total: number };

/** Correct out of total, for each exam domain the questions cover. */
export function byDomain(questions: TQuestion[], answers: TAnswers): TDomainScore[] {
  const scores = new Map<number, TDomainScore>();
  for (const q of questions) {
    const score = scores.get(q.domain) ?? { domain: q.domain, correct: 0, total: 0 };
    score.total += 1;
    if (isRight(q, answers[q.id])) score.correct += 1;
    scores.set(q.domain, score);
  }
  return [...scores.values()].sort((a, b) => a.domain - b.domain);
}

/** A new random order (Fisher–Yates). */
export function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
