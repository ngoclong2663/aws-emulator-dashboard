import { Suspense } from "react";
import type { Metadata } from "next";

import { DesignScreen } from "@/features/designer/components/DesignScreen";
import { DESIGN_VIEWS, type TDesignView } from "@/features/designer/lib/links";

type PageProps = { searchParams: Promise<{ name?: string; view?: string }> };

export const metadata: Metadata = { title: "Design" };

/** ?name=shop opens the design; &view=diagram shows its diagram, &view=cost its cost. */
async function FromSearch({ searchParams }: PageProps) {
  const { name, view } = await searchParams;
  const known = DESIGN_VIEWS.find((v) => v === view);
  return <DesignScreen name={name ?? ""} view={(known ?? "design") as TDesignView} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
