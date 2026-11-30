"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { errorMessage } from "@/lib/form-errors";
import { formatCount } from "@/lib/format";

import { deleteSubnetApi, setRouteTableApi } from "../api/vpc-api";
import { useVpcMutation } from "../hooks/use-vpc";
import type { TSubnet, TTopology } from "../types";
import { CreateSubnetDialog } from "./CreateDialogs";
import { FormDialog } from "@/components/console/FormDialog";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { NameAndId, useConfirmDelete } from "./parts";

const MAIN = "main";

function RouteTableDialog({ subnet, topology, onClose }: { subnet: TSubnet; topology: TTopology; onClose: () => void }) {
  const [value, setValue] = useState(subnet.explicitRouteTable ? (subnet.routeTableId ?? MAIN) : MAIN);
  const [error, setError] = useState<string | null>(null);
  const save = useVpcMutation((id: string | null) => setRouteTableApi(subnet.id, id));
  const main = topology.routeTables.find((r) => r.main);
  return (
    <FormDialog
      title="Edit route table"
      description={`Of subnet ${subnet.name ?? subnet.id}.`}
      submitLabel="Save"
      pending={save.isPending}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await save.mutateAsync(value === MAIN ? null : value);
          toast.success("Saved the route table");
          onClose();
        } catch (err) {
          setError(errorMessage(err, "The route table could not be changed"));
        }
      }}
    >
      <Field>
        <FieldLabel>Route table</FieldLabel>
        <ConsoleSelect
          label="Route table"
          value={value}
          onChange={setValue}
          options={[
            { value: MAIN, label: `The VPC's main route table${main ? ` (${main.name ?? main.id})` : ""}` },
            ...topology.routeTables.map((r) => ({ value: r.id, label: `${r.name ? `${r.name} (${r.id})` : r.id}${r.main ? ", explicitly" : ""}` })),
          ]}
        />
        <FieldDescription>It decides whether the subnet is public, private or isolated.</FieldDescription>
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </FormDialog>
  );
}

export function SubnetsTab({ topology }: { topology: TTopology }) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TSubnet | null>(null);
  const del = useConfirmDelete();
  const tableName = (s: TSubnet) => {
    const table = topology.routeTables.find((r) => r.id === s.routeTableId);
    return `${table?.name ?? table?.id ?? "-"}${s.explicitRouteTable ? "" : " (main)"}`;
  };
  return (
    <ConsoleContainer
      title="Subnets"
      counter={`(${topology.subnets.length})`}
      actions={<ConsoleButton onClick={() => setCreating(true)}>Create subnet</ConsoleButton>}
    >
      <SimpleTable
        rows={topology.subnets}
        keyOf={(s) => s.id}
        empty="This VPC has no subnets yet."
        columns={[
          { header: "Subnet", cell: (s) => <NameAndId name={s.name} id={s.id} /> },
          { header: "Type", cell: (s) => s.kind },
          { header: "IPv4 range", cell: (s) => <span className="num">{s.cidr}</span> },
          { header: "Zone", cell: (s) => s.availabilityZone },
          { header: "Free IPs", numeric: true, cell: (s) => formatCount(s.availableIps) },
          { header: "Public IP", cell: (s) => (s.autoAssignPublicIp ? "Auto" : "Off") },
          { header: "Route table", cell: tableName },
          {
            header: "Actions",
            cell: (s) => (
              <span className="flex justify-end gap-4">
                <RowAction label={`Edit route table of ${s.name ?? s.id}`} onClick={() => setEditing(s)}>
                  Edit route table
                </RowAction>
                <RowAction label={`Delete subnet ${s.name ?? s.id}`} onClick={() => del.ask({ title: "Delete subnet", what: `subnet ${s.name ?? s.id}`, confirm: s.id, run: () => deleteSubnetApi(s.id) })}>
                  Delete
                </RowAction>
              </span>
            ),
          },
        ]}
      />
      {creating ? <CreateSubnetDialog topology={topology} onClose={() => setCreating(false)} /> : null}
      {editing ? <RouteTableDialog subnet={editing} topology={topology} onClose={() => setEditing(null)} /> : null}
      {del.dialog}
    </ConsoleContainer>
  );
}
