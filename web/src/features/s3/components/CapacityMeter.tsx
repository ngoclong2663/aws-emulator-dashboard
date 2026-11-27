import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";

type CapacityMeterProps = {
  count: number;
  max: number;
  /** "row": figure over a thin bar, for tables. "full": Cloudscape progress bar with label and note. */
  size?: "row" | "full";
  className?: string;
};

/**
 * The emulator keeps at most 1,000 objects per bucket. The fill is the true ratio,
 * and it turns to the error colour from 90%.
 */
export function CapacityMeter({ count, max, size = "row", className }: CapacityMeterProps) {
  const ratio = max > 0 ? Math.min(count / max, 1) : 0;
  const near = ratio >= 0.9;

  if (size === "row") {
    return (
      <div className={cn("inline-flex flex-col items-end gap-1", className)}>
        <span className="num">
          {formatCount(count)}
          <span className="text-counter"> / {formatCount(max)}</span>
        </span>
        <span className="block h-1 w-20 rounded-full bg-progress-track" aria-hidden="true">
          <span className={cn("block h-full rounded-full", near ? "bg-negative" : "bg-primary")} style={{ width: `${ratio * 100}%` }} />
        </span>
      </div>
    );
  }

  return (
    <div className={cn("flex w-full max-w-sm flex-col gap-1", className)}>
      <div className="flex items-center gap-3">
        <div
          className="h-1 flex-1 rounded-full bg-progress-track"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={count}
          aria-label="Objects in this bucket"
        >
          <div className={cn("h-full rounded-full", near ? "bg-negative" : "bg-primary")} style={{ width: `${ratio * 100}%` }} />
        </div>
        <span className={cn("num text-xs", near ? "text-negative" : "text-counter")}>{Math.round(ratio * 100)}%</span>
      </div>
      <span className="num text-xs text-counter">
        {formatCount(count)} of {formatCount(max)} objects (emulator limit per bucket)
      </span>
    </div>
  );
}
