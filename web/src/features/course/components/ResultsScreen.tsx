"use client";

import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { RadioRow } from "@/components/console/RadioRow";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format";

import { type TResultsFilter, useResults } from "../hooks/use-results";
import { COURSE_HREF } from "../lib/links";
import type { TDomainScore } from "../model/score";
import type { TQuestionSet } from "../model/types";
import { Explanation } from "./Explanation";
import { QuestionCard } from "./QuestionCard";
import { linkButtonClass } from "./TryIt";

const FILTERS: { value: TResultsFilter; label: string }[] = [
  { value: "all", label: "All questions" },
  { value: "wrong", label: "Wrong only" },
  { value: "unanswered", label: "Unanswered" },
];

const percent = (correct: number, total: number) => (total ? `${Math.round((correct / total) * 100)}%` : "-");

/** Review one attempt: correct out of total, by domain, then every question with the explanation. */
export function ResultsScreen({ set, attemptId }: { set: TQuestionSet; attemptId: string }) {
  const r = useResults(set, attemptId);
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: set.backLabel, href: set.backHref }, { label: "Results" }]} />
      {!r.loaded ? (
        <Skeleton className="h-64 w-full" />
      ) : !r.attempt ? (
        <ConsoleAlert type="warning" title="This attempt isn't in this browser">
          Attempts are kept in the browser they were taken in. <Link href={set.retryHref} className="font-bold text-link hover:underline">Take the quiz</Link> to start a new one.
        </ConsoleAlert>
      ) : (
        <>
          <ConsoleContainer
            level={1}
            title={`Results: ${set.title}`}
            description={`Started ${formatDateTime(r.attempt.startedAt) ?? "-"}${r.attempt.finishedAt ? `, finished ${formatDateTime(r.attempt.finishedAt) ?? "-"}` : " (not finished)"}`}
            actions={
              <Link href={set.retryHref} className={linkButtonClass}>
                Try again
              </Link>
            }
          >
            <KeyValueGrid
              items={[
                { label: "Score", value: <span className="num text-2xl font-bold">{`${r.score.correct} / ${r.score.total}`}</span> },
                { label: "Correct", value: <span className="num font-bold text-positive">{r.score.correct}</span> },
                { label: "Incorrect", value: <span className="num font-bold text-negative">{r.score.incorrect}</span> },
                { label: "Unanswered", value: <span className="num">{r.score.unanswered}</span> },
              ]}
            />
          </ConsoleContainer>

          <ConsoleContainer title="By domain" description="Where to study next: the exam weighs the domains 30%, 26%, 24% and 20%.">
            <SimpleTable<TDomainScore>
              rows={r.domains}
              keyOf={(d) => String(d.domain)}
              empty="No questions."
              columns={[
                { header: "Domain", cell: (d) => `${d.domain}. ${set.domains[d.domain] ?? ""}` },
                { header: "Correct", numeric: true, cell: (d) => `${d.correct} / ${d.total}` },
                { header: "Share", numeric: true, cell: (d) => percent(d.correct, d.total) },
              ]}
            />
          </ConsoleContainer>

          <section className="flex flex-col gap-4" aria-label="Questions">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl leading-7 font-bold">
                Questions <span className="num font-normal text-counter">({r.rows.length})</span>
              </h2>
              <RadioRow label="Show" value={r.filter} options={FILTERS} onChange={r.setFilter} />
            </div>
            {r.rows.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">{r.filter === "wrong" ? "No wrong answers." : "Every question was answered."}</p>
            ) : (
              r.rows.map((row) => (
                <QuestionCard key={row.question.id} number={row.number} question={row.question} picks={row.picks} marked>
                  <div className="mt-4 border-t border-rule pt-4">
                    <Explanation question={row.question} lesson={row.question.lesson ? set.lessons[row.question.lesson] : undefined} />
                  </div>
                </QuestionCard>
              ))
            )}
          </section>
        </>
      )}
    </PageContent>
  );
}
