import { Suspense } from "react";
import type { Metadata } from "next";

import { FunctionScreen } from "@/features/lambda/components/FunctionScreen";

type PageProps = { searchParams: Promise<{ name?: string }> };

export const metadata: Metadata = { title: "Function" };

/** The name is a query parameter, like a rule's. */
async function FromSearch({ searchParams }: PageProps) {
  const { name } = await searchParams;
  return <FunctionScreen key={name} name={name ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
