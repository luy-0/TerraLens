import { Timer } from "lucide-react";

import { Progress } from "@/components/ui/progress";
import { useCountdown } from "@/hooks/use-countdown";
import { cn } from "@/lib/utils";

export function AnswerCountdown({
  deadlineAt,
  serverTime,
  totalSeconds,
  size = "md",
  className,
}: {
  deadlineAt: string | null;
  serverTime?: string | null;
  totalSeconds: number;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const { seconds, remainingMs, expired } = useCountdown(
    deadlineAt,
    serverTime,
    true,
  );
  const urgent = seconds !== null && seconds <= 10;
  const progress =
    remainingMs !== null && totalSeconds > 0
      ? (remainingMs / (totalSeconds * 1000)) * 100
      : 0;

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center gap-2">
        <Timer
          className={cn(
            "text-muted-foreground size-4",
            urgent && "text-destructive",
          )}
        />
        <span
          className={cn(
            "font-mono font-semibold tabular-nums",
            size === "sm" && "text-sm",
            size === "md" && "text-lg",
            size === "lg" && "text-4xl sm:text-5xl",
            urgent && !expired && "text-destructive",
          )}
        >
          {seconds === null ? "—" : formatClock(seconds)}
        </span>
        {size !== "sm" && (
          <span className="text-muted-foreground text-xs">
            {expired ? "本题已结束" : "剩余作答时间"}
          </span>
        )}
      </div>
      <Progress
        value={progress}
        className={cn(
          "h-1.5",
          urgent && "[&>div]:bg-destructive",
          expired && "[&>div]:bg-muted-foreground/40",
        )}
      />
    </div>
  );
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
