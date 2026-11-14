import { CalendarClock, History, Medal, Trophy } from "lucide-react";

import { EmptyState } from "@/components/room/empty-state";
import { PlayerAvatar } from "@/components/room/player-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  HistoryEntry,
  HistoryList,
  RankingRow,
  SessionRanking,
} from "@/lib/api/types";
import { formatDateTime, formatScore } from "@/lib/format";
import { cn } from "@/lib/utils";

function rankStyle(rank: number): string {
  if (rank === 1) return "bg-amber-400/15 text-amber-700 dark:text-amber-300";
  if (rank === 2)
    return "bg-slate-400/15 text-slate-700 dark:text-slate-300";
  if (rank === 3)
    return "bg-orange-500/15 text-orange-700 dark:text-orange-300";
  return "bg-muted text-muted-foreground";
}

export function RankingRows({
  rows,
  myPlayerId,
  compact = false,
}: {
  rows: RankingRow[];
  myPlayerId?: string;
  compact?: boolean;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Trophy}
        title="本场还没有成绩"
        description="没有玩家提交答案，或本场尚未开始。"
        className="border-0 py-6"
      />
    );
  }

  return (
    <ul className="divide-y divide-border/70">
      {rows.map((row) => {
        const mine = row.playerId === myPlayerId;
        return (
          <li
            key={row.playerId}
            className={cn(
              "flex items-center gap-3 py-3",
              mine && "bg-primary/[0.05] -mx-2 rounded-md px-2",
            )}
          >
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                rankStyle(row.rank),
              )}
            >
              {row.rank}
            </span>
            {!compact && <PlayerAvatar nickname={row.nickname} />}
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                {row.nickname}
                {mine && (
                  <Badge variant="outline" className="text-[10px]">
                    我
                  </Badge>
                )}
              </p>
              <p className="text-muted-foreground text-[11px]">
                作答 {row.answeredCount} 题
              </p>
            </div>
            <span className="text-lg font-semibold tabular-nums">
              {formatScore(row.totalScore)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function RankingPanel({
  ranking,
  history,
  myPlayerId,
  title = "本场总成绩",
  showHistory = false,
  onViewHistory,
}: {
  ranking: SessionRanking;
  history?: HistoryList;
  myPlayerId?: string;
  title?: string;
  showHistory?: boolean;
  onViewHistory?: (entry: HistoryEntry) => void;
}) {
  const winner = ranking.rows[0];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Medal className="size-4 text-amber-500" />
            {title}
            <Badge variant="secondary">{ranking.totalQuestions} 题</Badge>
            {winner && (
              <span className="text-muted-foreground ml-auto text-xs font-normal">
                本场第一 · {winner.nickname}
              </span>
            )}
          </CardTitle>
          <p className="text-muted-foreground text-xs leading-relaxed">
            总分相加，同分并列；未作答计 0 分，不考虑答题速度。满分{" "}
            {ranking.totalPossibleScore} 分。
          </p>
        </CardHeader>
        <CardContent>
          <RankingRows rows={ranking.rows} myPlayerId={myPlayerId} />
        </CardContent>
      </Card>

      {showHistory && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="size-4" />
              历史赛次
            </CardTitle>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {history?.contentNotice ??
                "历史记录展示题目当前内容；历史作答的距离与得分在结算时已固化，不会因题目编辑或评分规则调整而重算。"}
            </p>
          </CardHeader>
          <CardContent>
            {!history || history.sessions.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                还没有已结束的赛次。
              </p>
            ) : (
              <div className="space-y-2">
                {history.sessions.map((entry) => (
                  <HistoryItem
                    key={entry.id}
                    entry={entry}
                    onView={onViewHistory}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function HistoryItem({
  entry,
  onView,
}: {
  entry: HistoryEntry;
  onView?: (entry: HistoryEntry) => void;
}) {
  const winnerNames = entry.winners.map((player) => player.nickname).join("、");
  return (
    <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
      <span className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold">
        {entry.sequence}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          第 {entry.sequence} 场
          {winnerNames ? ` · ${winnerNames} 第一` : ""}
        </p>
        <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
          <span className="flex items-center gap-1">
            <CalendarClock className="size-3" />
            {formatDateTime(entry.startedAt ?? entry.createdAt)}
          </span>
          <span>{entry.totalQuestions} 题</span>
          <span>{entry.playerCount} 人</span>
          {entry.topScore !== null && <span>最高 {entry.topScore} 分</span>}
        </p>
      </div>
      {onView && (
        <Button variant="outline" size="sm" onClick={() => onView(entry)}>
          查看详情
        </Button>
      )}
    </div>
  );
}
