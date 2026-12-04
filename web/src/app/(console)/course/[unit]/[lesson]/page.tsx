import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { LessonMarkdown } from "@/features/course/components/LessonMarkdown";
import { LessonAside, LessonFooter } from "@/features/course/components/LessonProgress";
import { lessonLinks, lessonOf, questionSet, unitLabel, writtenUnits } from "@/features/course/content";
import { COURSE_HREF, quizHref, unitHref, unitQuizSet } from "@/features/course/lib/links";

type PageProps = { params: Promise<{ unit: string; lesson: string }> };

export function generateStaticParams() {
  return writtenUnits().flatMap((u) => u.lessons.map((l) => ({ unit: u.slug, lesson: l.id })));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { unit, lesson } = await params;
  return { title: lessonOf(unit, lesson)?.lesson.title ?? "Lesson" };
}

/** A short label for a source link: its site and the page's name. */
function sourceLabel(url: string): string {
  const u = new URL(url);
  const last = u.pathname.split("/").filter(Boolean).at(-1) ?? "";
  return `${u.hostname.replace(/^www\./u, "")}${last ? `: ${last.replace(/\.html?$/u, "").replace(/[-_]/gu, " ")}` : ""}`;
}

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function LessonFromParams({ params }: PageProps) {
  const { unit: unitSlug, lesson: lessonId } = await params;
  const found = lessonOf(unitSlug, lessonId);
  if (!found) notFound();
  const { unit, lesson, body, index } = found;
  const set = questionSet(unitQuizSet(unit.slug));
  const progress = {
    unit: unit.slug,
    unitLabel: unitLabel(unit),
    unitHref: unitHref(unit.slug),
    lessons: lessonLinks(unit),
    current: lesson.id,
    quiz: set ? { href: quizHref(unit.slug), questions: set.questions.length } : null,
  };
  const facts = [`Lesson ${index + 1} of ${unit.lessons.length}`, `about ${lesson.minutes} min`, lesson.tasks.length ? `Tasks ${lesson.tasks.join(", ")}` : null].filter(Boolean).join(" · ");
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture course", href: COURSE_HREF }, { label: unitLabel(unit), href: unitHref(unit.slug) }, { label: lesson.title }]} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-5">
          <ConsoleContainer
            level={1}
            title={lesson.title}
            description={facts}
            footer={
              <div className="text-xs text-muted-foreground">
                <p className="font-bold text-foreground">Sources, checked on {lesson.checkedOn}</p>
                <ul className="mt-1 flex flex-col gap-0.5">
                  {lesson.refs.map((r) => (
                    <li key={r}>
                      <a href={r} target="_blank" rel="noreferrer" className="text-link hover:text-link-hover hover:underline">
                        {sourceLabel(r)}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            }
          >
            <article className="max-w-[860px]">
              <LessonMarkdown source={body} />
            </article>
          </ConsoleContainer>
          <LessonFooter {...progress} />
        </div>
        <aside className="lg:sticky lg:top-[calc(var(--shell-top)+3.5rem)]">
          <LessonAside {...progress} />
        </aside>
      </div>
    </PageContent>
  );
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense>
      <LessonFromParams params={params} />
    </Suspense>
  );
}
