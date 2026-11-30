"use client";

import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { useEmulatorHealth } from "@/features/emulator/hooks/use-emulator-health";
import { useTopology } from "@/features/vpc/hooks/use-vpc";
import { formatDateTime } from "@/lib/format";

import { useLoadBalancer } from "../hooks/use-elb";
import { answeringListener, balancerStatus, stateText } from "../lib/status";
import type { TLoadBalancerDetails } from "../types";
import { ListenerPanel } from "./ListenerPanel";
import { DetailPage, linkClass, PairsPanel } from "./parts";

/** The address is inside the emulator's container, so a link in the browser couldn't work. */
function RequestPanel({ lb }: { lb: TLoadBalancerDetails }) {
  const health = useEmulatorHealth();
  const port = health.data ? new URL(health.data.endpoint).port : "9297";
  const answering = answeringListener(lb, lb.listeners);
  return (
    <ConsoleContainer
      title="Send a request"
      description={
        answering && lb.listeners.length > 1
          ? `The load balancer has one port in the emulator, and the listener with the lowest port number answers there: ${answering.protocol}:${answering.port}.`
          : "The load balancer's address is inside the emulator's container, so run this in a terminal."
      }
    >
      <CopyText label="command" value={`docker exec aws-emulator-${port} curl -si http://${lb.dnsName}/`} />
    </ConsoleContainer>
  );
}

function NetworkPanel({ lb }: { lb: TLoadBalancerDetails }) {
  const topology = useTopology(lb.vpcId, lb.vpcId !== "");
  const subnet = (id: string) => topology.data?.subnets.find((s) => s.id === id);
  const group = (id: string) => topology.data?.securityGroups.find((g) => g.id === id);
  return (
    <ConsoleContainer title="Network">
      <div className="flex flex-col gap-4">
        <KeyValueGrid
          items={[
            {
              label: "VPC",
              value: (
                <Link href={`/vpc/${lb.vpcId}`} className={linkClass}>
                  {topology.data?.vpc.name ?? lb.vpcId}
                </Link>
              ),
            },
            { label: "Security groups", value: lb.securityGroupIds.map((id) => (group(id) ? `${group(id)?.name} (${id})` : id)).join(", ") || "None" },
          ]}
        />
        <SimpleTable
          rows={lb.zones}
          keyOf={(z) => z.subnetId}
          empty="No subnets."
          columns={[
            { header: "Availability Zone", cell: (z) => z.name },
            { header: "Subnet", cell: (z) => subnet(z.subnetId)?.name ?? z.subnetId },
            { header: "Range", cell: (z) => <span className="num">{subnet(z.subnetId)?.cidr ?? "-"}</span> },
            { header: "Kind", cell: (z) => subnet(z.subnetId)?.kind ?? "-" },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

export function LoadBalancerScreen({ arn }: { arn: string }) {
  const query = useLoadBalancer(arn);
  const lb = query.data;
  const answering = lb ? answeringListener(lb, lb.listeners) : null;
  return (
    <DetailPage section="Load balancers" sectionHref="/ec2/load-balancers" noun="load balancer" missingCode="LOAD_BALANCER_NOT_FOUND" arn={arn} query={query}>
      {lb ? (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Type", value: stateText(lb.type) },
                { label: "Scheme", value: stateText(lb.scheme) },
                { label: "State", value: <StatusIndicator type={balancerStatus(lb.state)}>{stateText(lb.state)}</StatusIndicator> },
                { label: "Address", value: <CopyText value={lb.dnsName} label="address" /> },
                { label: "Deletion protection", value: lb.deletionProtection ? "On" : "Off" },
                { label: "Created", value: formatDateTime(lb.createdAt) ?? "-" },
                { label: "ARN", value: <CopyText value={lb.arn} label="load balancer ARN" /> },
              ]}
            />
          </ConsoleContainer>
          {lb.listeners.length ? (
            lb.listeners.map((l) => <ListenerPanel key={l.arn} listener={l} answers={answering ? l.arn === answering.arn : null} />)
          ) : (
            <ConsoleContainer title="Listeners" counter="(0)">
              <p className="py-6 text-center text-muted-foreground">No listeners: nothing answers on this load balancer.</p>
            </ConsoleContainer>
          )}
          {answering ? <RequestPanel lb={lb} /> : null}
          <NetworkPanel lb={lb} />
          <PairsPanel title="Attributes" pairs={lb.attributes} empty="No attributes." />
          <PairsPanel title="Tags" pairs={lb.tags} empty="No tags." />
        </>
      ) : null}
    </DetailPage>
  );
}
