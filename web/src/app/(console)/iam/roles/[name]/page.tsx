import { Suspense } from "react";
import type { Metadata } from "next";

import { RoleScreen } from "@/features/iam/components/IamDetailScreens";

type RolePageProps = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: RolePageProps): Promise<Metadata> {
  return { title: decodeURIComponent((await params).name) };
}

async function RoleFromParams({ params }: RolePageProps) {
  return <RoleScreen name={decodeURIComponent((await params).name)} />;
}

export default function RolePage({ params }: RolePageProps) {
  return (
    <Suspense>
      <RoleFromParams params={params} />
    </Suspense>
  );
}
