"use client";

import { useRef } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";

/** "Open file": picks a design's .json file. */
export function OpenDesignButton({ onFile }: { onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <ConsoleButton onClick={() => input.current?.click()}>Open file</ConsoleButton>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label="Design file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}
