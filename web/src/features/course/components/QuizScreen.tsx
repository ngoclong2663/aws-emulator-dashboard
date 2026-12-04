"use client";

import { useState } from "react";
import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { FormDialog } from "@/components/console/FormDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

import { clock } from "../hooks/use-lab-checklist";
import { pickCount, useQuiz } from "../hooks/use-quiz";
import { COURSE_HREF } from "../lib/links";
import type { TQuestionSet } from "../model/types";
import { Explanation } from "./Explanation";
import { QuestionCard } from "./QuestionCard";

function Figure({ label, value, tone }: { label: string; value: string; tone?: "positive" | "negative" }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="text-counter">{label}</span>
      <span className={tone === "positive" ? "num font-bold text-positive" : tone === "negative" ? "num font-bold text-negative" : "num font-bold"}>{value}</span>
    </div>
  );
}

function intro(set: TQuestionSet, examMode: boolean, started: boolean): string {
  if (set.kind === "exam" && !started) return `${set.questions.length} questions of its own, split by the exam's domain weights. Take it in exam mode or practice mode.`;
  if (examMode) return `${set.questions.length} questions and ${set.minutes} minutes, as in the exam. Nothing is marked until you finish: then review every answer with its explanation.`;
  if (set.kind === "missed") return "The questions you answered wrong, until you answer each one right in two separate attempts. Submit marks each answer, as in a quiz.";
  return `${set.questions.length} questions, in a new order each attempt. Submit an answer to see if it's right; submitting again replaces it. Then finish and review every mistake with its explanation.`;
}

/** A practice exam with no attempt running: practice mode or exam mode. */
function StartExam({ set, onStart }: { set: TQuestionSet; onStart: (mode: "practice" | "exam") => void }) {
  return (
    <ConsoleContainer title="Start an attempt" description="Each attempt shows the questions in a new order and is kept, with its answers, for review.">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col items-start gap-2 rounded-lg border border-border p-4">
          <p className="font-bold">Exam mode</p>
          <p className="max-w-[65ch] text-muted-foreground">
            {set.minutes} minutes, no Submit and no explanations until the end, like the real exam. When the time runs out, the attempt finishes with what you answered.
          </p>
          <ConsoleButton variant="primary" onClick={() => onStart("exam")}>
            Start in exam mode
          </ConsoleButton>
        </div>
        <div className="flex flex-col items-start gap-2 rounded-lg border border-border p-4">
          <p className="font-bold">Practice mode</p>
          <p className="max-w-[65ch] text-muted-foreground">No clock. Submit marks each answer and View explanation tells you why, as in a unit quiz.</p>
          <ConsoleButton onClick={() => onStart("practice")}>Start in practice mode</ConsoleButton>
        </div>
      </div>
    </ConsoleContainer>
  );
}

/** The test page: every question at once, in a random order, with the score (or, in exam mode, the clock) at the top. */
export function QuizScreen({ set }: { set: TQuestionSet }) {
  const q = useQuiz(set);
  const [confirming, setConfirming] = useState(false);
  const submitted = q.score.correct + q.score.incorrect;
  const unanswered = q.questions.length - q.answered;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: set.backLabel, href: set.backHref }, { label: set.crumb }]} />
      <div>
        <h1 className="text-2xl leading-8 font-bold">{set.title}</h1>
        <p className="mt-0.5 max-w-[75ch] text-muted-foreground">{intro(set, q.examMode, Boolean(q.attempt))}</p>
      </div>

      {q.needsStart ? <StartExam set={set} onStart={q.start} /> : null}

      {q.nothingMissed ? (
        <ConsoleAlert type="info" title="Nothing to review here">
          Every question you missed in this set has since been answered right twice.{" "}
          <Link href={set.backHref} className="font-bold text-link hover:underline">
            Back to missed questions
          </Link>
        </ConsoleAlert>
      ) : null}

      {q.attempt ? (
        <div
          role="status"
          aria-label={q.examMode ? "Exam progress" : "Score"}
          className="z-10 md:sticky md:top-[calc(var(--shell-top)+2.5rem)] flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-container border border-border bg-card px-5 py-3"
        >
          {q.examMode ? (
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <Figure label="Answered" value={`${q.answered} / ${q.questions.length}`} />
              <Figure label="Time left" value={clock(q.left)} />
            </div>
          ) : (
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <Figure label="Score" value={`${q.score.correct} / ${q.score.total}`} />
              <Figure label="Correct" value={String(q.score.correct)} tone="positive" />
              <Figure label="Incorrect" value={String(q.score.incorrect)} tone="negative" />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {q.examMode ? null : <ConsoleButton onClick={q.startOver}>Start over</ConsoleButton>}
            {q.examMode ? (
              <ConsoleButton variant="primary" onClick={() => setConfirming(true)}>
                Finish the exam
              </ConsoleButton>
            ) : (
              <ConsoleButton variant="primary" disabled={submitted === 0} onClick={q.finishAndReview}>
                Finish and review
              </ConsoleButton>
            )}
          </div>
        </div>
      ) : null}

      {!q.loaded ? (
        <Skeleton className="h-64 w-full" />
      ) : q.attempt ? (
        <div className="flex flex-col gap-5">
          {q.questions.map((question, i) => {
            const picks = q.picksOf(question.id);
            if (q.examMode) return <QuestionCard key={question.id} number={i + 1} question={question} picks={picks} marked={false} hideTags onToggle={(index) => q.toggle(question, index)} />;
            const draft = q.isDraft(question.id);
            return (
              <QuestionCard
                key={question.id}
                number={i + 1}
                question={question}
                picks={picks}
                marked={!draft}
                onToggle={(index) => q.toggle(question, index)}
                onSubmit={() => q.submit(question)}
                canSubmit={draft && picks.length === pickCount(question)}
                onExplain={() => q.setExplaining(question.id)}
              />
            );
          })}
        </div>
      ) : null}

      <Dialog open={q.explaining !== null} onOpenChange={(open) => !open && q.setExplaining(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Question {q.explainingNumber}: explanation</DialogTitle>
          </DialogHeader>
          {q.explaining ? <Explanation question={q.explaining} lesson={q.explaining.lesson ? set.lessons[q.explaining.lesson] : undefined} /> : null}
        </DialogContent>
      </Dialog>

      {confirming ? (
        <FormDialog
          title="Finish the exam?"
          description={unanswered ? `${unanswered} of ${q.questions.length} questions are unanswered: they count as wrong.` : "Every question is answered."}
          submitLabel="Finish and review"
          pending={false}
          onSubmit={(e) => {
            e.preventDefault();
            setConfirming(false);
            q.finishAndReview();
          }}
          onClose={() => setConfirming(false)}
        >
          <p>The time left doesn&apos;t count for anything. Once finished, the answers can&apos;t be changed.</p>
        </FormDialog>
      ) : null}
    </PageContent>
  );
}
