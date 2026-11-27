import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ConsoleButtonProps = Omit<ComponentProps<typeof Button>, "variant" | "size"> & {
  /** Cloudscape button variants: primary (one per view), normal (outlined), link, icon. */
  variant?: "primary" | "normal" | "link" | "icon";
};

const VARIANTS = {
  // Every variant sets its own hover, open (aria-expanded) and dark-hover colours, so the
  // ghost base's `hover:text-foreground` / `hover:bg-muted` never leak through.
  primary:
    "h-8 rounded-full border-2 border-primary bg-primary px-5 font-bold text-primary-foreground hover:border-link-hover hover:bg-link-hover hover:text-primary-foreground aria-expanded:border-link-hover aria-expanded:bg-link-hover aria-expanded:text-primary-foreground dark:hover:bg-link-hover",
  normal:
    "h-8 rounded-full border-2 border-link bg-background px-5 font-bold text-link hover:border-link-hover hover:bg-active hover:text-link-hover aria-expanded:bg-active aria-expanded:text-link-hover dark:hover:bg-active",
  link: "h-8 rounded-full border-2 border-transparent bg-transparent px-3 font-bold text-link hover:bg-active hover:text-link-hover aria-expanded:bg-active aria-expanded:text-link-hover dark:hover:bg-active",
  icon: "size-8 rounded-full border-2 border-transparent bg-transparent p-0 text-interactive hover:bg-active hover:text-link-hover aria-expanded:bg-active aria-expanded:text-link-hover dark:hover:bg-active",
} as const;

/** Cloudscape-style button composed on the shadcn Button (pill, 2px border, bold label). */
export function ConsoleButton({ variant = "normal", className, ...props }: ConsoleButtonProps) {
  return (
    <Button
      variant="ghost"
      className={cn(
        "gap-1.5 text-sm disabled:border-border disabled:bg-transparent disabled:text-muted-foreground disabled:opacity-100",
        variant === "primary" && "disabled:bg-raised",
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}
