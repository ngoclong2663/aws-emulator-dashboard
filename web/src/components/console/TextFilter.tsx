import { SearchIcon, XIcon } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type TextFilterProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  countText?: string;
  className?: string;
  mono?: boolean;
};

/** Cloudscape text filter: search icon, clear button and a match count. */
export function TextFilter({ value, onChange, placeholder, countText, className, mono }: TextFilterProps) {
  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <div className="relative w-full max-w-md">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-counter" aria-hidden="true" />
        <Input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className={cn("h-8 rounded-lg border-control pr-8 pl-9 [&::-webkit-search-cancel-button]:hidden", mono && "font-mono text-[13px]")}
        />
        {value ? (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear filter"
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-0.5 text-counter hover:text-foreground"
          >
            <XIcon className="size-4" />
          </button>
        ) : null}
      </div>
      {value && countText ? <span className="num text-counter">{countText}</span> : null}
    </div>
  );
}
