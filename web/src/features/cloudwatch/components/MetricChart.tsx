"use client";

import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";

import { SimpleTable } from "@/components/console/SimpleTable";

import type { TPoint } from "../types";

const HEIGHT = 200;
const PAD = { top: 12, right: 16, bottom: 28, left: 52 };

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const timeOf = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const stampOf = (iso: string) => new Date(iso).toLocaleString("en-GB", { hour12: false, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Round ticks from 0 (or the lowest value) up past the highest. */
function ticksFor(lo: number, hi: number): number[] {
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(lo / step) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 0.001; v += step) out.push(Number(v.toPrecision(12)));
  if (out[out.length - 1] < hi) out.push(Number((out[out.length - 1] + step).toPrecision(12)));
  return out;
}

type TChartProps = {
  points: TPoint[];
  /** The graph spans from..to (ms); gaps longer than a period break the line. */
  from: number;
  to: number;
  period: number;
  label: string;
  threshold?: number | null;
  /** Per point: crosses the threshold. */
  breaching?: boolean[];
  /** Dim the drawing while a new range loads. */
  stale?: boolean;
};

/** One metric over time, with the alarm's threshold when there is one. */
export function MetricChart({ points, from, to, period, label, threshold = null, breaching, stale = false }: TChartProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const values = points.map((p) => p.v);
  const lo = Math.min(0, ...values, ...(threshold === null ? [] : [threshold]));
  const hi = Math.max(...values, ...(threshold === null ? [] : [threshold]), lo + 1);
  const ticks = ticksFor(lo, hi);
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (ms: number) => PAD.left + ((ms - from) / Math.max(1, to - from)) * plotW;
  const y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin || 1)) * plotH;
  const xs = points.map((p) => new Date(p.t).getTime());

  /** Separate runs where a period has no datapoint: missing data shows as a gap. */
  const runs: number[][] = [];
  xs.forEach((t, i) => {
    if (i > 0 && t - xs[i - 1] <= period * 1000 * 1.5) runs[runs.length - 1].push(i);
    else runs.push([i]);
  });
  const timeTicks = Array.from({ length: 5 }, (_, i) => from + ((to - from) * i) / 4);

  const nearest = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || !points.length) return null;
    const px = clientX - rect.left;
    let best = 0;
    xs.forEach((t, i) => {
      if (Math.abs(x(t) - px) < Math.abs(x(xs[best]) - px)) best = i;
    });
    return best;
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => setActive(nearest(e.clientX));
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!points.length) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : points.length)) + step)));
    }
  };
  const a = active !== null ? points[active] : null;
  const ax = active !== null ? x(xs[active]) : 0;
  const tipLeft = Math.min(Math.max(ax + 12, 0), width - 170);

  return (
    <div className="flex flex-col gap-2">
      <div ref={box} className={`relative w-full transition-opacity ${stale ? "opacity-50" : ""}`}>
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${label}: ${points.length} datapoints${threshold === null ? "" : `, threshold ${threshold}`}. Use the arrow keys to read them.`}
          tabIndex={points.length ? 0 : -1}
          className="block touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onPointerMove={onMove}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="num fill-counter text-[11px]">
                {Math.abs(t) >= 10_000 ? compact.format(t) : numberFormat.format(t)}
              </text>
            </g>
          ))}
          {timeTicks.map((t, i) => (
            <text key={t} x={x(t)} y={HEIGHT - 8} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} className="num fill-counter text-[11px]">
              {timeOf(t)}
            </text>
          ))}
          {threshold !== null ? (
            <g>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(threshold)} y2={y(threshold)} className="stroke-negative" strokeWidth={1.5} />
              <text x={width - PAD.right} y={y(threshold) - 5} textAnchor="end" className="num fill-foreground text-[11px] font-bold">
                Threshold {numberFormat.format(threshold)}
              </text>
            </g>
          ) : null}
          {runs.map((run) =>
            run.length > 1 ? (
              <polyline key={run[0]} points={run.map((i) => `${x(xs[i])},${y(points[i].v)}`).join(" ")} fill="none" className="stroke-chart-1" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ) : null,
          )}
          {points.map((p, i) => (
            <circle key={p.t} cx={x(xs[i])} cy={y(p.v)} r={breaching?.[i] ? 5 : 4} className={`${breaching?.[i] ? "fill-negative" : "fill-chart-1"} stroke-surface`} strokeWidth={2} />
          ))}
          {a ? <line x1={ax} x2={ax} y1={PAD.top} y2={PAD.top + plotH} className="stroke-counter" strokeWidth={1} /> : null}
        </svg>
        {a ? (
          <div role="status" className="pointer-events-none absolute top-1 flex w-40 flex-col rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs shadow-sm" style={{ left: tipLeft }}>
            <span className="num text-sm font-bold">{numberFormat.format(a.v)}</span>
            <span className="text-counter">{stampOf(a.t)}</span>
            {breaching?.[active ?? 0] ? <span className="font-bold">Crosses the threshold</span> : null}
          </div>
        ) : null}
        {!points.length ? <p className="absolute inset-0 flex items-center justify-center text-counter">No datapoints in this range.</p> : null}
      </div>
      {breaching?.some(Boolean) ? (
        <p className="flex items-center gap-2 text-xs text-counter">
          <svg width="12" height="12" aria-hidden="true">
            <circle cx="6" cy="6" r="5" className="fill-negative" />
          </svg>
          Datapoint that crosses the threshold
        </p>
      ) : null}
      {points.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-bold text-link">Datapoints as a table ({points.length})</summary>
          <div className="mt-2 max-h-64 overflow-auto">
            <SimpleTable<TPoint>
              rows={[...points].reverse()}
              keyOf={(p) => p.t}
              empty="None."
              columns={[
                { header: "Time", cell: (p) => <span className="num">{stampOf(p.t)}</span> },
                { header: "Value", numeric: true, cell: (p) => numberFormat.format(p.v) },
                ...(breaching ? [{ header: "Crosses the threshold", cell: (p: TPoint) => (breaching[points.indexOf(p)] ? "Yes" : "No") }] : []),
              ]}
            />
          </div>
        </details>
      ) : null}
    </div>
  );
}
