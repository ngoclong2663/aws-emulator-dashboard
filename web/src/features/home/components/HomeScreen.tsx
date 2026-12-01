"use client";

import { PlainFrame } from "@/components/app-shell/AppShell";
import { ConnectSnippet } from "@/features/emulator/components/ConnectPanel";

import { EmulatorWidget } from "./EmulatorWidget";
import { GetStartedWidget } from "./GetStartedWidget";
import { RecentWidget } from "./RecentWidget";
import { ResourcesWidget } from "./ResourcesWidget";

/** The AWS console's home page: recent services beside the health of what runs them, then what exists. */
export function HomeScreen() {
  return (
    <PlainFrame>
      <h1 className="text-2xl leading-8 font-bold">Console Home</h1>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2 xl:grid-cols-4">
        <RecentWidget className="lg:col-span-2" />
        <GetStartedWidget />
        <EmulatorWidget />
        <ResourcesWidget className="lg:col-span-2" />
        <ConnectSnippet className="lg:col-span-2" />
      </div>
    </PlainFrame>
  );
}
