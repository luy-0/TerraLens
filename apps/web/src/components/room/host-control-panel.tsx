import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Loader2,
  Play,
  RefreshCw,
  SkipForward,
  Square,
  TimerOff,
  Trophy,
} from "lucide-react";

import { ConnectionBadge } from "@/components/app/connection-badge";
import { InlineNotice } from "@/components/app/form-error";
import { AnswerCountdown } from "@/components/room/countdown";
import { EmptyState } from "@/components/room/empty-state";
import { ImagePanel } from "@/components/room/image-panel";
import { PrepPanel } from "@/components/room/prep-panel";
import { PhaseBadge } from "@/components/room/phase-badge";
import { PlayerList } from "@/components/room/player-list";
import {
  RankingPanel,
  RankingRows,
} from "@/components/room/ranking-panel";
import { ResultPanel } from "@/components/room/result-panel";
import { RoomCode } from "@/components/room/room-code";
import { ShareCard } from "@/components/room/share-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress, Skeleton } from "@/components/ui/progress";
import { useToast } from "@/components/ui/toast";
import { useCountdown } from "@/hooks/use-countdown";
import { useRoomLive } from "@/hooks/use-room-live";
import { usePreloadImage } from "@/hooks/use-preload-image";
import { useQuestionReveal } from "@/hooks/use-question-reveal";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api/errors";
import type { HistoryDetail, HistoryEntry } from "@/lib/api/types";
import { formatDistance, formatScore } from "@/lib/format";
import { cn } from "@/lib/utils";

type Props = {
  code: string;
  onSessionMutated: () => void;
  onCopyRoom: () => void;
};

