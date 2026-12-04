"use client";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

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

/** The test page: every question at once, in a random order, with the score at the top. */
export function QuizScreen({ set }: { set: TQuestionSet }) {
  const q = useQuiz(set);
  const answered = q.score.correct + q.score.incorrect;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: set.backLabel, href: set.backHref }, { label: "Quiz" }]} />
      <div>
        <h1 className="text-2xl leading-8 font-bold">{set.title}</h1>
        <p className="mt-0.5 max-w-[75ch] text-muted-foreground">
          {set.questions.length} questions, in a new order each attempt. Submit an answer to see if it&apos;s right; submitting again replaces it. Then finish and review every mistake with its explanation.
        </p>
      </div>

      <div
        role="status"
        aria-label="Score"
        className="z-10 md:sticky md:top-[calc(var(--shell-top)+2.5rem)] flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-container border border-border bg-card px-5 py-3"
      >
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <Figure label="Score" value={`${q.score.correct} / ${q.score.total}`} />
          <Figure label="Correct" value={String(q.score.correct)} tone="positive" />
          <Figure label="Incorrect" value={String(q.score.incorrect)} tone="negative" />
        </div>
        <div className="flex flex-wrap gap-2">
          <ConsoleButton disabled={!q.attempt} onClick={q.startOver}>
            Start over
          </ConsoleButton>
          <ConsoleButton variant="primary" disabled={!q.attempt || answered === 0} onClick={q.finishAndReview}>
            Finish and review
          </ConsoleButton>
        </div>
      </div>

      {!q.attempt ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="flex flex-col gap-5">
          {q.questions.map((question, i) => {
            const picks = q.picksOf(question.id);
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
      )}

      <Dialog open={q.explaining !== null} onOpenChange={(open) => !open && q.setExplaining(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Question {q.explainingNumber}: explanation</DialogTitle>
          </DialogHeader>
          {q.explaining ? <Explanation question={q.explaining} lesson={q.explaining.lesson ? set.lessons[q.explaining.lesson] : undefined} /> : null}
        </DialogContent>
      </Dialog>
    </PageContent>
  );
}
