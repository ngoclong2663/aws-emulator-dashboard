"use client";

import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format";

import { type TAttemptRow, type TDomainReadiness, type TUnitProgress, useCourseProgress } from "../hooks/use-course-progress";
import { COURSE_HREF, resultsHref, unitHref } from "../lib/links";
import type { TAnswerKey } from "../model/score";
import type { TUnitSummary } from "../model/types";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";
const primaryLinkClass =
  "inline-flex h-8 items-center rounded-lg border border-button bg-button px-4 font-bold text-button-ink hover:border-button-hover hover:bg-button-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

type TCourseScreenProps = {
  title: string;
  examName: string;
  units: TUnitSummary[];
  domains: { number: number; name: string; weight: number }[];
  answerKey: TAnswerKey;
  setTitles: Record<string, string>;
};

function UnitStatus({ unit }: { unit: TUnitProgress }) {
  if (unit.lessons.length === 0) return <StatusIndicator type="stopped">Coming later</StatusIndicator>;
  if (unit.done === unit.lessons.length && (!unit.quizSet || unit.best)) return <StatusIndicator type="success">Done</StatusIndicator>;
  if (unit.done > 0 || unit.best) return <StatusIndicator type="info">In progress</StatusIndicator>;
  return <StatusIndicator type="stopped">Not started</StatusIndicator>;
}

/** The course's home: the next step, readiness by domain, every unit, past attempts. */
export function CourseScreen({ title, examName, units, domains, answerKey, setTitles }: TCourseScreenProps) {
  const p = useCourseProgress({ units, domains, answerKey, setTitles });
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: "Units" }]} />
      <ConsoleContainer
        level={1}
        title={title}
        description={<span className="block max-w-[75ch]">{`Prepares for the ${examName} exam: short lessons, hands-on steps on the emulator, and quizzes in the exam's format with the reason for every answer. Original content, not endorsed by AWS.`}</span>}
        actions={
          p.loaded && p.next ? (
            <Link href={p.next.href} className={primaryLinkClass}>
              {p.started ? `Continue: ${p.next.label}` : "Start the course"}
            </Link>
          ) : null
        }
      >
        {!p.loaded ? (
          <Skeleton className="h-12 w-full" />
        ) : (
          <KeyValueGrid
            items={[
              { label: "Lessons done", value: <span className="num">{`${p.lessons.done} / ${p.lessons.total}`}</span> },
              { label: "Questions answered", value: <span className="num">{p.answered}</span> },
              { label: "Units written so far", value: <span className="num">{`${p.writtenUnits} of ${units.length}`}</span> },
              { label: "Progress is kept", value: "In this browser" },
            ]}
          />
        )}
      </ConsoleContainer>

      <ConsoleContainer title="Readiness by domain" description="From your latest answer to each quiz question. The more you answer, the more it tells you.">
        <SimpleTable<TDomainReadiness>
          rows={domains.map((d) => p.readiness.find((r) => r.number === d.number) ?? { ...d, correct: 0, answered: 0 })}
          keyOf={(d) => String(d.number)}
          empty="No domains."
          columns={[
            { header: "Domain", cell: (d) => `${d.number}. ${d.name}` },
            { header: "Exam weight", numeric: true, cell: (d) => `${d.weight}%` },
            { header: "Correct", numeric: true, cell: (d) => (d.answered ? `${d.correct} / ${d.answered}` : "-") },
            { header: "Share", numeric: true, cell: (d) => (d.answered ? `${Math.round((d.correct / d.answered) * 100)}%` : "-") },
          ]}
        />
      </ConsoleContainer>

      <ConsoleContainer title="Units" counter={`(${units.length})`} description="Grouped by architecture problem. Units are added as they are written and checked.">
        <SimpleTable<TUnitProgress>
          rows={p.units}
          keyOf={(u) => u.slug}
          empty="No units."
          columns={[
            { header: "#", numeric: true, cell: (u) => u.number },
            {
              header: "Unit",
              cell: (u) =>
                u.lessons.length ? (
                  <Link href={unitHref(u.slug)} className={linkClass}>
                    {u.title}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{u.title}</span>
                ),
            },
            { header: "Tasks", cell: (u) => (u.tasks.length ? u.tasks.join(", ") : "-") },
            { header: "Lessons", numeric: true, cell: (u) => (u.lessons.length ? (p.loaded ? `${u.done} / ${u.lessons.length}` : u.lessons.length) : "-") },
            { header: "Best quiz", numeric: true, cell: (u) => (u.best ? `${u.best.correct} / ${u.best.total}` : "-") },
            { header: "Status", cell: (u) => (p.loaded ? <UnitStatus unit={u} /> : null) },
          ]}
        />
      </ConsoleContainer>

      {p.loaded && p.attempts.length > 0 ? (
        <ConsoleContainer title="Attempts" counter={`(${p.attempts.length})`} description="Newest first. Review one to see every answer and why.">
          <SimpleTable<TAttemptRow>
            rows={p.attempts}
            keyOf={(a) => a.id}
            empty="No attempts."
            columns={[
              { header: "Quiz", cell: (a) => a.title },
              { header: "Started", cell: (a) => formatDateTime(a.startedAt) },
              { header: "Score", numeric: true, cell: (a) => `${a.score.correct} / ${a.score.total}` },
              { header: "Status", cell: (a) => (a.finished ? <StatusIndicator type="success">Finished</StatusIndicator> : <StatusIndicator type="info">In progress</StatusIndicator>) },
              {
                header: "Actions",
                cell: (a) => (
                  <div className="flex justify-end">
                    <Link href={resultsHref(a.id)} className={linkClass}>
                      Review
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
