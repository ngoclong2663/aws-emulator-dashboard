import { Suspense } from "react";
import type { Metadata } from "next";

import { HttpApiScreen } from "@/features/apigateway/components/HttpApiScreen";

type HttpApiPageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "HTTP API" };

async function ApiFromSearch({ searchParams }: HttpApiPageProps) {
  return <HttpApiScreen id={(await searchParams).id ?? ""} />;
}

export default function HttpApiPage({ searchParams }: HttpApiPageProps) {
  return (
    <Suspense>
      <ApiFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
