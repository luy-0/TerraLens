import {
  CheckCircle2,
  Crosshair,
  MapPin,
  Trophy,
  Users,
} from "lucide-react";

import { LocationPicker, type MapPoint } from "@/components/map/location-picker";
import { EmptyState } from "@/components/room/empty-state";
import { ImagePanel } from "@/components/room/image-panel";
import { LocationIntro } from "@/components/room/location-intro";
import { PlayerAvatar } from "@/components/room/player-list";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { QuestionResult } from "@/lib/api/types";
import { formatCoordinates, formatDistance, formatScore } from "@/lib/format";
import { cn } from "@/lib/utils";

function scoreBadge(score: number) {
  if (score >= 90) return "success" as const;
  if (score >= 60) return "default" as const;
  if (score >= 30) return "warning" as const;
  return "muted" as const;
}

export function ResultPanel({
  result,
  scoreDecayMeters,
  imageUrl,
  myPlayerId,
  compact = false,
  layout = "default",
}: {
  result: QuestionResult;
  scoreDecayMeters: number;
  imageUrl?: string | null;
  myPlayerId?: string;
  compact?: boolean;
  /**
   * `player` 将题目图片独立置顶，答案区按“地图 → 文字答案 → 玩家列表”排列；
   * 默认主持人 / 历史布局保持原样。
   */
  layout?: "default" | "player";
}) {
  const markers: MapPoint[] = [
    {
      id: "correct",
      coordinates: result.correctAnswer.coordinates,
      label: "正确答案",
      tone: "correct",
    },
    ...result.submissions.map((submission, index) => ({
      id: submission.playerId,
      coordinates: submission.coordinates,
      label: `${submission.nickname} · ${formatScore(submission.score)}`,
      tone: (submission.playerId === myPlayerId ? "pick" : "player") as
        | "pick"
        | "player",
      number: index + 1,
    })),
  ];

  const mySubmission = myPlayerId
    ? result.submissions.find((item) => item.playerId === myPlayerId)
    : undefined;
  const isPlayer = layout === "player";

  const mapCard = (
    <Card className="overflow-hidden py-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <Crosshair className="text-primary size-4" />
          <span className="text-sm font-medium">答案与提交位置</span>
        </div>
        <span className="text-muted-foreground text-xs">
          第 {result.questionIndex} / {result.totalQuestions} 题 ·{" "}
          {result.answeredCount} / {result.playerCount} 人提交
        </span>
      </div>
      <LocationPicker
        value={null}
        markers={markers}
        fitMarkers
        disabled
        className={cn(
          "rounded-none border-0",
          compact ? "h-64" : "h-72 sm:h-80",
        )}
      />
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 pt-2.5 pb-1.5 text-[11px]">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-emerald-600" />
          正确答案
        </span>
        {mySubmission && (
          <span className="flex items-center gap-1.5">
            <span className="bg-primary size-2 rounded-full" />
            我的提交
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="bg-foreground size-2 rounded-full" />
          其他玩家
        </span>
      </div>
      {/* 说明放在地图之外：浮层会盖住地图上的“我的提交”标记。 */}
      <p className="text-muted-foreground px-4 pt-1 pb-2.5 text-[11px] leading-relaxed">
        {isPlayer && mySubmission
          ? "绿点为正确答案，我的提交为高亮数字标记，其他玩家为普通数字标记"
          : "绿点为正确答案，数字为玩家提交位置"}
      </p>
    </Card>
  );

  const submissionsCard = (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="text-muted-foreground size-4" />
          已提交玩家
          <Badge variant="secondary">{result.submissions.length}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {result.submissions.length === 0 ? (
          <EmptyState
            icon={Users}
            title="本题无人提交"
            description="未作答按 0 分计入本场总分。"
            className="border-0 py-6"
          />
        ) : (
          <ul className="divide-y divide-border/70">
            {result.submissions.map((submission, index) => {
              const mine = submission.playerId === myPlayerId;
              return (
                <li
                  key={submission.playerId}
                  className={cn(
                    "flex items-center gap-3 py-3",
                    mine && "bg-primary/[0.04] -mx-2 rounded-md px-2",
                  )}
                >
                  <span className="text-muted-foreground w-4 text-right text-[11px] tabular-nums">
                    {index + 1}
                  </span>
                  <PlayerAvatar nickname={submission.nickname} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                      {submission.nickname}
                      {mine && (
                        <Badge variant="outline" className="text-[10px]">
                          我
                        </Badge>
                      )}
                    </p>
                    <p className="text-muted-foreground mt-0.5 font-mono text-[10px]">
                      {formatCoordinates(
                        submission.coordinates.lon,
                        submission.coordinates.lat,
                      )}
                    </p>
                  </div>
                  <span className="text-muted-foreground hidden text-xs sm:inline">
                    {formatDistance(submission.distanceKm)}
                  </span>
                  <Badge
                    variant={scoreBadge(submission.score)}
                    className="min-w-14 justify-center"
                  >
                    {submission.score} 分
                  </Badge>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );

  const answerCard = (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
          本题正确答案
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {!isPlayer && imageUrl && (
          <ImagePanel
            src={imageUrl}
            alt="本题图片"
            className="aspect-[16/9]"
          />
        )}
        <div>
          <p className="font-serif text-2xl leading-snug font-semibold">
            {result.correctAnswer.name || "未命名地点"}
          </p>
          <LocationIntro
            source={result.correctAnswer.description}
            className="mt-2"
          />
          <p className="text-muted-foreground mt-1.5 flex items-center gap-1.5 font-mono text-[11px]">
            <MapPin className="size-3.5" />
            {formatCoordinates(
              result.correctAnswer.coordinates.lon,
              result.correctAnswer.coordinates.lat,
            )}
          </p>
        </div>

        {isPlayer && (
          <div className="bg-muted/40 rounded-lg border px-3 py-3">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <Crosshair className="text-muted-foreground size-3.5" />
              我的提交
            </p>
            {mySubmission ? (
              <>
                <p className="mt-1.5 font-mono text-xs">
                  {formatCoordinates(
                    mySubmission.coordinates.lon,
                    mySubmission.coordinates.lat,
                  )}
                </p>
                <p className="text-muted-foreground mt-1 text-[11px]">
                  距正确答案 {formatDistance(mySubmission.distanceKm)}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground mt-1.5 text-xs leading-relaxed">
                本题未作答，按 0 分计入本场总分。
              </p>
            )}
          </div>
        )}

        {mySubmission && (
          <div className="bg-muted/50 flex items-center justify-between rounded-lg border px-3 py-2.5">
            <span className="text-sm">我的本题得分</span>
            <span className="text-primary text-xl font-semibold tabular-nums">
              {formatScore(mySubmission.score)}
            </span>
          </div>
        )}

        {result.unansweredPlayers.length > 0 && (
          <p className="text-muted-foreground text-[11px] leading-relaxed">
            未提交：{result.unansweredPlayers.map((player) => player.nickname).join("、")}
          </p>
        )}
        <div className="text-muted-foreground space-y-1 text-[11px] leading-relaxed">
          <p>评分按距离：100 × e^(−10 × 距离米 / {scoreDecayMeters.toLocaleString("zh-CN")})，四舍五入取整。</p>
          <p>未作答 0 分，同分并列，不考虑答题速度。</p>
        </div>
      </CardContent>
    </Card>
  );

  const lastQuestionNotice = result.isLastQuestion ? (
    <div className="border-primary/20 bg-primary/[0.05] flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-relaxed">
      <Trophy className="text-primary mt-0.5 size-4 shrink-0" />
      这是最后一题。查看总成绩后本场结束，成绩会保留在房间历史中。
    </div>
  ) : null;

  if (isPlayer) {
    return (
      <div className="space-y-4">
        {imageUrl && (
          <Card className="overflow-hidden py-0">
            {/* 面板跟随图片真实比例，避免 4:3 素材在 16:9 框里出现大片黑边。 */}
            <ImagePanel
              src={imageUrl}
              alt={`第 ${result.questionIndex} 题图片`}
              className="rounded-none border-0"
              adaptive
              maxHeight="52vh"
            />
          </Card>
        )}
        <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
          {mapCard}
          {answerCard}
          {submissionsCard}
          {lastQuestionNotice}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "grid gap-4",
        compact ? "" : "lg:grid-cols-[1.15fr_0.85fr]",
      )}
    >
      <div className="space-y-4">
        {mapCard}
        {submissionsCard}
      </div>
      <div className="space-y-4">
        {answerCard}
        {lastQuestionNotice}
      </div>
    </div>
  );
}
