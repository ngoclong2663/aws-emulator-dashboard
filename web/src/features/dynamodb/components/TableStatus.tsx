import { StatusIndicator } from "@/components/console/StatusIndicator";

const LABEL: Record<string, string> = {
  ACTIVE: "Active",
  CREATING: "Creating",
  UPDATING: "Updating",
  DELETING: "Deleting",
  ARCHIVING: "Archiving",
  ARCHIVED: "Archived",
};

export function TableStatus({ status }: { status: string }) {
  const label = LABEL[status] ?? status;
  if (status === "ACTIVE") return <StatusIndicator type="success">{label}</StatusIndicator>;
  if (["CREATING", "UPDATING", "DELETING"].includes(status)) return <StatusIndicator type="pending">{label}</StatusIndicator>;
  return <StatusIndicator type="stopped">{label}</StatusIndicator>;
}
