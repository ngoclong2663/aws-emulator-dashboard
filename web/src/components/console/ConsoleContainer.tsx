import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type ConsoleContainerProps = {
  title?: ReactNode;
  /** Shown after the title in grey, e.g. "(12)". */
  counter?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** h1 for the page's main container (Cloudscape "full page" tables), h2 otherwise. */
  level?: 1 | 2;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
};

/** Cloudscape container: square corners, divider-coloured edge, header with counter and actions. */
export function ConsoleContainer({
  title,
  counter,
  description,
  actions,
  level = 2,
  footer,
  children,
  className,
  bodyClassName,
}: ConsoleContainerProps) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <section className={cn("min-w-0 rounded-container border border-border bg-card", className)}>
      {title ? (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-5 pt-4 pb-3">
          <div className="min-w-0">
            <Heading className={cn("font-bold text-foreground", level === 1 ? "text-2xl leading-8" : "text-xl leading-7")}>
              {title}
              {counter !== undefined ? <span className="num ml-1.5 font-normal text-counter">{counter}</span> : null}
            </Heading>
            {description ? <div className="mt-0.5 text-muted-foreground">{description}</div> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn("px-5 pb-5", !title && "pt-5", bodyClassName)}>{children}</div>
      {footer ? <footer className="border-t border-rule px-5 py-3">{footer}</footer> : null}
    </section>
  );
}
