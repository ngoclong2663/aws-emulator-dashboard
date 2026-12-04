import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { LabScreen } from "@/features/course/components/LabScreen";
import { LessonMarkdown } from "@/features/course/components/LessonMarkdown";
import { allLabs, COURSE, labById, labUnit } from "@/features/course/content";
import { PRACTICAL_HREF } from "@/features/course/lib/links";

type PageProps = { params: Promise<{ lab: string }> };

export function generateStaticParams() {
  return allLabs().map((l) => ({ lab: l.id }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const lab = labById((await params).lab);
  return { title: lab ? `Lab: ${lab.title}` : "Lab" };
}

async function LabFromParams({ params }: PageProps) {
  const lab = labById((await params).lab);
  if (!lab) notFound();
  // A practical exam's lab is done under time, from its own page.
  if (lab.practical) redirect(PRACTICAL_HREF);
  return (
    <LabScreen
      lab={{
        id: lab.id,
        title: lab.title,
        minutes: lab.minutes,
        region: lab.region,
        unit: labUnit(lab),
        tasks: lab.tasks.flatMap((id) => COURSE.domains.flatMap((d) => d.tasks).filter((t) => t.id === id)),
        requirements: lab.requirements.map((r) => r.text),
        solution: lab.solution.design,
      }}
      scenario={<LessonMarkdown source={lab.scenario} />}
      solutionNotes={<LessonMarkdown source={lab.solution.notes} />}
    />
  );
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense>
      <LabFromParams params={params} />
    </Suspense>
  );
}
