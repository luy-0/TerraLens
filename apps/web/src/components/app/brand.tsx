import { Link } from "react-router-dom";
import { Mountain } from "lucide-react";

import { cn } from "@/lib/utils";

export function Brand({
  to = "/",
  compact = false,
  className,
}: {
  to?: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <Link
      to={to}
      className={cn("group inline-flex items-center gap-2.5", className)}
      aria-label="山河图寻首页"
    >
      <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-lg shadow-sm">
        <Mountain className="size-4.5" strokeWidth={1.8} />
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-serif text-[17px] font-semibold tracking-[0.08em]">
          山河图寻
        </span>
        {!compact && (
          <span className="text-muted-foreground mt-1 text-[10px] font-medium tracking-[0.22em] uppercase">
            TerraLens
          </span>
        )}
      </span>
    </Link>
  );
}
