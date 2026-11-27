export function JsonBlock({ text, label }: { text: string; label: string }) {
  return (
    <pre aria-label={label} className="max-h-[28rem] overflow-auto rounded-lg bg-raised p-3 font-mono text-[13px] leading-5">
      {text}
    </pre>
  );
}
