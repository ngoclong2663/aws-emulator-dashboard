"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";

import { CATALOG_HREF, tableHref } from "../lib/glue";
import type { TColumn } from "../types";

export { CheckList, linkClass, mono, none, stamp } from "@/features/stepfunctions/components/parts";

export const ROOT = { label: "Glue Data Catalog", href: CATALOG_HREF };

export const GlueNotice = () => (
  <ConsoleAlert>
    <span className="block max-w-[75ch]">
      AWS Emulator keeps the Data Catalog that Athena queries: tables made with Athena DDL, Terraform or the Glue API show here alike. Crawlers run but find no tables, and jobs fail (no script runs), so define tables yourself.
    </span>
  </ConsoleAlert>
);

export const TableLink = ({ database, name }: { database: string; name: string }) => (
  <Link href={tableHref(database, name)} className="font-bold break-all text-link hover:text-link-hover hover:underline">
    {name}
  </Link>
);

export const columnsText = (columns: TColumn[]) => columns.map((c) => `${c.name} ${c.type}`).join(", ");
