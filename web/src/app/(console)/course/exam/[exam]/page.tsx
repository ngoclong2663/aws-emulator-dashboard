import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { QuizScreen } from "@/features/course/components/QuizScreen";
import { examById, examSummaries, questionSet } from "@/features/course/content";
import { examSet } from "@/features/course/lib/links";

type PageProps = { params: Promise<{ exam: string }> };

export function generateStaticParams() {
  return examSummaries().map((e) => ({ exam: e.id }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return { title: examById((await params).exam)?.title ?? "Practice exam" };
}

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function ExamFromParams({ params }: PageProps) {
  const set = questionSet(examSet((await params).exam));
  if (!set) notFound();
  return <QuizScreen set={set} />;
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense>
      <ExamFromParams params={params} />
    </Suspense>
  );
}
