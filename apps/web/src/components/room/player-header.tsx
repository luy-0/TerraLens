import { UserRound } from "lucide-react";

import { Brand } from "@/components/app/brand";
import { ConnectionBadge } from "@/components/app/connection-badge";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { Button } from "@/components/ui/button";
import { RoomCode } from "@/components/room/room-code";
import { PlayerAvatar } from "@/components/room/player-list";
import type { ConnectionState } from "@/hooks/use-room-live";
import type { GamePhase, PlayerIdentity } from "@/lib/api/types";

export function PlayerHeader({
  code,
  me,
  phase,
  connection,
  onEditNickname,
}: {
  code: string;
  me: PlayerIdentity;
  phase?: GamePhase;
  connection: ConnectionState;
  onEditNickname: () => void;
}) {
  return (
    <header className="bg-background/88 sticky top-0 z-30 border-b backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-2 px-3 sm:px-6">
        <Brand compact className="shrink-0" />
        <span className="bg-border mx-1 hidden h-4 w-px sm:block" />
        <span className="text-muted-foreground hidden items-center gap-1 text-xs sm:flex">
          房间
          <RoomCode code={code} size="sm" className="text-foreground" />
        </span>
        <span className="text-muted-foreground font-mono text-xs sm:hidden">
          {code}
        </span>
        {phase && (
          <span className="text-muted-foreground hidden rounded-full border px-2 py-0.5 text-[10px] md:inline">
            {phase === "waiting"
              ? "等待开始"
              : phase === "answering"
                ? "答题中"
                : phase === "result"
                  ? "本题结果"
                  : "已结束"}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <ConnectionBadge state={connection} compact />
          <Button
            variant="ghost"
            size="sm"
            onClick={onEditNickname}
            className="max-w-28 gap-1.5 px-1.5 text-xs sm:max-w-40 sm:px-2"
            title="修改昵称"
          >
            <PlayerAvatar nickname={me.nickname} className="size-6" />
            <span className="hidden truncate sm:inline">{me.nickname}</span>
            <UserRound className="hidden size-3 text-muted-foreground sm:block" />
          </Button>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
