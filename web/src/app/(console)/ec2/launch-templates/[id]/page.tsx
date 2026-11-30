import { Suspense } from "react";
import type { Metadata } from "next";

import { TemplateScreen } from "@/features/ec2/components/TemplatesScreens";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Launch template" };

/** Reads the route params inside Suspense so the shell can prerender (Next.js 16). */
async function FromParams({ params }: PageProps) {
  return <TemplateScreen id={decodeURIComponent((await params).id)} />;
}

export default function TemplatePage({ params }: PageProps) {
  return (
    <Suspense>
      <FromParams params={params} />
    </Suspense>
  );
}
