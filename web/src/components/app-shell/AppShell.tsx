"use client";

import type { CSSProperties, ReactNode } from "react";

import { SidebarProvider } from "@/components/ui/sidebar";

import { FavoritesBar } from "./FavoritesBar";
import { TopNavigation } from "./TopNavigation";

/**
 * AWS console layout: the top navigation and the favorites bar across the window. Below them, a
 * service shows its own side navigation (ServiceFrame), and the home page none (PlainFrame).
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider style={{ "--sidebar-width": "264px" } as CSSProperties} className="flex-col">
      <div className="sticky top-0 z-30 h-(--shell-top) shrink-0">
        <TopNavigation />
        <FavoritesBar />
      </div>
      <div className="flex min-h-[calc(100svh-var(--shell-top))] w-full">{children}</div>
    </SidebarProvider>
  );
}

/** The content area of a page outside any service, on the grey ground of the AWS console's home. */
export function PlainFrame({ children }: { children: ReactNode }) {
  return (
    <main className="min-w-0 flex-1 bg-ground">
      <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-5 px-4 py-5 md:px-10 md:py-8">{children}</div>
    </main>
  );
}

/** Content padding and width used by every page of a service. The breadcrumbs' bar spans the whole width. */
export function PageContent({ children }: { children: ReactNode }) {
  return <div className="flex w-full flex-col gap-5 px-4 py-4 md:px-10 md:py-5 [&>*:not([data-slot=page-bar])]:max-w-[1540px]">{children}</div>;
}
