"use client";

import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { useCourseStore } from "@/store/course-store";

import { useUnitProgress } from "../hooks/use-unit-progress";
import { COURSE_HREF } from "../lib/links";
import type { TAnswerKey } from "../model/score";
import type { TLessonLink } from "../model/types";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";
const primaryLinkClass =
  "inline-flex h-8 items-center rounded-lg border border-button bg-button px-4 font-bold text-button-ink hover:border-button-hover hover:bg-button-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export type TUnitPageData = {
  slug: string;
  label: string;
  summary: string;
  tasks: { id: string; name: string }[];
  lessons: (TLessonLink & { minutes: number })[];
  quiz: { href: string; setId: string; questions: number; answerKey: TAnswerKey } | null;
  labs: { id: string; title: string; href: string; minutes: number }[];
};

type TRow = { id: string; title: string; href: string; minutes: number | null; kind: "lesson" | "quiz" | "lab" };

/** A unit: its lessons, its quiz, and how far the learner got. */
export function UnitScreen({ unit }: { unit: TUnitPageData }) {
  const p = useUnitProgress(unit.slug, unit.lessons, unit.quiz ? { setId: unit.quiz.setId, answerKey: unit.quiz.answerKey } : null);
  const rows: TRow[] = [
    ...unit.lessons.map((l) => ({ id: l.id, title: l.title, href: l.href, minutes: l.minutes, kind: "lesson" as const })),
    ...(unit.quiz ? [{ id: "quiz", title: `Quiz: ${unit.quiz.questions} questions`, href: unit.quiz.href, minutes: null, kind: "quiz" as const }] : []),
    ...unit.labs.map((l) => ({ id: `lab-${l.id}`, title: `Lab: ${l.title}`, href: l.href, minutes: l.minutes, kind: "lab" as const })),
  ];
  const labProgress = useCourseStore((s) => s.labs);
  const next = p.nextLesson?.href ?? unit.quiz?.href ?? unit.lessons[0]?.href ?? COURSE_HREF;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: unit.label }]} />
      <ConsoleContainer
        level={1}
        title={unit.label}
        description={<span className="block max-w-[75ch]">{unit.summary}</span>}
        actions={
          p.loaded ? (
            <Link href={next} className={primaryLinkClass}>
              {p.done === 0 ? "Start the unit" : p.nextLesson ? `Continue: ${p.nextLesson.title}` : "Take the quiz"}
            </Link>
          ) : null
        }
      >
        {unit.tasks.length ? (
          <div>
            <p className="font-bold">Exam task statements</p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {unit.tasks.map((t) => (
                <li key={t.id}>
                  <span className="num">{t.id}</span> {t.name}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-muted-foreground">This unit is about the exam itself, so it covers no task statement.</p>
        )}
      </ConsoleContainer>

      <ConsoleContainer title="Contents" counter={`(${rows.length})`}>
        <SimpleTable<TRow>
          rows={rows}
          keyOf={(r) => r.id}
          empty="Nothing here yet."
          columns={[
            {
              header: "Step",
              cell: (r) => (
                <Link href={r.href} className={linkClass}>
                  {r.title}
                </Link>
              ),
            },
            { header: "Time", numeric: true, cell: (r) => (r.minutes ? `${r.minutes} min` : "-") },
            {
              header: "Status",
              cell: (r) =>
                !p.loaded ? null : r.kind === "lab" ? (
                  labProgress[r.id.slice(4)]?.deployedAt ? (
                    <StatusIndicator type="success">Deployed and passed</StatusIndicator>
                  ) : labProgress[r.id.slice(4)]?.designAt ? (
                    <StatusIndicator type="info">Design passed</StatusIndicator>
                  ) : (
                    <StatusIndicator type="stopped">Not done</StatusIndicator>
                  )
                ) : r.kind === "quiz" ? (
                  p.best ? (
                    <StatusIndicator type="success">{`Best ${p.best.correct} / ${p.best.total}`}</StatusIndicator>
                  ) : (
                    <StatusIndicator type="stopped">Not taken</StatusIndicator>
                  )
                ) : p.isDone(r.id) ? (
                  <StatusIndicator type="success">Done</StatusIndicator>
                ) : (
                  <StatusIndicator type="stopped">Not done</StatusIndicator>
                ),
            },
          ]}
        />
      </ConsoleContainer>
    </PageContent>
  );
}
