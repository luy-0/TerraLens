import { cn } from "@/lib/utils";
import type { ConnectionState } from "@/hooks/use-room-live";

const copy: Record<
  ConnectionState,
  { label: string; dot: string; tone: string }
> = {
  connecting: {
    label: "连接中",
    dot: "bg-muted-foreground animate-soft-pulse",
    tone: "text-muted-foreground",
  },
  connected: {
    label: "已同步",
    dot: "bg-emerald-500",
    tone: "text-emerald-700 dark:text-emerald-400",
  },
  reconnecting: {
    label: "重连中 · 轮询补偿",
    dot: "bg-amber-500 animate-soft-pulse",
    tone: "text-amber-700 dark:text-amber-400",
  },
  offline: {
    label: "已断线 · 正在重试",
    dot: "bg-destructive",
    tone: "text-destructive",
  },
};

export function ConnectionBadge({
  state,
  compact = false,
  className,
}: {
  state: ConnectionState;
  compact?: boolean;
  className?: string;
}) {
  const item = copy[state];
  return (
    <span
      className={cn(
        "border-border/80 bg-card/80 inline-flex items-center gap-1.5 rounded-full border backdrop-blur",
        compact ? "size-6 justify-center" : "px-2.5 py-1 text-[11px] font-medium",
        item.tone,
        className,
      )}
      title={`${item.label} · 状态通过 SSE 推送，断线时自动轮询补偿`}
      aria-label={item.label}
    >
      <span className={cn("size-1.5 rounded-full", item.dot)} />
      {!compact && item.label}
    </span>
  );
}
