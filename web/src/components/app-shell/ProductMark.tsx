/** The console's mark: a bucket cut by the emulator's dashed "local" line, in the data hue. */
export function ProductMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <rect width="24" height="24" rx="6" className="fill-chart-1" />
      <path d="M6.5 7.5h11l-1.4 10.1a1.6 1.6 0 0 1-1.6 1.4H9.5a1.6 1.6 0 0 1-1.6-1.4L6.5 7.5Z" fill="none" stroke="white" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M7.2 11.5h9.6" stroke="white" strokeWidth="1.6" strokeDasharray="1.8 1.6" />
    </svg>
  );
}
