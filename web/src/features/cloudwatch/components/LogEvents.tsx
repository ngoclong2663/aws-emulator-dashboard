import type { TLogEvent } from "../types";

const stampOf = (iso: string) => new Date(iso).toLocaleString("en-GB", { hour12: false, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Log lines, newest first, as monospaced text. */
export function LogEvents({ events, label, showStream = false }: { events: TLogEvent[]; label: string; showStream?: boolean }) {
  if (!events.length) return null;
  return (
    <ol aria-label={label} className="flex max-h-[28rem] flex-col overflow-auto rounded-lg border border-border">
      {events.map((e, i) => (
        <li key={`${e.t}:${i}`} className="flex flex-col gap-0.5 border-b border-border px-3 py-1.5 last:border-b-0 lg:flex-row lg:gap-4">
          <span className="num shrink-0 text-xs text-counter lg:w-36 lg:pt-0.5">
            {stampOf(e.t)}
            {showStream && e.stream ? <span className="block break-all">{e.stream}</span> : null}
          </span>
          <span className="font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">{e.message}</span>
        </li>
      ))}
    </ol>
  );
}
