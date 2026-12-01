"use client";

import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RefreshButton } from "@/components/console/RefreshButton";
import { ServiceIcon } from "@/components/console/ServiceIcon";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { useHydrated } from "@/hooks/use-hydrated";
import { formatCount } from "@/lib/format";
import { SERVICES } from "@/lib/services";

import { useResourceCounts } from "../hooks/use-resource-counts";

/** What exists in the emulator, one count per kind, each opening its list. */
export function ResourcesWidget({ className }: { className?: string }) {
  const { counts, down, isFetching, refetch } = useResourceCounts();
  const hydrated = useHydrated();
  return (
    <ConsoleContainer title="Resources" description="In this emulator, all services" className={className} actions={<RefreshButton onClick={refetch} spinning={hydrated && isFetching} />}>
      {hydrated && down ? (
        <EmulatorUnavailable message={down.message} onRetry={refetch} isRetrying={isFetching} />
      ) : (
        <ul className="gap-x-10 sm:columns-2">
          {counts.map(({ service, label, href, count, failed }) => (
            <li key={href} className="flex h-11 break-inside-avoid items-center gap-3 border-b border-rule">
              <ServiceIcon service={SERVICES[service]} size="sm" />
              <Link href={href} className="min-w-0 flex-1 truncate text-foreground hover:text-link hover:underline">
                {label}
              </Link>
              {hydrated && failed ? (
                <span className="text-negative">Couldn&apos;t load</span>
              ) : hydrated && count !== undefined ? (
                <span className="num text-lg font-bold">{formatCount(count)}</span>
              ) : (
                <Skeleton className="h-4 w-6" />
              )}
            </li>
          ))}
        </ul>
      )}
    </ConsoleContainer>
  );
}
