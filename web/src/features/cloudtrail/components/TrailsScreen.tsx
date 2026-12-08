"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { useTrails } from "../hooks/use-cloudtrail";
import { bucketHref, trailHref } from "../lib/cloudtrail";
import type { TTrailSummary } from "../types";
import { linkClass, Logging, mono, ROOT, stamp, TrailLink, TrailNotice } from "./parts";
import { TrailDialog } from "./TrailDialog";

export function TrailsScreen() {
  const router = useRouter();
  const query = useTrails();
  const [creating, setCreating] = useState(false);
  const rows = query.data?.trails ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Trails"
      count={query.data ? rows.length : undefined}
      description="A trail delivers the calls it records to an S3 bucket, where they stay as long as you keep them. Event history needs no trail, but keeps far less. Open a trail to see whether it delivers, and why not."
      notice={<TrailNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create trail
        </ConsoleButton>
      }
    >
      <SimpleTable<TTrailSummary>
        rows={rows}
        keyOf={(t) => t.arn}
        empty="No trails. Create one here, or with Terraform or the CLI."
        columns={[
          { header: "Name", cell: (t) => <TrailLink name={t.name} /> },
          { header: "Status", cell: (t) => <Logging on={t.logging} /> },
          {
            header: "Bucket",
            cell: (t) => (
              <span className="break-all">
                <Link href={bucketHref(t.bucket)} className={linkClass}>
                  {t.bucket}
                </Link>
                {t.prefix ? <span className="block text-xs text-counter">{t.prefix}/</span> : null}
              </span>
            ),
          },
          { header: "Regions", cell: (t) => (t.multiRegion ? "All" : t.homeRegion) },
          { header: "Last delivery", cell: (t) => (t.latestDeliveryError ? <StatusIndicator type="error">{t.latestDeliveryError}</StatusIndicator> : stamp(t.latestDelivery)) },
          { header: "ARN", cell: (t) => mono(t.arn) },
        ]}
      />
      {creating ? <TrailDialog trail={null} onClose={() => setCreating(false)} onSaved={(name) => router.push(trailHref(name))} /> : null}
    </ListPage>
  );
}
