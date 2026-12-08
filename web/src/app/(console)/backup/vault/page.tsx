import { Suspense } from "react";
import type { Metadata } from "next";

import { VaultScreen } from "@/features/backup/components/VaultScreen";

type PageProps = { searchParams: Promise<{ name?: string }> };

export const metadata: Metadata = { title: "Backup vault" };

async function FromSearch({ searchParams }: PageProps) {
  const value = (await searchParams).name ?? "";
  return <VaultScreen key={value} name={value} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
