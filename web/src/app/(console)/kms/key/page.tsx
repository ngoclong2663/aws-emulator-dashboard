import { Suspense } from "react";
import type { Metadata } from "next";

import { KeyScreen } from "@/features/kms/components/KeyScreen";

type PageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "Key" };

/** A key ID, key ARN or alias: a query parameter, since an ARN or alias holds slashes and colons. */
async function FromSearch({ searchParams }: PageProps) {
  const { id } = await searchParams;
  return <KeyScreen id={id ?? ""} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
