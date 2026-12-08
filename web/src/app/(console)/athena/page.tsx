import { Suspense } from "react";
import type { Metadata } from "next";

import { EditorScreen } from "@/features/athena/components/EditorScreen";

type EditorPageProps = { searchParams: Promise<{ sql?: string; database?: string; workgroup?: string }> };

export const metadata: Metadata = { title: "Query editor" };

async function EditorFromSearch({ searchParams }: EditorPageProps) {
  const q = await searchParams;
  return <EditorScreen key={`${q.sql ?? ""}|${q.database ?? ""}|${q.workgroup ?? ""}`} sql={q.sql ?? ""} database={q.database ?? ""} workgroup={q.workgroup ?? ""} />;
}

export default function EditorPage({ searchParams }: EditorPageProps) {
  return (
    <Suspense>
      <EditorFromSearch searchParams={searchParams} />
    </Suspense>
  );
}
