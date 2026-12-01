import type { ReactNode } from "react";
import { CircleAlertIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type ConsoleAlertProps = {
  type?: "info" | "warning" | "error";
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
};

const STYLES = {
  info: { icon: InfoIcon, box: "border-pill-info-border bg-pill-info", ink: "text-info" },
  warning: { icon: TriangleAlertIcon, box: "border-pill-warning-border bg-pill-warning", ink: "text-warning" },
  error: { icon: CircleAlertIcon, box: "border-negative bg-pill-negative", ink: "text-negative" },
} as const;

/** Cloudscape alert: tinted box with a coloured edge and a status icon. */
export function ConsoleAlert({ type = "info", title, children, action, className }: ConsoleAlertProps) {
  const style = STYLES[type];
  const Icon = style.icon;
  return (
    <div role={type === "error" ? "alert" : "status"} className={cn("flex gap-3 rounded-container border px-4 py-3", style.box, className)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", style.ink)} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-foreground">
        {title ? <p className="font-bold">{title}</p> : null}
        {children ? <div className={cn(title && "mt-0.5")}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
