import { ConsoleContainer } from "@/components/console/ConsoleContainer";

import { trafficText } from "../rule-text";
import type { TTopology } from "../types";
import { SimpleTable } from "@/components/console/SimpleTable";
import { NameAndId } from "./parts";

/** Rule 32767 is the catch-all deny, shown as * like in the AWS console. */
const ruleNumber = (n: number) => (n === 32767 ? "*" : String(n));

export function NetworkAclsTab({ topology }: { topology: TTopology }) {
  return (
    <div className="flex flex-col gap-5">
      {topology.networkAcls.map((acl) => (
        <ConsoleContainer
          key={acl.id}
          title={acl.name ?? acl.id}
          counter={acl.isDefault ? "default" : undefined}
          description={`Filters ${acl.subnetIds.length === 1 ? "1 subnet" : `${acl.subnetIds.length} subnets`}. Rules apply in order; the first match decides.`}
        >
          <SimpleTable
            rows={[...acl.entries].sort((a, b) => (a.direction === b.direction ? a.ruleNumber - b.ruleNumber : a.direction < b.direction ? -1 : 1))}
            keyOf={(e) => `${e.direction}-${e.ruleNumber}`}
            empty="No rules."
            columns={[
              { header: "Direction", cell: (e) => (e.direction === "inbound" ? "Inbound" : "Outbound") },
              { header: "Rule", numeric: true, cell: (e) => ruleNumber(e.ruleNumber) },
              { header: "Traffic", cell: (e) => trafficText(e) },
              { header: "Range", cell: (e) => <span className="num">{e.cidr}</span> },
              { header: "Action", cell: (e) => (e.action === "allow" ? "Allow" : "Deny") },
            ]}
          />
        </ConsoleContainer>
      ))}
    </div>
  );
}

export function GatewaysTab({ topology }: { topology: TTopology }) {
  const subnetName = (id: string) => topology.subnets.find((s) => s.id === id)?.name ?? id;
  return (
    <div className="flex flex-col gap-5">
      <ConsoleContainer title="Internet gateways" counter={`(${topology.internetGateways.length})`}>
        <SimpleTable
          rows={topology.internetGateways}
          keyOf={(g) => g.id}
          empty="No internet gateway: nothing in this VPC is public."
          columns={[{ header: "Internet gateway", cell: (g) => <NameAndId name={g.name} id={g.id} /> }]}
        />
      </ConsoleContainer>
      <ConsoleContainer title="NAT gateways" counter={`(${topology.natGateways.length})`}>
        <SimpleTable
          rows={topology.natGateways}
          keyOf={(n) => n.id}
          empty="No NAT gateways."
          columns={[
            { header: "NAT gateway", cell: (n) => <NameAndId name={n.name} id={n.id} /> },
            { header: "State", cell: (n) => n.state },
            { header: "Subnet", cell: (n) => subnetName(n.subnetId) },
            { header: "Public IP", cell: (n) => <span className="num">{n.publicIp ?? "-"}</span> },
          ]}
        />
      </ConsoleContainer>
      <ConsoleContainer title="Endpoints" counter={`(${topology.endpoints.length})`}>
        <SimpleTable
          rows={topology.endpoints}
          keyOf={(e) => e.id}
          empty="No endpoints."
          columns={[
            { header: "Endpoint", cell: (e) => <NameAndId name={null} id={e.id} /> },
            { header: "Service", cell: (e) => e.service },
            { header: "Type", cell: (e) => e.type },
            { header: "State", cell: (e) => e.state },
          ]}
        />
      </ConsoleContainer>
    </div>
  );
}

export function TagsTab({ topology }: { topology: TTopology }) {
  return (
    <ConsoleContainer title="Tags" counter={`(${topology.vpc.tags.length})`}>
      <SimpleTable
        rows={topology.vpc.tags}
        keyOf={(t) => t.key}
        empty="No tags."
        columns={[
          { header: "Key", cell: (t) => t.key },
          { header: "Value", cell: (t) => t.value },
        ]}
      />
    </ConsoleContainer>
  );
}
