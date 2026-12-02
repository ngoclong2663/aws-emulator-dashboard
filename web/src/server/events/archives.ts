import "server-only";

import { DescribeArchiveCommand, ListArchivesCommand } from "@aws-sdk/client-eventbridge";

import type { TArchive } from "@/features/events/types";
import { getClients } from "@/server/emulator/clients";

import { events, order, pages } from "./shared";

export function listArchives(): Promise<TArchive[]> {
  return events(async () => {
    const { eventbridge } = await getClients();
    const found = await pages(async (NextToken) => {
      const out = await eventbridge.send(new ListArchivesCommand({ NextToken }));
      return { items: out.Archives, next: out.NextToken };
    });
    // Only the details have the pattern.
    const all = await Promise.all(found.map((a) => eventbridge.send(new DescribeArchiveCommand({ ArchiveName: a.ArchiveName }))));
    return all
      .map((a) => ({
        name: a.ArchiveName ?? "",
        bus: a.EventSourceArn?.split(":event-bus/")[1] ?? "",
        state: a.State ?? "",
        pattern: a.EventPattern || null,
        retentionDays: a.RetentionDays ?? 0,
        sizeBytes: a.SizeBytes ?? 0,
        eventCount: a.EventCount ?? 0,
        createdAt: a.CreationTime?.toISOString() ?? null,
      }))
      .sort((a, b) => order(a.name, b.name));
  });
}
