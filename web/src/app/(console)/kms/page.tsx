import { Suspense } from "react";
import type { Metadata } from "next";

import { KeysScreen } from "@/features/kms/components/KeysScreen";

type PageProps = { searchParams: Promise<{ managed?: string }> };

export const metadata: Metadata = { title: "Keys" };

async function FromSearch({ searchParams }: PageProps) {
  const { managed } = await searchParams;
  return <KeysScreen managed={managed === "aws"} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense>
      <FromSearch searchParams={searchParams} />
    </Suspense>
  );
}
