"use client";

import { useState } from "react";
import Link from "next/link";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useKeys } from "../hooks/use-kms";
import { usageText } from "../lib/kms";
import type { TKey } from "../types";
import { KeyLink, KmsNotice, ROOT, StateText } from "./parts";

const VIEWS = [
  { managed: false, label: "Customer managed keys", href: "/kms" },
  { managed: true, label: "AWS managed keys", href: "/kms?managed=aws" },
];

export function KeysScreen({ managed }: { managed: boolean }) {
  const query = useKeys();
  const [filter, setFilter] = useState("");
  const all = (query.data?.keys ?? []).filter((k) => (k.manager === "AWS") === managed);
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((k) => !needle || [k.id, k.description, ...k.aliases].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title={managed ? "AWS managed keys" : "Customer managed keys"}
      count={query.data ? rows.length : undefined}
      description={
        managed
          ? "Made by a service the first time it encrypts for you (aws/sqs, aws/secretsmanager…). AWS sets their policy and rotates them every year."
          : "Your keys: you set their policy and rotation, and you can disable or delete them. Created by your infrastructure code, a design, or the AWS CLI."
      }
      notice={<KmsNotice />}
      query={query}
    >
      <div className="flex flex-col gap-3">
        <nav aria-label="Key views" className="flex gap-1 border-b border-rule">
          {VIEWS.map((v) => (
            <Link key={v.href} href={v.href} aria-current={v.managed === managed ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 font-bold", v.managed === managed ? "border-primary text-foreground" : "border-transparent text-counter hover:text-foreground")}>
              {v.label}
            </Link>
          ))}
        </nav>
        <TextFilter value={filter} onChange={setFilter} placeholder="Find keys by alias, ID or description" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TKey>
          rows={rows}
          keyOf={(k) => k.id}
          empty={all.length ? "No key matches." : managed ? "No AWS managed keys yet: a service makes one when it first encrypts for you." : "No keys. Create one with Terraform, a design, or the AWS CLI."}
          columns={[
            { header: "Alias", cell: (k) => <KeyLink k={k} /> },
            { header: "Key ID", cell: (k) => <span className="font-mono text-[13px] break-all">{k.id}</span> },
            { header: "Status", cell: (k) => <StateText state={k.state} /> },
            { header: "Key type", cell: (k) => `${k.spec === "SYMMETRIC_DEFAULT" ? "Symmetric" : k.spec}${k.multiRegion ? ", multi-Region" : ""}` },
            { header: "Usage", cell: (k) => usageText(k.usage) },
            { header: "Rotation", cell: (k) => (k.rotation === null ? <span className="text-counter">-</span> : k.rotation ? "On" : "Off") },
          ]}
        />
      </div>
    </ListPage>
  );
}
