import { Suspense } from "react";
import type { Metadata } from "next";

import { LabDesignScreen } from "@/features/course/components/LabDesignScreen";
import { labBrief } from "@/features/course/content";
import { DesignScreen } from "@/features/designer/components/DesignScreen";
import { DESIGN_VIEWS, type TDesignView } from "@/features/designer/lib/links";

type PageProps = { searchParams: Promise<{ name?: string; view?: string; lab?: string; practical?: string }> };

export const metadata: Metadata = { title: "Design" };

/**
 * ?name=shop opens the design; &view=diagram shows its diagram, &view=cost its cost. &lab=<id>
 * adds a course lab's requirements above it (&practical=<attempt>: as a practical exam).
 */
async function FromSearch({ searchParams }: PageProps) {
  const { name, view, lab: labId, practical } = await searchParams;
  const known = (DESIGN_VIEWS.find((v) => v === view) ?? "design") as TDesignView;
  // The designer gets the lab without its solution.
  const lab = labId ? labBrief(labId) : null;
  if (lab) return <LabDesignScreen name={name ?? ""} view={known} lab={lab} practicalId={practical || null} />;
  return <DesignScreen name={name ?? ""} view={known} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
