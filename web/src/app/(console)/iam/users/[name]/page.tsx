import { Suspense } from "react";
import type { Metadata } from "next";

import { UserScreen } from "@/features/iam/components/IamDetailScreens";

type UserPageProps = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: UserPageProps): Promise<Metadata> {
  return { title: decodeURIComponent((await params).name) };
}

async function UserFromParams({ params }: UserPageProps) {
  return <UserScreen name={decodeURIComponent((await params).name)} />;
}

export default function UserPage({ params }: UserPageProps) {
  return (
    <Suspense>
      <UserFromParams params={params} />
    </Suspense>
  );
}
