"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { createRuleApi } from "../api/vpc-api";
import { useVpcMutation } from "../hooks/use-vpc";
import { createRuleSchema, type TCreateRuleBody } from "../schemas/vpc-schemas";
import type { TDirection, TSecurityGroup } from "../types";
import { FormDialog } from "@/components/console/FormDialog";

const PRESETS = [
  { value: "443", label: "HTTPS (TCP 443)" },
  { value: "80", label: "HTTP (TCP 80)" },
  { value: "22", label: "SSH (TCP 22)" },
  { value: "5432", label: "PostgreSQL (TCP 5432)" },
  { value: "3306", label: "MySQL (TCP 3306)" },
  { value: "6379", label: "Redis (TCP 6379)" },
  { value: "tcp", label: "Custom TCP" },
  { value: "udp", label: "Custom UDP" },
  { value: "icmp", label: "All ICMP (IPv4)" },
  { value: "all", label: "All traffic" },
] as const;
type TPreset = (typeof PRESETS)[number]["value"];

const CIDR_PEER = "cidr";
const portNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : undefined);

/** "8000" or "8000-8100". */
function parsePorts(text: string): { fromPort?: number; toPort?: number } {
  const [from, to] = text.split("-");
  const fromPort = portNumber(from ?? "");
  return { fromPort, toPort: to === undefined ? fromPort : portNumber(to) };
}

export function AddRuleDialog({ group, groups, onClose }: { group: TSecurityGroup; groups: TSecurityGroup[]; onClose: () => void }) {
  const [direction, setDirection] = useState<TDirection>("inbound");
  const [preset, setPreset] = useState<TPreset>("443");
  const [ports, setPorts] = useState("");
  const [peerKind, setPeerKind] = useState<string>(CIDR_PEER);
  const [cidr, setCidr] = useState("0.0.0.0/0");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = useVpcMutation((body: TCreateRuleBody) => createRuleApi(group.id, body));
  const custom = preset === "tcp" || preset === "udp";

  const submit = async () => {
    const protocol = custom || preset === "icmp" || preset === "all" ? preset : "tcp";
    const range = custom ? parsePorts(ports) : protocol === "tcp" ? { fromPort: Number(preset), toPort: Number(preset) } : {};
    const parsed = createRuleSchema.safeParse({ direction, protocol, ...range, peer: peerKind === CIDR_PEER ? cidr : peerKind, description });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the values");
    try {
      await create.mutateAsync(parsed.data);
      toast.success("Added the rule");
      onClose();
    } catch (err) {
      setError(errorMessage(err, "The rule could not be added"));
    }
  };

  return (
    <FormDialog
      title="Add rule"
      description={`To security group ${group.name}.`}
      submitLabel="Add rule"
      pending={create.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <RadioRow
        label="Direction"
        value={direction}
        onChange={setDirection}
        options={[
          { value: "inbound", label: "Inbound", hint: "Traffic to the resource" },
          { value: "outbound", label: "Outbound", hint: "Traffic from the resource" },
        ]}
      />
      <Field>
        <FieldLabel>Traffic</FieldLabel>
        <ConsoleSelect label="Traffic" value={preset} options={[...PRESETS]} onChange={setPreset} />
      </Field>
      {custom ? (
        <Field>
          <FieldLabel htmlFor="rule-ports">Ports</FieldLabel>
          <Input id="rule-ports" autoComplete="off" placeholder="8000 or 8000-8100" value={ports} onChange={(e) => setPorts(e.target.value)} />
        </Field>
      ) : null}
      <Field>
        <FieldLabel>{direction === "inbound" ? "From" : "To"}</FieldLabel>
        <ConsoleSelect
          label="Peer"
          value={peerKind}
          onChange={setPeerKind}
          options={[{ value: CIDR_PEER, label: "IPv4 range" }, ...groups.map((g) => ({ value: g.id, label: g.id === group.id ? "This group" : `${g.name} (${g.id})` }))]}
        />
      </Field>
      {peerKind === CIDR_PEER ? (
        <Field>
          <FieldLabel htmlFor="rule-cidr">IPv4 range</FieldLabel>
          <Input id="rule-cidr" autoComplete="off" spellCheck={false} value={cidr} onChange={(e) => setCidr(e.target.value)} />
          <FieldDescription>0.0.0.0/0 is anywhere.</FieldDescription>
        </Field>
      ) : null}
      <Field>
        <FieldLabel htmlFor="rule-description">
          Description <span className="font-normal text-counter">- optional</span>
        </FieldLabel>
        <Input id="rule-description" autoComplete="off" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {error ? <FieldError>{error}</FieldError> : null}
    </FormDialog>
  );
}
