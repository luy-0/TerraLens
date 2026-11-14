import { cn } from "@/lib/utils";

export function RoomCode({
  code,
  size = "md",
  className,
}: {
  code: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const sizes = {
    sm: "text-sm tracking-[0.18em]",
    md: "text-xl tracking-[0.22em]",
    lg: "text-4xl tracking-[0.26em] sm:text-5xl",
    xl: "text-6xl tracking-[0.24em] sm:text-8xl",
  };
  return (
    <span
      className={cn(
        "font-mono font-semibold tabular-nums text-foreground",
        sizes[size],
        className,
      )}
      aria-label={`房间号 ${code.split("").join(" ")}`}
    >
      {code}
    </span>
  );
}
