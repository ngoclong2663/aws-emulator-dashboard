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
    "h-8 rounded-lg border border-button bg-button px-4 font-bold text-button-ink hover:border-button-hover hover:bg-button-hover hover:text-button-ink aria-expanded:border-button-hover aria-expanded:bg-button-hover aria-expanded:text-button-ink dark:hover:bg-button-hover",
  normal:
    "h-8 rounded-lg border border-link bg-background px-4 font-bold text-link hover:bg-accent hover:text-link aria-expanded:bg-accent aria-expanded:text-link dark:hover:bg-accent",
  link: "h-8 rounded-lg border border-transparent bg-transparent px-3 font-bold text-link hover:bg-accent hover:text-link aria-expanded:bg-accent aria-expanded:text-link dark:hover:bg-accent",
  icon: "size-8 rounded-lg border border-transparent bg-transparent p-0 text-interactive hover:bg-accent hover:text-link aria-expanded:bg-accent aria-expanded:text-link dark:hover:bg-accent",
} as const;

/** The AWS console's button, composed on the shadcn Button (black, 4px corners, bold label). */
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
