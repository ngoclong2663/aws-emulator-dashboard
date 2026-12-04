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
import { type TLabProgress, type TPractical, useCourseStore } from "@/store/course-store";

import { type TAttemptRow, type TDomainReadiness, type TUnitProgress, useCourseProgress } from "../hooks/use-course-progress";
import { COURSE_HREF, EXAMS_HREF, labHref, MISSED_HREF, PRACTICAL_HREF, resultsHref, unitHref } from "../lib/links";
import type { TAnswerKey } from "../model/score";
import type { TUnitSummary } from "../model/types";
import type { TLabSummary } from "../content";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";
const primaryLinkClass =
  "inline-flex h-8 items-center rounded-lg border border-button bg-button px-4 font-bold text-button-ink hover:border-button-hover hover:bg-button-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

type TCourseScreenProps = {
  title: string;
  examName: string;
  /** "65 questions, 130 minutes". */
  examFormat: string;
  units: TUnitSummary[];
  domains: { number: number; name: string; weight: number }[];
  answerKey: TAnswerKey;
  setTitles: Record<string, string>;
  labs: TLabSummary[];
};

/** A lab's status: passed in the design, then deployed; a practical exam's best graded attempt. */
function LabStatus({ lab, progress, practicals }: { lab: TLabSummary; progress: TLabProgress | undefined; practicals: TPractical[] }) {
  if (lab.practical) {
    const graded = practicals.filter((a) => a.lab === lab.id && a.design);
    const best = graded.reduce<TPractical | null>((b, a) => (!b || (a.design?.passed ?? 0) > (b.design?.passed ?? 0) ? a : b), null);
    if (!best?.design) return <StatusIndicator type="stopped">Not taken</StatusIndicator>;
    return <StatusIndicator type={best.design.passed === best.design.total ? "success" : "info"}>{`Best ${best.design.passed} / ${best.design.total}`}</StatusIndicator>;
  }
  if (progress?.deployedAt) return <StatusIndicator type="success">Deployed and passed</StatusIndicator>;
  if (progress?.designAt) return <StatusIndicator type="info">Design passed</StatusIndicator>;
  return <StatusIndicator type="stopped">Not done</StatusIndicator>;
}

function UnitStatus({ unit }: { unit: TUnitProgress }) {
  if (unit.lessons.length === 0) return <StatusIndicator type="stopped">Coming later</StatusIndicator>;
  if (unit.done === unit.lessons.length && (!unit.quizSet || unit.best)) return <StatusIndicator type="success">Done</StatusIndicator>;
  if (unit.done > 0 || unit.best) return <StatusIndicator type="info">In progress</StatusIndicator>;
  return <StatusIndicator type="stopped">Not started</StatusIndicator>;
}

/** The course's home: the next step, readiness by domain, every unit, past attempts. */
export function CourseScreen({ title, examName, examFormat, units, domains, answerKey, setTitles, labs }: TCourseScreenProps) {
  const p = useCourseProgress({ units, domains, answerKey, setTitles });
  const labProgress = useCourseStore((s) => s.labs);
  const practicals = useCourseStore((s) => s.practicals);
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
              {
                label: "Missed questions",
                value: (
                  <Link href={MISSED_HREF} className={linkClass}>
                    <span className="num">{p.missed}</span> to review
                  </Link>
                ),
              },
              {
                label: "Practice exams",
                value: (
                  <Link href={EXAMS_HREF} className={linkClass}>
                    {examFormat}
                  </Link>
                ),
              },
              ...(p.writtenUnits < units.length ? [{ label: "Units written so far", value: <span className="num">{`${p.writtenUnits} of ${units.length}`}</span> }] : []),
              { label: "Progress is kept", value: "In this browser" },
            ]}
          />
        )}
      </ConsoleContainer>

      <ConsoleContainer title="Readiness by domain" description="From your latest answer to each quiz and practice exam question. The more you answer, the more it tells you.">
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

      <ConsoleContainer
        title="Labs"
        counter={`(${labs.length})`}
        description="Design it in the Architecture designer, where each requirement is ticked as you go; then deploy it to the emulator and check what you built."
      >
        <SimpleTable<TLabSummary>
          rows={labs}
          keyOf={(l) => l.id}
          empty="No labs yet."
          columns={[
            { header: "Unit", numeric: true, cell: (l) => l.unit },
            {
              header: "Lab",
              cell: (l) => (
                <Link href={l.practical ? PRACTICAL_HREF : labHref(l.id)} className={linkClass}>
                  {l.practical ? `Practical exam: ${l.title}` : l.title}
                </Link>
              ),
            },
            { header: "Tasks", cell: (l) => l.tasks.join(", ") },
            { header: "Time", numeric: true, cell: (l) => `${l.minutes} min` },
            { header: "Status", cell: (l) => (p.loaded ? <LabStatus lab={l} progress={labProgress[l.id]} practicals={practicals} /> : null) },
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
              { header: "Quiz or exam", cell: (a) => a.title },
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
