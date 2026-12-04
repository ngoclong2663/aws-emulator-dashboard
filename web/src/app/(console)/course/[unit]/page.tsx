import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { type TUnitPageData, UnitScreen } from "@/features/course/components/UnitScreen";
import { allLabs, COURSE, lessonLinks, questionSet, unitBySlug, unitLabel, writtenUnits } from "@/features/course/content";
import { labHref, PRACTICAL_HREF, quizHref, unitQuizSet } from "@/features/course/lib/links";
import { answerKeyOf } from "@/features/course/model/score";

type PageProps = { params: Promise<{ unit: string }> };

export function generateStaticParams() {
  return writtenUnits().map((u) => ({ unit: u.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const unit = unitBySlug((await params).unit);
  return { title: unit ? unitLabel(unit) : "Unit" };
}

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function UnitFromParams({ params }: PageProps) {
  const unit = unitBySlug((await params).unit);
  if (!unit) notFound();
  const set = questionSet(unitQuizSet(unit.slug));
  const links = lessonLinks(unit);
  const data: TUnitPageData = {
    slug: unit.slug,
    label: unitLabel(unit),
    summary: unit.summary,
    tasks: unit.tasks.flatMap((id) => COURSE.domains.flatMap((d) => d.tasks).filter((t) => t.id === id)),
    lessons: unit.lessons.map((l, i) => ({ ...(links[i] ?? { id: l.id, title: l.title, href: "" }), minutes: l.minutes })),
    quiz: set ? { href: quizHref(unit.slug), setId: set.id, questions: set.questions.length, answerKey: answerKeyOf(set.questions) } : null,
    labs: allLabs()
      .filter((l) => l.unit === unit.number)
      .map((l) => ({ id: l.id, title: l.title, href: l.practical ? PRACTICAL_HREF : labHref(l.id), minutes: l.practical?.minutes ?? l.minutes })),
  };
  return <UnitScreen unit={data} />;
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense>
      <UnitFromParams params={params} />
    </Suspense>
  );
}
