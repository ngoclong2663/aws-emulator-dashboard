"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { cacheHref, cacheStatus } from "../lib/status";
import type { TCacheKind, TEndpoint } from "../types";

export const ROOT = { label: "ElastiCache", href: "/elasticache/caches" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const CacheNotice = () => (
  <ConsoleAlert>AWS Emulator&apos;s caches answer, but only string commands: use a Valkey or Redis container for your app. Memcached doesn&apos;t answer.</ConsoleAlert>
);

export const CacheLink = ({ kind, id, onClick }: { kind: TCacheKind; id: string; onClick?: () => void }) => (
  <Link href={cacheHref(kind, id)} className={linkClass} onClick={onClick}>
    {id}
  </Link>
);

/** "creating" → "Creating", "rebooting cluster nodes" → "Rebooting cluster nodes". */
export const CacheStatus = ({ status }: { status: string }) => (
  <StatusIndicator type={cacheStatus(status)}>{status ? status[0].toUpperCase() + status.slice(1).replaceAll("-", " ") : "-"}</StatusIndicator>
);

/** An address that nothing answers is AWS's, not the emulator's: it isn't shown, so that nobody connects to it. */
export const EndpointText = ({ endpoint }: { endpoint: TEndpoint | null }) =>
  endpoint?.served ? (
    <span className="num">
      {endpoint.address}:{endpoint.port}
    </span>
  ) : (
    <>{endpoint ? "Not served" : "-"}</>
  );
