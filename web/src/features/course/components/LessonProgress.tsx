"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheckIcon, CircleIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { cn } from "@/lib/utils";

import { useUnitProgress } from "../hooks/use-unit-progress";
import type { TLessonLink } from "../model/types";

type TLessonProgressProps = {
  unit: string;
  unitLabel: string;
  unitHref: string;
  lessons: TLessonLink[];
  current: string;
  quiz: { href: string; questions: number } | null;
};

/** The unit's lessons beside a lesson, with a tick for each one done. */
export function LessonAside({ unit, unitLabel, unitHref, lessons, current, quiz }: TLessonProgressProps) {
  const p = useUnitProgress(unit, lessons, null);
  return (
    <ConsoleContainer title={<span className="text-base">In this unit</span>} description={<Link href={unitHref} className="text-link hover:underline">{unitLabel}</Link>}>
      <nav aria-label="Lessons in this unit">
        <ol className="flex flex-col gap-1">
          {lessons.map((l) => {
            const done = p.isDone(l.id);
            const Icon = done ? CircleCheckIcon : CircleIcon;
            return (
              <li key={l.id}>
                <Link
                  href={l.href}
                  aria-current={l.id === current ? "page" : undefined}
                  className={cn("flex items-start gap-2 rounded-md px-2 py-1 hover:bg-accent", l.id === current ? "font-bold text-foreground" : "text-link")}
                >
                  <Icon aria-label={done ? "Done" : "Not done"} className={cn("mt-0.5 size-4 shrink-0", done ? "text-positive" : "text-counter")} />
                  <span>{l.title}</span>
                </Link>
              </li>
            );
          })}
          {quiz ? (
            <li>
              <Link href={quiz.href} className="flex items-start gap-2 rounded-md px-2 py-1 text-link hover:bg-accent">
                <CircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-counter" />
                <span>Quiz: {quiz.questions} questions</span>
              </Link>
            </li>
          ) : null}
        </ol>
      </nav>
    </ConsoleContainer>
  );
}

/** Below a lesson: back, and "Mark as done" that moves on to the next lesson or the quiz. */
export function LessonFooter({ unit, lessons, current, quiz, unitHref }: TLessonProgressProps) {
  const router = useRouter();
  const p = useUnitProgress(unit, lessons, null);
  const index = lessons.findIndex((l) => l.id === current);
  const previous = lessons[index - 1];
  const nextLesson = lessons[index + 1];
  const next = nextLesson ? { label: nextLesson.title, href: nextLesson.href } : quiz ? { label: "the quiz", href: quiz.href } : { label: "the unit", href: unitHref };
  const done = p.isDone(current);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        {previous ? (
          <Link href={previous.href} className="font-bold text-link hover:underline">
            Previous: {previous.title}
          </Link>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-counter">Next: {next.label}</span>
        {done ? (
          <ConsoleButton variant="link" onClick={() => p.setDone(current, false)}>
            Mark as not done
          </ConsoleButton>
        ) : null}
        <ConsoleButton
          variant="primary"
          disabled={!p.loaded}
          onClick={() => {
            p.setDone(current, true);
            router.push(next.href);
          }}
        >
          {done ? "Continue" : "Mark as done and continue"}
        </ConsoleButton>
      </div>
    </div>
  );
}
