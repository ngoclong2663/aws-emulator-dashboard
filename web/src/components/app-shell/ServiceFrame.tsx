"use client";

import { useEffect } from "react";
import type { ReactNode } from "react";

import { SERVICES, type TServiceId } from "@/lib/services";
import { useNavigationStore } from "@/store/navigation-store";

import { AppSidebar } from "./AppSidebar";

/**
 * A service's side navigation and content. Each service's layout says which one it is, rather than
 * the URL, so that the navigation is already in the prerendered page.
 */
export function ServiceFrame({ service, children }: { service: TServiceId; children: ReactNode }) {
  const recordVisit = useNavigationStore((state) => state.recordVisit);
  // Runs again on return: Next.js hides the pages the user leaves instead of unmounting them.
  useEffect(() => recordVisit(service), [recordVisit, service]);
  return (
    <>
      <AppSidebar service={SERVICES[service]} />
      <main className="flex min-w-0 flex-1 flex-col bg-background">{children}</main>
    </>
  );
}
