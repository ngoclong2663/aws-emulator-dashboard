import { Fragment } from "react";
import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";

export type TCrumb = { label: string; href?: string; onClick?: () => void; mono?: boolean };

/** Cloudscape breadcrumbs: blue links, grey current page, chevron separators. */
export function ConsoleBreadcrumbs({ items }: { items: TCrumb[] }) {
  return (
    <nav aria-label="Breadcrumbs">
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
  );
}
