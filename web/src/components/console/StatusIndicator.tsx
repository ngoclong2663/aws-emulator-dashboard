import type { ReactNode } from "react";
import { CircleAlertIcon, CircleCheckIcon, CircleMinusIcon, InfoIcon, LoaderCircleIcon, TriangleAlertIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type TStatus = "success" | "error" | "warning" | "info" | "pending" | "stopped";

const STYLES: Record<TStatus, { icon: typeof InfoIcon; className: string }> = {
  success: { icon: CircleCheckIcon, className: "text-positive" },
  error: { icon: CircleAlertIcon, className: "text-negative" },
  warning: { icon: TriangleAlertIcon, className: "text-warning" },
  info: { icon: InfoIcon, className: "text-info" },
  pending: { icon: LoaderCircleIcon, className: "text-counter" },
  stopped: { icon: CircleMinusIcon, className: "text-counter" },
};

/** Cloudscape status indicator: a coloured icon and coloured text. */
export function StatusIndicator({ type, children, className }: { type: TStatus; children: ReactNode; className?: string }) {
  const { icon: Icon, className: tone } = STYLES[type];
  return (
    <span className={cn("inline-flex items-center gap-1.5", tone, className)}>
      <Icon className={cn("size-4 shrink-0", type === "pending" && "animate-spin")} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}
