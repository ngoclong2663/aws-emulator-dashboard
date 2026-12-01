"use client";

import { Fragment, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { CacheLink } from "@/features/elasticache/components/parts";
import { BalancerLink } from "@/features/elb/components/parts";
import { DatabaseLink } from "@/features/rds/components/parts";
import { pluralize } from "@/lib/format";

import { useDeleteVpc } from "../hooks/use-delete-vpc";
import { useTopology } from "../hooks/use-vpc";
import type { TTopology } from "../types";

/** Why the VPC can't be deleted. The API refuses the same cases before touching anything. */
function blockedBy(t: TTopology, onLeave: () => void): ReactNode {
  if (t.vpc.isDefault) return "The default VPC can't be deleted here.";
  if (t.instances.length) return `Terminate its instances first: ${t.instances.map((i) => i.name ?? i.id).join(", ")}.`;
  if (t.blockers.length === 0) return null;
  // One interface per subnet or node, so a load balancer or a cache would be named several times.
  const users = [...new Map(t.blockers.map((b) => [b.cache ? `cache ${b.cache.kind} ${b.cache.id}` : b.description || b.id, b])).entries()];
  return (
    <>
      Delete what still uses it first:{" "}
      {users.map(([text, b], i) => (
        <Fragment key={text}>
          {i > 0 ? ", " : null}
          {b.loadBalancerArn ? (
            <>
              load balancer <BalancerLink arn={b.loadBalancerArn} onClick={onLeave} />
            </>
          ) : b.kind === "database" ? (
            <>
              database <DatabaseLink id={b.id} cluster={t.databases.some((d) => d.id === b.id && d.cluster)} onClick={onLeave} />
            </>
          ) : b.cache ? (
            <>
              cache <CacheLink kind={b.cache.kind} id={b.cache.id} onClick={onLeave} />
            </>
          ) : (
            text
          )}
        </Fragment>
      ))}
      .
    </>
  );
}

function contents(t: TTopology): string[] {
  const addresses = t.natGateways.filter((n) => n.publicIp).length;
  return [
    [t.endpoints.length, "endpoint"],
    [t.natGateways.length, "NAT gateway"],
    [addresses, "Elastic IP"],
    [t.routeTables.filter((r) => !r.main).length, "route table"],
    [t.securityGroups.filter((g) => !g.isDefault).length, "security group"],
    [t.internetGateways.length, "internet gateway"],
    [t.subnets.length, "subnet"],
    [t.networkAcls.filter((a) => !a.isDefault).length, "network ACL"],
  ].flatMap(([count, noun]) => (count ? [pluralize(count as number, noun as string)] : []));
}

/** Mounted only while open. Shows what goes, then each layer as it is deleted. */
export function DeleteVpcDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const router = useRouter();
  const query = useTopology(id);
  const { run, running, deleted, error } = useDeleteVpc(id);
  const [typed, setTyped] = useState("");
  // What the VPC held when the dialog opened: it shrinks while deleting.
  const t = query.data;
  const blocked = t ? blockedBy(t, onClose) : null;
  const started = running || deleted.length > 0;

  const submit = async () => {
    if (!(await run())) return;
    toast.success(`Deleted VPC ${id}`);
    onClose();
    router.push("/vpc");
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !running && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <form
          className="flex min-w-0 flex-col gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === id && !blocked && !running) void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Delete VPC</DialogTitle>
            <DialogDescription>
              Deletes <span className="font-mono">{id}</span>
              {t?.vpc.name ? ` (${t.vpc.name})` : ""} and everything in it. There is no undo.
            </DialogDescription>
          </DialogHeader>
          {!started && !t && !query.isError ? <Skeleton className="h-16 w-full" /> : null}
          {blocked ? <ConsoleAlert type="warning" title="This VPC can't be deleted">{blocked}</ConsoleAlert> : null}
          {!started && t && !blocked ? (
            <>
              <p>{contents(t).length ? `It holds ${contents(t).join(", ")}.` : "It holds nothing else that the console can see."}</p>
              <p className="text-muted-foreground">
                The emulator doesn&apos;t say whether OpenSearch, Redshift, EKS, MSK, MQ, MemoryDB, DAX, FSx or an API Gateway VPC link uses this VPC. Delete those first: AWS would refuse, but
                the emulator won&apos;t.
              </p>
            </>
          ) : null}
          {started ? (
            <ul aria-live="polite" className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {deleted.map((d) => (
                <li key={d.id}>
                  <StatusIndicator type="success">
                    {d.kind} <span className="font-mono text-[13px]">{d.id}</span>
                  </StatusIndicator>
                </li>
              ))}
              {running ? (
                <li>
                  <StatusIndicator type="pending">Deleting…</StatusIndicator>
                </li>
              ) : null}
            </ul>
          ) : null}
          {error ? (
            <ConsoleAlert type="error" title="Stopped">
              {error}
              {deleted.length ? " What was deleted stays deleted; try again to continue." : ""}
            </ConsoleAlert>
          ) : null}
          {!blocked && !running ? (
            <Field>
              <FieldLabel htmlFor="confirm-vpc">
                To confirm, enter <span className="font-mono">{id}</span>
              </FieldLabel>
              <Input id="confirm-vpc" autoComplete="off" spellCheck={false} value={typed} placeholder={id} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          ) : null}
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" disabled={running} onClick={onClose}>
              {blocked ? "Close" : "Cancel"}
            </ConsoleButton>
            {blocked ? null : (
              <ConsoleButton type="submit" variant="primary" disabled={typed !== id || running || !t}>
                {running ? "Deleting…" : "Delete"}
              </ConsoleButton>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
