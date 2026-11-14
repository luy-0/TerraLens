import { Users } from "lucide-react";

import { cn } from "@/lib/utils";
import type { PlayerSummary } from "@/lib/api/types";

export function PlayerAvatar({
  nickname,
  className,
}: {
  nickname: string;
  className?: string;
}) {
  const initial = Array.from(nickname.trim())[0] ?? "玩";
  return (
    <span
      className={cn(
        "bg-secondary text-secondary-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        className,
      )}
      aria-hidden
    >
      {initial}
    </span>
  );
}

export function PlayerList({
  players,
  className,
  emptyLabel = "还没有玩家加入",
}: {
  players: PlayerSummary[];
  className?: string;
  emptyLabel?: string;
}) {
  if (players.length === 0) {
    return (
      <div
        className={cn(
          "text-muted-foreground flex items-center gap-2 rounded-lg border border-dashed px-3 py-4 text-sm",
          className,
        )}
      >
        <Users className="size-4 opacity-60" />
        {emptyLabel}
      </div>
    );
  }

  return (
    <ul className={cn("divide-y divide-border/70", className)}>
      {players.map((player) => (
        <li key={player.id} className="flex items-center gap-2.5 py-2">
          <PlayerAvatar nickname={player.nickname} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {player.nickname}
          </span>
        </li>
      ))}
    </ul>
  );
}
