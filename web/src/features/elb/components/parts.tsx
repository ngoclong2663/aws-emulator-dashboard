"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RefreshButton } from "@/components/console/RefreshButton";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";

import { loadBalancerHref, nameOfArn, targetGroupHref } from "../lib/arn";
import type { TPair } from "../types";
import { ElbNotice } from "./ElbNotice";

export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const BalancerLink = ({ arn, onClick }: { arn: string; onClick?: () => void }) => (
  <Link href={loadBalancerHref(arn)} className={linkClass} onClick={onClick}>
    {nameOfArn(arn)}
  </Link>
);

export const GroupLink = ({ arn }: { arn: string }) => (
  <Link href={targetGroupHref(arn)} className={linkClass}>
    {nameOfArn(arn)}
  </Link>
);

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
type DetailPageProps = { section: string; sectionHref: string; noun: string; missingCode: string; arn: string; query: TQuery; actions?: ReactNode; children: ReactNode };

/** Title, loading, missing and error states shared by the detail pages. */
export function DetailPage({ section, sectionHref, noun, missingCode, arn, query, actions, children }: DetailPageProps) {
  const router = useRouter();
  const err = query.error;
  const name = nameOfArn(arn) || noun;
  // Missing or malformed: either way there is nothing to show.
  const missing = err instanceof ApiClientError && (err.code === missingCode || err.code === "VALIDATION_FAILED");
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: section, href: sectionHref }, { label: name }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-2xl leading-8 font-bold break-all">{name}</h1>
        <div className="flex flex-wrap gap-2">
          <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
          {actions}
        </div>
      </div>
      <ElbNotice />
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

type ListPageProps = { title: string; count: number | undefined; description: string; query: TQuery; actions?: ReactNode; children: ReactNode };

export function ListPage({ title, count, description, query, actions, children }: ListPageProps) {
  const err = query.error;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: title }]} />
      <ElbNotice />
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
    </PageContent>
  );
}
