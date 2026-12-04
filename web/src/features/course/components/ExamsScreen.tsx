"use client";

import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { formatDateTime } from "@/lib/format";

import type { TExamSummary } from "../content";
import { type TExamAttemptRow, type TExamRow, useExams } from "../hooks/use-exams";
import { COURSE_HREF, examHref, resultsHref } from "../lib/links";
import type { TAnswerKey } from "../model/score";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

type ExamsScreenProps = { exams: TExamSummary[]; answerKey: TAnswerKey; quota: { domain: number; name: string; questions: number }[] };

/** The practice exams: each one's best score, and every attempt. */
export function ExamsScreen({ exams, answerKey, quota }: ExamsScreenProps) {
  const e = useExams(exams, answerKey);
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: "Practice exams" }]} />
      <ConsoleContainer
        level={1}
        title="Practice exams"
        description={
          <span className="block max-w-[75ch]">
            {`Each has ${exams[0]?.questions ?? 65} questions of its own (none is in a unit quiz), split like the exam: ${quota.map((d) => `${d.questions} on ${d.name.toLowerCase()}`).join(", ")}. Take one in exam mode (${exams[0]?.minutes ?? 130} minutes, nothing marked until the end) or practice mode. The score is correct out of total: the real exam's scaled score and pass mark can't be worked out from it.`}
          </span>
        }
      />
      <ConsoleContainer title="Exams" counter={`(${exams.length})`}>
        <SimpleTable<TExamRow>
          rows={e.exams}
          keyOf={(x) => x.id}
          empty="No practice exams yet."
          columns={[
            {
              header: "Exam",
              cell: (x) => (
                <Link href={examHref(x.id)} className={linkClass}>
                  {x.title}
                </Link>
              ),
            },
            { header: "Questions", numeric: true, cell: (x) => x.questions },
            { header: "Time (exam mode)", numeric: true, cell: (x) => `${x.minutes} min` },
            { header: "Attempts", numeric: true, cell: (x) => (e.loaded ? x.attempts : "-") },
            { header: "Best score", numeric: true, cell: (x) => (x.best ? `${x.best.correct} / ${x.best.total}` : "-") },
            {
              header: "Status",
              cell: (x) =>
                !e.loaded ? null : x.running ? (
                  <StatusIndicator type="info">In progress</StatusIndicator>
                ) : x.best ? (
                  <StatusIndicator type="success">Taken</StatusIndicator>
                ) : (
                  <StatusIndicator type="stopped">Not taken</StatusIndicator>
                ),
            },
          ]}
        />
      </ConsoleContainer>
      {e.loaded && e.attempts.length > 0 ? (
        <ConsoleContainer title="Attempts" counter={`(${e.attempts.length})`} description="Newest first. Review one to see every answer and why.">
          <SimpleTable<TExamAttemptRow>
            rows={e.attempts}
            keyOf={(a) => a.id}
            empty="No attempts."
            columns={[
              { header: "Exam", cell: (a) => a.title },
              { header: "Mode", cell: (a) => (a.mode === "exam" ? "Exam" : "Practice") },
              { header: "Started", cell: (a) => formatDateTime(a.startedAt) },
              { header: "Score", numeric: true, cell: (a) => `${a.score.correct} / ${a.score.total}` },
              { header: "Status", cell: (a) => (a.finished ? <StatusIndicator type="success">Finished</StatusIndicator> : <StatusIndicator type="info">In progress</StatusIndicator>) },
              {
                header: "Actions",
                cell: (a) => (
                  <div className="flex justify-end">
                    <Link href={a.finished ? resultsHref(a.id) : examHref(a.exam)} className={linkClass}>
                      {a.finished ? "Review" : "Continue"}
                    </Link>
                  </div>
                ),
              },
            ]}
          />
        </ConsoleContainer>
      ) : null}
    </PageContent>
  );
}
