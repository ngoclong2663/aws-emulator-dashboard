"use client";

import { CircleAlertIcon, CircleCheckIcon, GlobeIcon, LoaderCircleIcon, MoonIcon, SunIcon, UserIcon } from "lucide-react";
import { useTheme } from "next-themes";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useHydrated } from "@/hooks/use-hydrated";

import { useEmulatorHealth } from "../hooks/use-emulator-health";

/** Right side of the top navigation: emulator status, Region and account, like the AWS console. */
export function EmulatorTopNavItems() {
  const { data, isPending } = useEmulatorHealth();
  const { resolvedTheme, setTheme } = useTheme();
  // Only the browser knows the theme: until it has matched the server's page, the button is the light one.
  const isDark = useHydrated() && resolvedTheme === "dark";
  const connected = data?.status === "connected";

  const statusText = isPending ? "Checking" : connected ? "Emulator connected" : data?.status === "auth_error" ? "Auth error" : "Emulator not running";

  return (
    <div className="flex shrink-0 items-center text-sm text-topnav-text">
      <Tooltip>
        <TooltipTrigger
          render={<span className="flex h-10 items-center gap-1.5 px-3" tabIndex={0} aria-live="polite" />}
        >
          {isPending ? (
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />
          ) : connected ? (
            <CircleCheckIcon className="size-4 text-topnav-positive" aria-hidden="true" />
          ) : (
            <CircleAlertIcon className="size-4 text-topnav-negative" aria-hidden="true" />
          )}
          <span className="hidden xl:inline">{statusText}</span>
        </TooltipTrigger>
        <TooltipContent>
          {data ? `${data.endpoint} · ${data.message ?? "health check and STS identity OK"}` : "Checking the emulator"}
        </TooltipContent>
      </Tooltip>
      <span className="hidden h-8 items-center gap-1.5 border-l border-topnav-border px-3 lg:flex">
        <GlobeIcon className="size-4" aria-hidden="true" />
        <span>{data?.region ?? "us-east-1"}</span>
      </span>
      <span className="hidden h-8 items-center gap-1.5 border-l border-topnav-border px-3 lg:flex">
        <UserIcon className="size-4" aria-hidden="true" />
        <span className="num">{data?.accountId ?? "000000000000"}</span>
      </span>
      <button
        type="button"
        onClick={() => setTheme(isDark ? "light" : "dark")}
        aria-label={isDark ? "Use light theme" : "Use dark theme"}
        className="flex h-8 items-center border-l border-topnav-border px-3 hover:text-topnav-title"
      >
        {isDark ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
      </button>
    </div>
  );
}
