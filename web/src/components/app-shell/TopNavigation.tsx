"use client";

import Link from "next/link";
import { MenuIcon } from "lucide-react";

import { useSidebar } from "@/components/ui/sidebar";
import { EmulatorTopNavItems } from "@/features/emulator/components/EmulatorTopNavItems";

import { ProductMark } from "./ProductMark";

/** Dark 40px bar across the window, like the AWS console's top navigation. */
export function TopNavigation() {
  const { toggleSidebar } = useSidebar();
  return (
    <header className="sticky top-0 z-30 flex h-10 shrink-0 items-center justify-between bg-topnav pr-1 pl-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Toggle navigation"
          className="flex size-8 items-center justify-center rounded-md text-topnav-text hover:text-topnav-title"
        >
          <MenuIcon className="size-4" />
        </button>
        <Link href="/s3" className="flex items-center gap-2 px-1 text-topnav-title">
          <ProductMark className="size-5" />
          <span className="text-sm font-bold">Emulator Console</span>
        </Link>
      </div>
      <EmulatorTopNavItems />
    </header>
  );
}
