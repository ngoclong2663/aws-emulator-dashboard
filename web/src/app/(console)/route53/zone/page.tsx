import { Suspense } from "react";
import type { Metadata } from "next";

import { ZoneScreen } from "@/features/route53/components/ZoneScreen";

type PageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "Hosted zone" };

async function FromSearch({ searchParams }: PageProps) {
  const { id } = await searchParams;
  return <ZoneScreen id={id ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
