"use client";

import type { CSSProperties, ReactNode } from "react";

import { SidebarProvider } from "@/components/ui/sidebar";

import { AppSidebar } from "./AppSidebar";
import { TopNavigation } from "./TopNavigation";

/**
 * AWS console layout (Cloudscape app layout): a dark top navigation across the window,
 * a white side navigation with a divider, and the content area with breadcrumbs.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider style={{ "--sidebar-width": "264px" } as CSSProperties} className="flex-col">
      <TopNavigation />
      <div className="flex min-h-[calc(100svh-2.5rem)] w-full">
        <AppSidebar />
        <main className="flex min-w-0 flex-1 flex-col bg-background">{children}</main>
      </div>
    </SidebarProvider>
  );
}

/** Content padding and width used by every page. */
export function PageContent({ children }: { children: ReactNode }) {
  return <div className="flex w-full max-w-[1620px] flex-col gap-5 px-4 py-4 md:px-10 md:py-5">{children}</div>;
}
