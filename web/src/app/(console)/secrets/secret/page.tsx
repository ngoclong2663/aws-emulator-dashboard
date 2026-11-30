import { Suspense } from "react";
import type { Metadata } from "next";

import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { SecretScreen } from "@/features/secrets/components/SecretScreen";

type SecretPageProps = { searchParams: Promise<{ id?: string | string[] }> };

export const metadata: Metadata = { title: "Secret" };

/** Secret names contain slashes, so the page takes them as ?id=. Retrieved values don't survive leaving the page. */
async function SecretFromSearch({ searchParams }: SecretPageProps) {
  const { id } = await searchParams;
  const value = typeof id === "string" ? id : "";
  return (
    <ResetOnLeave key={value}>
      <SecretScreen id={value} />
    </ResetOnLeave>
  );
}

export default function SecretPage({ searchParams }: SecretPageProps) {
  return (
    <Suspense>
      <SecretFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
