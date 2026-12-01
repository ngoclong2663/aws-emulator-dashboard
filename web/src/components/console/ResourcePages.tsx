"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs, type TCrumb } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RefreshButton } from "@/components/console/RefreshButton";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";

type TPair = { key: string; value: string };

export function PairsPanel({ title, pairs, empty }: { title: string; pairs: TPair[]; empty: string }) {
  return (
    <ConsoleContainer title={title} counter={`(${pairs.length})`}>
      <SimpleTable
        rows={pairs}
        keyOf={(p) => p.key}
        empty={empty}
        columns={[
          { header: "Key", cell: (p) => p.key },
          { header: "Value", cell: (p) => p.value || "-" },
        ]}
      />
    </ConsoleContainer>
  );
}

type TQuery = { data: unknown; error: Error | null; isError: boolean; isFetching: boolean; refetch: () => unknown };
type DetailPageProps = {
  /** The service, first in the breadcrumbs. */
  root: TCrumb;
  section: string;
  sectionHref: string;
  name: string;
  noun: string;
  missingCode: string;
  notice: ReactNode;
  query: TQuery;
  actions?: ReactNode;
  children: ReactNode;
};

/** Title, loading, missing and error states shared by the detail pages. */
export function DetailPage({ root, section, sectionHref, name, noun, missingCode, notice, query, actions, children }: DetailPageProps) {
  const router = useRouter();
  const err = query.error;
  // Missing or malformed: either way there is nothing to show.
  const missing = err instanceof ApiClientError && (err.code === missingCode || err.code === "VALIDATION_FAILED");
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[root, { label: section, href: sectionHref }, { label: name }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-2xl leading-8 font-bold break-all">{name}</h1>
        <div className="flex flex-wrap gap-2">
          <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
          {actions}
        </div>
      </div>
      {notice}
      {missing ? (
        <ConsoleAlert type="error" title={`This ${noun} doesn't exist`} action={<ConsoleButton onClick={() => router.push(sectionHref)}>{`Go to ${section.toLowerCase()}`}</ConsoleButton>}>
          It may have been deleted, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
      ) : query.isError ? (
        <ConsoleAlert type="error" title={`Couldn't load the ${noun}`}>
          {err?.message}
        </ConsoleAlert>
      ) : query.data ? (
        children
      ) : (
        <Skeleton className="h-64 w-full rounded-container" />
      )}
    </PageContent>
  );
}

type ListPageProps = { root: TCrumb; title: string; count: number | undefined; description: string; notice: ReactNode; query: TQuery; actions?: ReactNode; children: ReactNode; /** A second panel, once loaded. */ after?: ReactNode };

export function ListPage({ root, title, count, description, notice, query, actions, children, after }: ListPageProps) {
  const err = query.error;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[root, { label: title }]} />
      {notice}
      <ConsoleContainer
        level={1}
        title={title}
        counter={count === undefined ? undefined : `(${count})`}
        description={description}
        actions={
          <>
            <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
            {actions}
          </>
        }
      >
        {err instanceof ApiClientError && err.status === 503 ? (
          <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
        ) : query.isError ? (
          <p className="py-6 text-center text-muted-foreground">
            Couldn&apos;t load {title.toLowerCase()}: {err?.message}
          </p>
        ) : query.data ? (
          children
        ) : (
          <Skeleton className="h-24 w-full" />
        )}
      </ConsoleContainer>
      {query.data && !query.isError ? after : null}
    </PageContent>
  );
}
