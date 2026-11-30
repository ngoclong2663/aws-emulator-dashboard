"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { setProtectionApi, setStreamApi, setTtlApi } from "../api/dynamodb-api";
import { useTableMutation, useTtl } from "../hooks/use-table";
import { ttlSchema, type TTtlBody } from "../schemas/dynamodb-schemas";
import type { TStreamView, TTableDetails, TTimeToLive } from "../types";

const VIEWS: { value: TStreamView; label: string }[] = [
  { value: "NEW_AND_OLD_IMAGES", label: "New and old images" },
  { value: "NEW_IMAGE", label: "New image" },
  { value: "OLD_IMAGE", label: "Old image" },
  { value: "KEYS_ONLY", label: "Keys only" },
];
const isOn = (ttl: TTimeToLive | undefined) => ttl?.status === "ENABLED" || ttl?.status === "ENABLING";

function TtlDialog({ table, ttl, onClose }: { table: string; ttl: TTimeToLive; onClose: () => void }) {
  const on = isOn(ttl);
  const [attribute, setAttribute] = useState(ttl.attribute ?? "");
  const [error, setError] = useState<string | null>(null);
  const save = useTableMutation(table, (body: TTtlBody) => setTtlApi(table, body));
  return (
    <FormDialog
      title={on ? "Turn off TTL" : "Turn on TTL"}
      submitLabel={on ? "Turn off" : "Turn on"}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        const parsed = ttlSchema.safeParse({ enabled: !on, attribute });
        if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Enter an attribute name");
        try {
          await save.mutateAsync(parsed.data);
          toast.success(on ? "Turned off TTL" : "Turned on TTL");
          onClose();
        } catch (err) {
          setError(errorMessage(err, "TTL could not be changed"));
        }
      }}
    >
      {on ? (
        <p>Items stop expiring. {ttl.attribute} stays on the items.</p>
      ) : (
        <>
          <ConsoleAlert type="warning" title="Items that have already expired are deleted">
            The emulator deletes them within seconds. On AWS it can take days.
          </ConsoleAlert>
          <Field>
            <FieldLabel htmlFor="ttl-attribute">Attribute with the expiry time</FieldLabel>
            <Input id="ttl-attribute" autoComplete="off" spellCheck={false} placeholder="expiresAt" value={attribute} onChange={(e) => setAttribute(e.target.value)} />
            <FieldDescription>A Number: seconds since 1970.</FieldDescription>
          </Field>
        </>
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </FormDialog>
  );
}

function StreamDialog({ details, onClose }: { details: TTableDetails; onClose: () => void }) {
  const on = details.streamEnabled;
  const [view, setView] = useState<TStreamView>("NEW_AND_OLD_IMAGES");
  const [error, setError] = useState<string | null>(null);
  const save = useTableMutation(details.name, (viewType: TStreamView | null) => setStreamApi(details.name, viewType));
  return (
    <FormDialog
      title={on ? "Turn off stream" : "Turn on stream"}
      submitLabel={on ? "Turn off" : "Turn on"}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await save.mutateAsync(on ? null : view);
          toast.success(on ? "Turned off the stream" : "Turned on the stream");
          onClose();
        } catch (err) {
          setError(errorMessage(err, "The stream could not be changed"));
        }
      }}
    >
      {on ? (
        <p>Consumers stop receiving changes. To use another view type, turn it off and on again.</p>
      ) : (
        <Field>
          <FieldLabel>View type</FieldLabel>
          <ConsoleSelect label="View type" value={view} options={VIEWS} onChange={setView} />
        </Field>
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </FormDialog>
  );
}

export function SettingsPanel({ details }: { details: TTableDetails }) {
  const ttl = useTtl(details.name);
  const protect = useTableMutation(details.name, (enabled: boolean) => setProtectionApi(details.name, enabled));
  const [dialog, setDialog] = useState<"ttl" | "stream" | null>(null);
  const ready = details.status === "ACTIVE";
  return (
    <ConsoleContainer
      title="Settings"
      actions={
        <>
          <ConsoleButton disabled={!ready || !ttl.data} onClick={() => setDialog("ttl")}>
            {isOn(ttl.data) ? "Turn off TTL" : "Turn on TTL"}
          </ConsoleButton>
          <ConsoleButton disabled={!ready} onClick={() => setDialog("stream")}>
            {details.streamEnabled ? "Turn off stream" : "Turn on stream"}
          </ConsoleButton>
          <ConsoleButton
            disabled={!ready || protect.isPending}
            onClick={async () => {
              try {
                await protect.mutateAsync(!details.deletionProtection);
                toast.success(details.deletionProtection ? "Turned off deletion protection" : "Turned on deletion protection");
              } catch (err) {
                toast.error(errorMessage(err, "Deletion protection could not be changed"));
              }
            }}
          >
            {details.deletionProtection ? "Turn off protection" : "Turn on protection"}
          </ConsoleButton>
        </>
      }
    >
      <KeyValueGrid
        items={[
          { label: "Time to live (TTL)", value: ttl.isError ? "Couldn't load" : !ttl.data ? "…" : isOn(ttl.data) ? `On, by ${ttl.data.attribute}` : "Off" },
          { label: "DynamoDB stream", value: details.streamEnabled ? `On (${details.streamViewType ?? "-"})` : "Off" },
          { label: "Deletion protection", value: details.deletionProtection ? "On" : "Off" },
        ]}
      />
      {dialog === "ttl" && ttl.data ? <TtlDialog table={details.name} ttl={ttl.data} onClose={() => setDialog(null)} /> : null}
      {dialog === "stream" ? <StreamDialog details={details} onClose={() => setDialog(null)} /> : null}
    </ConsoleContainer>
  );
}
