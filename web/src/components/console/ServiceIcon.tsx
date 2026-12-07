import type { TService, TServiceCategory } from "@/lib/services";
import { cn } from "@/lib/utils";

const TONES: Record<TServiceCategory, string> = {
  Compute: "bg-service-compute",
  Storage: "bg-service-storage",
  Database: "bg-service-database",
  Networking: "bg-service-networking",
  "Application integration": "bg-service-integration",
  // AWS draws analytics in the same purple as networking.
  Analytics: "bg-service-networking",
  "Security and identity": "bg-service-security",
  Management: "bg-service-integration",
};

/** A service's tile: our own glyph on its category's colour. */
export function ServiceIcon({ service, size = "md" }: { service: TService; size?: "sm" | "md" | "lg" }) {
  const Icon = service.icon;
  return (
    <span
      aria-hidden="true"
      className={cn("grid shrink-0 place-items-center rounded-[3px] text-service-glyph", TONES[service.category], { sm: "size-5 [&>svg]:size-3.5", md: "size-6 [&>svg]:size-4", lg: "size-10 [&>svg]:size-6" }[size])}
    >
      <Icon strokeWidth={1.75} />
    </span>
  );
}
