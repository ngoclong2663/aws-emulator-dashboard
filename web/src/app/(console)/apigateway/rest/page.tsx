import { Suspense } from "react";
import type { Metadata } from "next";

import { RestApiScreen } from "@/features/apigateway/components/RestApiScreen";

type RestApiPageProps = { searchParams: Promise<{ id?: string }> };

export const metadata: Metadata = { title: "REST API" };

async function ApiFromSearch({ searchParams }: RestApiPageProps) {
  return <RestApiScreen id={(await searchParams).id ?? ""} />;
}

export default function RestApiPage({ searchParams }: RestApiPageProps) {
  return (
    <Suspense>
      <ApiFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
