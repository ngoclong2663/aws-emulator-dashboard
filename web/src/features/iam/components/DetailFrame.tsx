"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs, type TCrumb } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";

type DetailFrameProps = {
  crumbs: TCrumb[];
  title: string;
  query: { error: Error | null; isError: boolean; isFetching: boolean; refetch: () => unknown; data?: unknown };
  backHref: string;
  backLabel: string;
  deleteButton?: ReactNode;
  children: ReactNode;
};

/** Breadcrumbs, title and the not-found / unavailable / loading states shared by the detail pages. */
export function DetailFrame({ crumbs, title, query, backHref, backLabel, deleteButton, children }: DetailFrameProps) {
  const router = useRouter();
  const err = query.error;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={crumbs} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 truncate text-2xl leading-8 font-bold">{title}</h1>
        {deleteButton}
      </div>
      {err instanceof ApiClientError && err.code === "IAM_NOT_FOUND" ? (
        <ConsoleAlert type="error" title={`${title} doesn't exist`} action={<ConsoleButton onClick={() => router.push(backHref)}>{backLabel}</ConsoleButton>}>
          It may have been deleted, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
      ) : query.isError ? (
        <ConsoleAlert type="error" title="Couldn't load">
          {err?.message}
        </ConsoleAlert>
      ) : !query.data ? (
        <Skeleton className="h-48 w-full rounded-container" />
      ) : (
        children
      )}
    </PageContent>
  );
}
