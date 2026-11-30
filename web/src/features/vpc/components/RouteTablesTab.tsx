"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { errorMessage } from "@/lib/form-errors";

import { createInternetGatewayApi, deleteRouteApi, deleteRouteTableApi } from "../api/vpc-api";
import { useVpcMutation } from "../hooks/use-vpc";
import type { TRoute, TRouteTable, TTopology } from "../types";
import { AddRouteDialog, CreateRouteTableDialog } from "./CreateDialogs";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { useConfirmDelete } from "./parts";

const TARGETS: Record<TRoute["targetType"], string> = {
  local: "Inside the VPC",
  "internet-gateway": "Internet gateway",
  "nat-gateway": "NAT gateway",
  endpoint: "Endpoint",
  other: "Other",
};

export function RouteTablesTab({ topology }: { topology: TTopology }) {
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState<TRouteTable | null>(null);
  const gateway = useVpcMutation(() => createInternetGatewayApi(topology.vpc.id, ""));
  const del = useConfirmDelete();
  const subnetNames = (r: TRouteTable) => {
    const names = topology.subnets.filter((s) => s.routeTableId === r.id).map((s) => s.name ?? s.id);
    return names.length ? `Used by ${names.join(", ")}` : "Not used by any subnet";
  };
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap justify-end gap-2">
        {topology.internetGateways.length === 0 ? (
          <ConsoleButton
            disabled={gateway.isPending}
            onClick={async () => {
              try {
                await gateway.mutateAsync(undefined);
                toast.success("Created and attached an internet gateway");
              } catch (err) {
                toast.error(errorMessage(err, "The internet gateway could not be created"));
              }
            }}
          >
            Create internet gateway
          </ConsoleButton>
        ) : null}
        <ConsoleButton onClick={() => setCreating(true)}>Create route table</ConsoleButton>
      </div>
      {topology.routeTables.map((r) => {
        const label = r.name ?? r.id;
        return (
          <ConsoleContainer
            key={r.id}
            title={label}
            counter={r.main ? "main" : undefined}
            description={
              <>
                <span className="font-mono text-[13px]">{r.id}</span>. {subnetNames(r)}.
              </>
            }
            actions={
              <>
                <ConsoleButton aria-label={`Add route to ${label}`} onClick={() => setAdding(r)}>
                  Add route
                </ConsoleButton>
                <ConsoleButton
                  disabled={r.main}
                  aria-label={`Delete route table ${label}`}
                  onClick={() => del.ask({ title: "Delete route table", what: `route table ${label}`, confirm: r.id, run: () => deleteRouteTableApi(r.id) })}
                >
                  Delete
                </ConsoleButton>
              </>
            }
          >
            <SimpleTable
              rows={r.routes}
              keyOf={(route) => route.destination}
              empty="No routes."
              columns={[
                { header: "Destination", cell: (route) => <span className="num">{route.destination}</span> },
                { header: "Target", cell: (route) => <span className="font-mono text-[13px]">{route.target}</span> },
                { header: "Goes to", cell: (route) => TARGETS[route.targetType] },
                {
                  header: "State",
                  cell: (route) =>
                    route.state === "active" ? <StatusIndicator type="success">Active</StatusIndicator> : <StatusIndicator type="error">Blackhole: the target is gone</StatusIndicator>,
                },
                {
                  header: "Actions",
                  cell: (route) =>
                    // The local route is part of the table; endpoint routes belong to their endpoint.
                    route.targetType === "local" || route.targetType === "endpoint" ? null : (
                      <span className="flex justify-end">
                        <RowAction
                          label={`Delete route ${route.destination} of ${label}`}
                          onClick={() => del.ask({ title: "Delete route", what: `route ${route.destination}`, confirm: route.destination, run: () => deleteRouteApi(r.id, route.destination) })}
                        >
                          Delete
                        </RowAction>
                      </span>
                    ),
                },
              ]}
            />
          </ConsoleContainer>
        );
      })}
      {creating ? <CreateRouteTableDialog vpcId={topology.vpc.id} onClose={() => setCreating(false)} /> : null}
      {adding ? <AddRouteDialog table={adding} topology={topology} onClose={() => setAdding(null)} /> : null}
      {del.dialog}
    </div>
  );
}
