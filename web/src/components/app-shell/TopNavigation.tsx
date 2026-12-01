"use client";

import Link from "next/link";

import { EmulatorTopNavItems } from "@/features/emulator/components/EmulatorTopNavItems";

import { ProductMark } from "./ProductMark";
import { ServiceSearch } from "./ServiceSearch";
import { ServicesMenu } from "./ServicesMenu";

/** 48px bar across the window, like the AWS console's: home, services, search, then the emulator. */
export function TopNavigation() {
  return (
    <header className="flex h-12 items-center justify-between gap-2 border-b border-topnav-border bg-topnav pr-1 pl-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Link href="/" aria-label="Console Home" className="flex shrink-0 items-center gap-2 text-topnav-title">
          <ProductMark className="size-6" />
          <span className="hidden text-sm font-bold lg:inline">Emulator Console</span>
        </Link>
        <span aria-hidden="true" className="hidden h-6 border-l border-topnav-border sm:block" />
        <ServicesMenu />
        <ServiceSearch />
      </div>
      <EmulatorTopNavItems />
    </header>
  );
}
