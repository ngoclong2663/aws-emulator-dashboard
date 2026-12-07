"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";

import { distributionHref } from "../lib/cloudfront";

export const ROOT = { label: "CloudFront", href: "/cloudfront" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const CloudFrontNotice = () => (
  <ConsoleAlert>
    Distributions answer inside the emulator&apos;s container. Caching, OAC, functions, signed URLs and geo restriction work; origin groups and custom error pages don&apos;t. Lost when it stops.
  </ConsoleAlert>
);

export const DistributionLink = ({ id, name }: { id: string; name?: string }) => (
  <Link href={distributionHref(id)} className={linkClass}>
    {name || id}
  </Link>
);
