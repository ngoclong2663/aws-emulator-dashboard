import type { Metadata } from "next";

import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { CreateDatabaseScreen } from "@/features/rds/components/CreateDatabaseScreen";

export const metadata: Metadata = { title: "Create database" };

export default function CreateDatabasePage() {
  // A second visit starts from an empty form.
  return (
    <ResetOnLeave>
      <CreateDatabaseScreen />
    </ResetOnLeave>
  );
}
