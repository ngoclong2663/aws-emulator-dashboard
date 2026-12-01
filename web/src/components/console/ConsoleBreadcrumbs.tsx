"use client";

import { Fragment } from "react";
import Link from "next/link";
import { ChevronRightIcon, PanelLeftIcon } from "lucide-react";

import { useSidebar } from "@/components/ui/sidebar";

export type TCrumb = { label: string; href?: string; onClick?: () => void; mono?: boolean };

/** The bar over every page, as on AWS: the side navigation's button, then breadcrumbs with the current page in grey. */
export function ConsoleBreadcrumbs({ items }: { items: TCrumb[] }) {
  const { toggleSidebar, isMobile, open, openMobile } = useSidebar();
  return (
    <div data-slot="page-bar" className="sticky top-(--shell-top) z-20 -mx-4 -mt-4 flex min-h-10 items-center gap-3 border-b border-rule bg-background px-4 py-1 md:-mx-10 md:-mt-5">
      <button
        type="button"
        onClick={toggleSidebar}
        aria-label="Toggle navigation"
        aria-expanded={isMobile ? openMobile : open}
        className="grid size-8 shrink-0 place-items-center rounded-md text-interactive hover:bg-accent hover:text-foreground"
      >
        <PanelLeftIcon className="size-4" aria-hidden="true" />
      </button>
      <nav aria-label="Breadcrumbs" className="min-w-0">
        <ol className="flex flex-wrap items-center gap-1 text-sm">
          {items.map((item, i) => {
            const last = i === items.length - 1;
            const label = <span className={item.mono ? "font-mono text-[13px]" : undefined}>{item.label}</span>;
            return (
              <Fragment key={`${item.label}-${i}`}>
                <li className="flex items-center">
                  {last ? (
                    <span aria-current="page" className="text-counter">
                      {label}
                    </span>
                  ) : item.href ? (
                    <Link href={item.href} className="text-link hover:text-link-hover hover:underline">
                      {label}
                    </Link>
                  ) : (
                    <button type="button" onClick={item.onClick} className="text-link hover:text-link-hover hover:underline">
                      {label}
                    </button>
                  )}
                </li>
                {!last ? (
                  <li aria-hidden="true" className="flex items-center text-counter">
                    <ChevronRightIcon className="size-3.5" />
                  </li>
                ) : null}
              </Fragment>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
