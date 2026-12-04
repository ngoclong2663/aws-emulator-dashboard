import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { QuizScreen } from "@/features/course/components/QuizScreen";
import { questionSet, unitBySlug, unitLabel, writtenUnits } from "@/features/course/content";
import { unitQuizSet } from "@/features/course/lib/links";

type PageProps = { params: Promise<{ unit: string }> };

export function generateStaticParams() {
  return writtenUnits()
    .filter((u) => questionSet(unitQuizSet(u.slug)))
    .map((u) => ({ unit: u.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const unit = unitBySlug((await params).unit);
  return { title: unit ? `${unitLabel(unit)}: quiz` : "Quiz" };
}

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function QuizFromParams({ params }: PageProps) {
  const set = questionSet(unitQuizSet((await params).unit));
  if (!set) notFound();
  return <QuizScreen set={set} />;
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense>
      <QuizFromParams params={params} />
    </Suspense>
  );
}
