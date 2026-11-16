import { EyeOff } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * 统一揭题的准备面板。准备期内图片 / 题干 / 地图操作都必须隐藏，
 * 只显示服务端统一下发的揭题倒计时（最多 5 秒）。
 */
export function PrepPanel({
  seconds,
  hint,
  className,
  testId = "question-prep",
}: {
  seconds: number;
  hint: string;
  className?: string;
  testId?: string;
}) {
  return (
    <div
      data-testid="question-prep"
      data-prep-slot={testId}
      className={cn(
        "bg-muted/40 flex flex-col items-center justify-center overflow-hidden rounded-lg border text-center",
        className,
      )}
    >
      <span className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium tracking-[0.18em] uppercase">
        <EyeOff className="size-3.5" />
        准备中
      </span>
      <span
        data-testid={`${testId}-countdown`}
        className="mt-1 font-mono text-4xl font-semibold tabular-nums sm:text-5xl"
      >
        {Math.max(0, seconds)}
      </span>
      <p className="text-muted-foreground mt-2 max-w-xs px-4 text-xs leading-relaxed">
        {hint}
      </p>
    </div>
  );
}
