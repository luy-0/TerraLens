import { useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Loader2,
  Play,
  ShieldCheck,
  SquareArrowOutUpRight,
} from "lucide-react";

import { InlineNotice } from "@/components/app/form-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Room } from "@/lib/api/types";

export function StartSessionCard({
  room,
  readyCount,
  totalCount,
  locked,
  busy,
  onOpen,
  onOpenHost,
}: {
  room: Room;
  readyCount: number;
  totalCount: number;
  locked: boolean;
  busy: boolean;
  onOpen: () => void;
  onOpenHost: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const session = room.activeSession;
  const planned = room.settings.plannedQuestions;
  const countMatches = totalCount === planned;
  const readyEnough = countMatches && readyCount >= planned;

  if (session && session.phase !== "finished") {
    return (
      <Card className="border-primary/20 overflow-hidden">
        <div className="bg-primary h-0.5 w-full" />
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <Play className="text-primary size-4" />
            本场已开放
          </CardTitle>
          <p className="text-muted-foreground text-xs leading-relaxed">
            分享房间号或二维码让玩家加入；准备内容已锁定。
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">当前阶段</span>
            <Badge variant="success">
              {session.phase === "waiting" ? "等待开始" : "进行中"}
            </Badge>
          </div>
          <Button className="w-full" onClick={onOpenHost} disabled={busy}>
            <SquareArrowOutUpRight />
            进入主持控场
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (session && session.phase === "finished") {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
            本场已结束
          </CardTitle>
          <p className="text-muted-foreground text-xs leading-relaxed">
            可以在主持控场查看总成绩、再开一赛或复制房间。
          </p>
        </CardHeader>
        <CardContent>
          <Button className="w-full" variant="outline" onClick={onOpenHost}>
            <SquareArrowOutUpRight />
            查看总成绩
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-primary/20 overflow-hidden">
      <div className="bg-primary h-0.5 w-full" />
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          <ClipboardList className="text-primary size-4" />
          开放本场
        </CardTitle>
        <p className="text-muted-foreground text-xs leading-relaxed">
          创建等待开始的赛次。玩家从当前阶段加入，错过的题目不补答。
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">计划题数</span>
            <span className="font-medium">{planned} 题</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">房间题目</span>
            <span className={countMatches ? "font-medium" : "text-destructive font-medium"}>
              {totalCount} 题
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">已就绪</span>
            <span className={readyEnough ? "font-medium" : "text-destructive font-medium"}>
              {readyCount} 题
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">每题时长</span>
            <span className="font-medium">{room.settings.answerSeconds} 秒</span>
          </div>
        </div>

        {!countMatches ? (
          <InlineNotice tone="warning">
            <span className="col-start-2 text-xs leading-relaxed">
              房间题目数 {totalCount} 与计划题数 {planned} 不一致。服务端要求二者相等才能开始，
              请调整设置或题目数量。
            </span>
          </InlineNotice>
        ) : !readyEnough ? (
          <InlineNotice tone="warning">
            <span className="col-start-2 text-xs leading-relaxed">
              还需要 {planned - readyCount} 道已就绪题目。请完成图片、地点名称和答案坐标后设为就绪。
            </span>
          </InlineNotice>
        ) : (
          <p className="text-muted-foreground flex items-start gap-1.5 text-[11px] leading-relaxed">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            创建后题目、顺序和设置将锁定，直到本场结束。
          </p>
        )}

        {error && <p className="text-destructive text-xs">{error}</p>}

        <Button
          className="w-full"
          disabled={!readyEnough || busy || locked}
          onClick={() => {
            setError(null);
            onOpen();
          }}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Play />}
          创建本场并等待玩家
        </Button>
      </CardContent>
    </Card>
  );
}
