"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ExternalLinkIcon } from "lucide-react";

import { PinButton } from "@/components/console/PinButton";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, useSidebar } from "@/components/ui/sidebar";
import type { TService } from "@/lib/services";
import { cn } from "@/lib/utils";

type NavSectionsProps = { service: TService; pathname: string };

const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

function NavSections({ service, pathname }: NavSectionsProps) {
  const { setOpenMobile } = useSidebar();
  // The longest link the URL is under: /course/exam is "Practice exams", not also "Units" (/course).
  const current = service.sections
    .flatMap((s) => s.links.map((l) => l.href))
    .filter((href) => matches(pathname, href))
    .sort((a, b) => b.length - a.length)[0];
  return service.sections.map((section, i) => (
    <div key={section.title ?? i} className={cn("py-3", i > 0 && "border-t border-rule")}>
      {section.title ? <h3 className="mb-1.5 text-sm font-bold text-foreground">{section.title}</h3> : null}
      <ul className="flex flex-col">
        {section.links.map((link) => {
          const active = link.href === current;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                onClick={() => setOpenMobile(false)}
                aria-current={active ? "page" : undefined}
                className={cn("flex h-8 items-center hover:text-info hover:underline", active ? "font-bold text-info" : "text-interactive")}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  ));
}

/** Reads the URL, so it renders inside Suspense (Next.js 16 prerendering). */
function ActiveNavSections({ service }: { service: TService }) {
  return <NavSections service={service} pathname={usePathname()} />;
}

/** Cloudscape side navigation of one service: its name, its pages, blue bold active link. */
export function AppSidebar({ service }: { service: TService }) {
  const { setOpenMobile } = useSidebar();
  return (
    <Sidebar collapsible="offcanvas" className="top-(--shell-top) h-[calc(100svh-var(--shell-top))] border-r border-sidebar-border">
      <SidebarHeader className="flex-row items-center justify-between border-b border-rule py-3 pr-4 pl-6">
        <h2 className="min-w-0 text-lg leading-6 font-bold">
          <Link href={service.href} onClick={() => setOpenMobile(false)} className="text-foreground hover:text-info">
            {service.title}
          </Link>
        </h2>
        <PinButton service={service} />
      </SidebarHeader>
      <SidebarContent className="gap-0 px-6 py-2">
        <nav aria-label={service.title}>
          <Suspense fallback={<NavSections service={service} pathname="" />}>
            <ActiveNavSections service={service} />
          </Suspense>
        </nav>
      </SidebarContent>
      <SidebarFooter className="border-t border-rule px-6 py-4">
        <a
          href="https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 text-interactive hover:text-link hover:underline"
        >
          AWS Emulator user guide
          <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
        </a>
      </SidebarFooter>
    </Sidebar>
  );
}