export function HostControlPanel({
  code,
  onSessionMutated,
  onCopyRoom,
}: Props) {
  const { toast } = useToast();
  const { view, loading, error, connection, refresh } = useRoomLive(
    "host",
    code,
  );
  // 统一揭题：准备期大屏同样只显示准备倒计时，不提前泄露图片 / 题干。
  const reveal = useQuestionReveal(
    view?.question?.revealAt ?? null,
    Boolean(view?.question),
  );
  const preparing = reveal.preparing;
  const revealAt = view?.question?.revealAt ?? null;
  const answering = view?.session.phase === "answering";
  const { expired } = useCountdown(
    view?.question?.deadlineAt ?? null,
    view?.serverTime,
    answering,
  );
  usePreloadImage(view?.question?.imageUrl);

  // 准备期拿到的视图里 `canEndQuestion` 为 false（服务端按揭题时刻判定）。
  // 揭题后如果没有任何人提交，就不会有新的推动力刷新视图，按钮会一直停用。
  // 所以到点后主动安全刷新一次：服务端重新计算 `canEndQuestion`，兜底仍由服务端裁决。
  const refreshedRevealRef = useRef<string | null>(null);
  const refreshedDeadlineRef = useRef<string | null>(null);
  useEffect(() => {
    if (!revealAt || preparing) return;
    if (refreshedRevealRef.current === revealAt) return;
    refreshedRevealRef.current = revealAt;
    void refresh();
  }, [preparing, refresh, revealAt]);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [endDialogOpen, setEndDialogOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<HistoryEntry | null>(null);
  const [historyDetail, setHistoryDetail] = useState<HistoryDetail | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // 截止时间到达且无人提交时，服务端要等下一次请求才结算；这里主动刷新一次，
  // 让大屏自然进入结果页，而不是停在不可操作的答题页等轮询。
  useEffect(() => {
    const deadlineAt = view?.question?.deadlineAt ?? null;
    if (!answering || !deadlineAt || !expired) return;
    if (refreshedDeadlineRef.current === deadlineAt) return;
    refreshedDeadlineRef.current = deadlineAt;
    void refresh();
  }, [answering, expired, refresh, view?.question?.deadlineAt]);

  const run = async (label: string, task: () => Promise<void>) => {
    setBusy(label);
    setActionError(null);
    try {
      await task();
      await refresh();
      onSessionMutated();
    } catch (cause) {
      const message = errorMessage(cause);
      setActionError(message);
      toast({ title: "操作失败", description: message, variant: "destructive" });
      // A 409 usually means another tab/timer advanced the phase. Re-read the
      // complete view instead of guessing or retrying blindly.
      await refresh();
      onSessionMutated();
    } finally {
      setBusy(null);
    }
  };

  const handleNewSession = async () => {
    setBusy("new-session");
    setActionError(null);
    try {
      await api.createSession(code);
      await refresh();
      onSessionMutated();
      toast({
        title: "新赛次已创建",
        description: "房间号与管理 Key 不变，分享给玩家后即可开始。",
        variant: "success",
      });
    } catch (cause) {
      const message = errorMessage(cause);
      setActionError(message);
      toast({ title: "创建新赛次失败", description: message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const openHistory = async (entry: HistoryEntry) => {
    setHistoryTarget(entry);
    setHistoryDetail(null);
    setHistoryError(null);
    setHistoryLoading(true);
    try {
      setHistoryDetail(await api.getHistoryDetail(code, entry.id));
    } catch (cause) {
      setHistoryError(errorMessage(cause));
    } finally {
      setHistoryLoading(false);
    }
  };

  if (loading && !view) {
    return <HostSkeleton />;
  }

  if (!view) {
    return (
      <Card>
        <CardContent className="py-8">
          <EmptyState
            icon={RefreshCw}
            title="暂时读取不到本场状态"
            description={errorMessage(error)}
            action={
              <Button variant="outline" onClick={() => void refresh()}>
                重新读取
              </Button>
            }
          />
        </CardContent>
      </Card>
    );
  }

  const { session } = view;
  const submitted = view.submittedCount;
  const playerCount = view.players.length;
  // 揭题后服务端本就允许结束本题（与提交数无关）；本地只补“准备期视图缓存了
  // canEndQuestion=false”这一种情况，真提前结束仍然由服务端 409 兜底。
  const canEndQuestion =
    session.canEndQuestion || (Boolean(revealAt) && !preparing);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <PhaseBadge phase={session.phase} />
        <Badge variant="muted">第 {session.sequence} 场</Badge>
        <span className="text-muted-foreground text-xs">
          {session.phase === "waiting" || session.currentIndex < 0
            ? `未开始 · 共 ${session.totalQuestions} 题`
            : `第 ${session.currentIndex + 1} / ${session.totalQuestions} 题`}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <ConnectionBadge state={connection} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void refresh()}
            disabled={busy !== null}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            同步
          </Button>
        </div>
      </div>

      {actionError && (
        <InlineNotice tone="warning">
          <span className="col-start-2">{actionError}</span>
        </InlineNotice>
      )}

      {session.phase === "waiting" && (
        <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <Card className="overflow-hidden">
            <CardContent className="flex flex-col items-center py-8 text-center sm:py-12">
              <p className="text-muted-foreground text-xs font-medium tracking-[0.18em] uppercase">
                等待玩家加入
              </p>
              <RoomCode code={code} size="xl" className="mt-4" />
              <p className="text-muted-foreground mt-3 max-w-sm text-sm leading-relaxed">
                大屏可以保持在这个页面。玩家扫码或输入房间号加入后，
                由你点击开始进入第一题。
              </p>
              <Button
                size="lg"
                className="mt-7 w-full max-w-xs"
                onClick={() =>
                  void run("start", () =>
                    api.startSession(code, session.id, session.version),
                  )
                }
                disabled={busy !== null || !session.canStart}
              >
                {busy === "start" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Play />
                )}
                开始本场
              </Button>
              <p className="text-muted-foreground mt-2 text-[11px]">
                {playerCount === 0
                  ? "还没有玩家加入，开始后仍可加入。"
                  : `已加入 ${playerCount} 位玩家`}
              </p>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <ShareCard code={code} />
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  已加入玩家
                  <Badge variant="secondary">{playerCount}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <PlayerList
                  players={view.players}
                  emptyLabel="把二维码或房间号发给现场玩家"
                />
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {session.phase === "answering" && view.question && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-3">
            {preparing ? (
              <PrepPanel
                testId="host-prep-image"
                seconds={reveal.secondsUntilReveal}
                hint="所有屏幕将同时揭题"
                className="h-[44vh] min-h-64 lg:h-[60vh]"
              />
            ) : (
              <ImagePanel
                src={view.question.imageUrl}
                alt={`第 ${view.question.index} 题图片`}
                className="h-[44vh] min-h-64 lg:h-[60vh]"
              />
            )}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium">
                  第 {view.question.index} / {view.question.total} 题
                </p>
                {!preparing && view.question.description && (
                  <p className="text-muted-foreground mt-1 max-w-2xl text-sm leading-relaxed">
                    {view.question.description}
                  </p>
                )}
              </div>
              <Badge variant={preparing ? "muted" : "success"}>
                {preparing ? "准备中 · 即将揭题" : "答题中 · 答案未公开"}
              </Badge>
            </div>
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TimerOff className="text-muted-foreground size-4" />
                  本题倒计时
                </CardTitle>
              </CardHeader>
              <CardContent>
                {preparing ? (
                  <div data-testid="host-prep-notice">
                    <p className="flex items-center gap-1.5 text-lg font-semibold tabular-nums">
                      {reveal.secondsUntilReveal} 秒后统一揭题
                    </p>
                    <p className="text-muted-foreground mt-2 text-[11px] leading-relaxed">
                      所有屏幕在同一时刻揭题；准备期不计入作答时长。
                    </p>
                  </div>
                ) : (
                  <AnswerCountdown
                    deadlineAt={view.question.deadlineAt}
                    serverTime={view.serverTime}
                    totalSeconds={session.answerSeconds}
                    size="lg"
                  />
                )}
                <p className="text-muted-foreground mt-3 text-[11px] leading-relaxed">
                  {preparing
                    ? "准备结束后才开始作答倒计时，玩家此刻无法选点或提交。"
                    : "倒计时到点自动结束本题。房主离线不会暂停计时，超时答案不会被接收。"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  已提交
                  <span className="text-2xl font-semibold tabular-nums">
                    {submitted}
                    <span className="text-muted-foreground text-sm font-normal">
                      {" "}
                      / {playerCount}
                    </span>
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Progress
                  value={playerCount === 0 ? 0 : (submitted / playerCount) * 100}
                />
                <PlayerList players={view.players} className="max-h-64 overflow-y-auto scroll-thin" />
              </CardContent>
            </Card>

            <Button
              variant="outline"
              className="w-full"
              onClick={() => setEndDialogOpen(true)}
              disabled={busy !== null || !canEndQuestion}
            >
              <Square />
              结束本题
            </Button>
          </div>
        </div>
      )}

      {session.phase === "result" && view.result && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-sm font-medium">本题已结算</span>
            <span className="text-muted-foreground text-xs">
              结果页不会自动推进，由房主决定下一题或总成绩。
            </span>
            <Button
              size="lg"
              className="ml-auto"
              onClick={() =>
                session.canFinish
                  ? void run("finish", () =>
                      api.finishSession(code, session.id, session.version),
                    )
                  : void run("next", () =>
                      api.nextQuestion(code, session.id, session.version),
                    )
              }
              disabled={
                busy !== null ||
                (!session.canNextQuestion && !session.canFinish)
              }
            >
              {busy === "next" || busy === "finish" ? (
                <Loader2 className="animate-spin" />
              ) : session.canFinish ? (
                <Trophy />
              ) : (
                <SkipForward />
              )}
              {session.canFinish ? "查看总成绩并结束" : "下一题"}
              {!session.canFinish && <ArrowRight />}
            </Button>
          </div>
          <ResultPanel result={view.result} imageUrl={view.result.imageUrl} />
          <p className="text-muted-foreground text-right text-[11px]">
            已结算分数不会因后续规则调整重算。
          </p>
        </div>
      )}

      {session.phase === "finished" && (
        <div className="space-y-4">
          {view.ranking ? (
            <RankingPanel
              ranking={view.ranking}
              history={view.history}
              showHistory
              onViewHistory={(entry) => void openHistory(entry)}
            />
          ) : (
            <EmptyState
              icon={Trophy}
              title="总分正在结算"
              description="稍等片刻，或点击同步重新读取。"
            />
          )}
          <Card>
            <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium">本场已结束</p>
                <p className="text-muted-foreground text-xs">
                  再开一赛会保留房间号、管理 Key 与历史成绩；玩家需要重新加入新赛次。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={onCopyRoom}
                  disabled={busy !== null}
                >
                  <Copy />
                  复制房间
                </Button>
                <Button
                  onClick={() => void handleNewSession()}
                  disabled={busy !== null}
                >
                  {busy === "new-session" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Play />
                  )}
                  再开一赛
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <Dialog
        open={Boolean(historyTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setHistoryTarget(null);
            setHistoryDetail(null);
          }
        }}
      >
        <DialogContent className="scroll-thin max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              第 {historyTarget?.sequence ?? "—"} 场历史详情
            </DialogTitle>
            <DialogDescription>
              {historyDetail?.contentNotice ??
                "历史记录展示题目当前内容；得分在结算时已固化。"}
            </DialogDescription>
          </DialogHeader>

          {historyLoading && (
            <div className="space-y-2">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          )}
          {historyError && (
            <InlineNotice tone="warning">
              <span className="col-start-2">{historyError}</span>
            </InlineNotice>
          )}
          {historyDetail && (
            <div className="space-y-4">
              <div className="bg-muted/40 rounded-lg border px-3 py-2.5 text-xs leading-relaxed">
                <span className="font-medium">分数已固化</span>
                <span className="text-muted-foreground">
                  {" "}
                  · 共 {historyDetail.session.totalQuestions} 题 ·{" "}
                  {historyDetail.session.playerCount} 人参与
                </span>
              </div>
              <RankingRows rows={historyDetail.rankings} compact />
              <div className="space-y-2">
                {historyDetail.questions.map((question) => (
                  <details
                    key={question.questionId}
                    className="group rounded-lg border"
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm [&::-webkit-details-marker]:hidden">
                      <span className="bg-muted text-muted-foreground flex size-6 items-center justify-center rounded-full text-[10px]">
                        {question.index + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {question.locationName || "未命名地点"}
                      </span>
                      <span className="text-muted-foreground text-[11px]">
                        {question.answeredCount} 人提交
                      </span>
                    </summary>
                    <div className="border-t px-3 py-2">
                      {question.submissions.length === 0 ? (
                        <p className="text-muted-foreground py-1 text-xs">
                          本题无人提交，未作答计 0 分。
                        </p>
                      ) : (
                        <ul className="divide-y divide-border/70">
                          {question.submissions.map((submission) => (
                            <li
                              key={submission.playerId}
                              className="flex items-center gap-2 py-1.5 text-xs"
                            >
                              <span className="min-w-0 flex-1 truncate">
                                {submission.nickname}
                              </span>
                              <span className="text-muted-foreground">
                                {formatDistance(submission.distanceKm)}
                              </span>
                              <span className="w-14 text-right font-medium tabular-nums">
                                {formatScore(submission.score)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {question.unansweredPlayers.length > 0 && (
                        <p className="text-muted-foreground mt-1 text-[11px]">
                          未作答：
                          {question.unansweredPlayers
                            .map((player) => player.nickname)
                            .join("、")}
                        </p>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={endDialogOpen} onOpenChange={setEndDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>提前结束本题？</DialogTitle>
            <DialogDescription>
              结束后立即结算并展示答案与所有已提交坐标，不能撤回。
              下一题仍需要你手动点击。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEndDialogOpen(false)}>
              继续作答
            </Button>
            <Button
              onClick={() => {
                setEndDialogOpen(false);
                void run("end", () =>
                  api.endQuestion(code, session.id, session.version),
                );
              }}
              disabled={busy !== null}
            >
              {busy === "end" && <Loader2 className="animate-spin" />}
              结束本题
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function HostSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-5 w-24" />
        <Skeleton className="ml-auto h-6 w-24" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Skeleton className="h-[52vh] min-h-64 w-full" />
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    </div>
  );
}
