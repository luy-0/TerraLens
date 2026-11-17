import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  Clock3,
  Loader2,
  LogIn,
  RefreshCw,
  UserRound,
  Users,
  WifiOff,
} from "lucide-react";

import { SiteHeader } from "@/components/app/site-header";
import { JoinRoomCard } from "@/components/room/join-room-card";
import { PhaseBadge } from "@/components/room/phase-badge";
import { PlayerHeader } from "@/components/room/player-header";
import { PlayerList } from "@/components/room/player-list";
import { PlayerQuestionView } from "@/components/room/player-question-view";
import { RankingPanel } from "@/components/room/ranking-panel";
import { ResultPanel } from "@/components/room/result-panel";
import { RoomCode } from "@/components/room/room-code";
import { ShareCard } from "@/components/room/share-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/progress";
import { useToast } from "@/components/ui/toast";
import { usePageTitle } from "@/hooks/use-page-title";
import { useRoomLive } from "@/hooks/use-room-live";
import { api } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/api/errors";
import type { PlayerLiveView } from "@/lib/api/types";
import { isValidRoomCode } from "@/lib/format";

export function PlayerRoomPage() {
  const { code = "" } = useParams();
  const { toast } = useToast();
  const validCode = isValidRoomCode(code);
  const { view, loading, error, connection, refresh, applyServerView } =
    useRoomLive("player", validCode ? code : "000000");

  const [nicknameOpen, setNicknameOpen] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [nicknameError, setNicknameError] = useState<string | null>(null);

  usePageTitle(
    view
      ? view.displayName
        ? `${view.me.nickname} · ${view.displayName} · 山河图寻`
        : `${view.me.nickname} · 房间 ${code} · 山河图寻`
      : `房间 ${code} · 山河图寻`,
  );

  if (!validCode) {
    return <RoomNotFound code={code} />;
  }

  if (!view && loading) {
    return <PlayerSkeleton />;
  }

  if (!view) {
    if (isApiError(error) && error.code === "host_cannot_play") {
      return <HostCannotPlay code={code} message={error.message} />;
    }
    if (
      isApiError(error) &&
      (error.code === "player_required" ||
        error.code === "not_joined" ||
        error.status === 401)
    ) {
      return (
        <JoinRoomCard
          code={code}
          onJoined={() => {
            // The EventSource created before joining received a fatal 401.
            // A fresh document starts it again with the new player cookie.
            window.location.assign(`/room/${code}`);
          }}
        />
      );
    }
    if (
      isApiError(error) &&
      (error.code === "session_not_found" ||
        error.code === "no_active_session" ||
        error.code === "join_closed")
    ) {
      return (
        <WaitingForOpen
          code={code}
          onRetry={() => void refresh()}
          message={error.message}
        />
      );
    }
    if (
      isApiError(error) &&
      (error.code === "room_not_found" || error.status === 404)
    ) {
      return <RoomNotFound code={code} />;
    }
    return (
      <div className="min-h-dvh">
        <SiteHeader backTo="/" backLabel="返回首页" />
        <main className="mx-auto w-full max-w-md px-4 py-10">
          <Card>
            <CardContent className="space-y-4 py-6 text-center">
              <span className="bg-destructive/10 text-destructive mx-auto flex size-11 items-center justify-center rounded-full">
                <WifiOff className="size-5" />
              </span>
              <div>
                <h1 className="text-lg font-semibold">暂时无法进入房间</h1>
                <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                  {errorMessage(error)}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <Button onClick={() => void refresh()}>
                  <RefreshCw />
                  重试
                </Button>
                <Button asChild variant="ghost">
                  <Link to="/">回到首页</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  const openNickname = () => {
    setNicknameDraft(view.me.nickname);
    setNicknameError(null);
    setNicknameOpen(true);
  };

  const saveNickname = async () => {
    const trimmed = nicknameDraft.trim();
    if (!trimmed) {
      setNicknameError("昵称不能为空。");
      return;
    }
    if (trimmed.length > 20) {
      setNicknameError("昵称最多 20 个字符。");
      return;
    }
    setNicknameSaving(true);
    setNicknameError(null);
    try {
      await api.setNickname(trimmed);
      await refresh();
      setNicknameOpen(false);
      toast({ title: "昵称已更新", variant: "success" });
    } catch (cause) {
      setNicknameError(errorMessage(cause));
    } finally {
      setNicknameSaving(false);
    }
  };

  return (
    <div className="min-h-dvh">
      <PlayerHeader
        code={code}
        displayName={view.displayName}
        me={view.me}
        phase={view.session.phase}
        connection={connection}
        onEditNickname={openNickname}
      />

      {view.session.phase === "waiting" && (
        <PlayerWaitingView view={view} />
      )}
      {view.session.phase === "answering" && (
        <PlayerQuestionView
          view={view}
          connection={connection}
          applyServerView={applyServerView}
        />
      )}
      {view.session.phase === "result" && (
        <PlayerResultView view={view} refresh={refresh} />
      )}
      {view.session.phase === "finished" && (
        <PlayerFinishedView view={view} />
      )}

      <Dialog open={nicknameOpen} onOpenChange={setNicknameOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>修改昵称</DialogTitle>
            <DialogDescription>
              昵称会显示在玩家列表和本题结果中，最多 20 个字符。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="nickname-edit">昵称</Label>
            <Input
              id="nickname-edit"
              value={nicknameDraft}
              onChange={(event) => {
                setNicknameDraft(event.target.value);
                setNicknameError(null);
              }}
              maxLength={20}
              autoFocus
              onKeyDown={(event) => {
                if (event.key === "Enter") void saveNickname();
              }}
            />
            {nicknameError && (
              <p className="text-destructive text-xs">{nicknameError}</p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setNicknameOpen(false)}
              disabled={nicknameSaving}
            >
              取消
            </Button>
            <Button onClick={() => void saveNickname()} disabled={nicknameSaving}>
              {nicknameSaving && <Loader2 className="animate-spin" />}
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PlayerWaitingView({ view }: { view: PlayerLiveView }) {
  return (
    <main className="mx-auto w-full max-w-3xl px-3 py-5 sm:px-6">
      <Card className="overflow-hidden">
        <div className="bg-primary h-0.5 w-full" />
        <CardContent className="flex flex-col items-center py-8 text-center sm:py-10">
          <span className="bg-primary/10 text-primary flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium">
            <span className="bg-primary size-1.5 animate-soft-pulse rounded-full" />
            已加入，等待主持人开始
          </span>
          <div className="mt-5">
            <p className="text-muted-foreground text-xs">房间号</p>
            <RoomCode code={view.roomCode} size="xl" className="mt-1" />
          </div>
          <p className="text-muted-foreground mt-3 text-sm">
            <strong className="text-foreground">{view.me.nickname}</strong>
            ，本页会自动更新比赛进度。
          </p>
          <div className="text-muted-foreground mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
            <span className="flex items-center gap-1">
              <Clock3 className="size-3.5" />
              本场 {view.session.totalQuestions} 题 · 每题{" "}
              {view.session.answerSeconds} 秒
            </span>
            <span className="flex items-center gap-1">
              <Users className="size-3.5" />
              已加入 {view.players.length} 人
            </span>
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              现场玩家
              <Badge variant="secondary">{view.players.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <PlayerList players={view.players} />
            <p className="text-muted-foreground mt-3 text-[11px] leading-relaxed">
              允许中途加入，从当前阶段参与；已经结束的题目不能补答。
            </p>
          </CardContent>
        </Card>
        <ShareCard code={view.roomCode} compact />
      </div>
    </main>
  );
}

function PlayerResultView({
  view,
  refresh,
}: {
  view: PlayerLiveView;
  refresh: () => Promise<void>;
}) {
  if (!view.result) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8">
        <Card>
          <CardContent className="space-y-3 py-8 text-center">
            <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
            <p className="text-sm">本题结果正在结算</p>
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              <RefreshCw />
              重新读取
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-3 py-4 pb-12 sm:px-6">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <PhaseBadge phase="result" />
        <span className="text-muted-foreground text-xs">
          第 {view.result.questionIndex} / {view.result.totalQuestions} 题
        </span>
        <span className="text-muted-foreground ml-auto text-xs">
          等待主持人进入下一题
        </span>
      </div>

      <ResultPanel
        scoreDecayMeters={view.session.scoreDecayMeters}
        result={view.result}
        imageUrl={view.result.imageUrl}
        myPlayerId={view.me.id}
        layout="player"
      />

      <div className="border-border/80 bg-card mt-4 flex items-start gap-2 rounded-lg border px-3 py-3 text-xs leading-relaxed">
        <ArrowRight className="text-muted-foreground mt-0.5 size-4 shrink-0" />
        <span>
          结果页不会自动推进。
          {view.result.isLastQuestion
            ? "主持人查看总成绩后，本场结束。"
            : "主持人点击“下一题”后进入下一道题。"}
        </span>
      </div>
    </main>
  );
}

function PlayerFinishedView({ view }: { view: PlayerLiveView }) {
  return (
    <main className="mx-auto w-full max-w-3xl px-3 py-5 sm:px-6">
      {view.ranking ? (
        <RankingPanel
          ranking={view.ranking}
          myPlayerId={view.me.id}
          title="本场总成绩"
        />
      ) : (
        <Card>
          <CardContent className="space-y-3 py-8 text-center">
            <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
            <p className="text-sm">总分正在汇总</p>
          </CardContent>
        </Card>
      )}
      <Card className="mt-4">
        <CardContent className="py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">本场已结束</p>
              <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                主持人再开一赛时，用同一房间号重新加入即可。
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/">返回首页</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}

function WaitingForOpen({
  code,
  message,
  onRetry,
}: {
  code: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="min-h-dvh">
      <SiteHeader backTo="/" backLabel="返回首页" />
      <main className="mx-auto w-full max-w-md px-4 py-10">
        <Card>
          <CardContent className="space-y-4 py-6 text-center">
            <span className="bg-primary/10 text-primary mx-auto flex size-12 items-center justify-center rounded-full">
              <LogIn className="size-5" />
            </span>
            <div>
              <p className="text-muted-foreground text-xs">房间</p>
              <RoomCode code={code} size="lg" className="mt-1" />
            </div>
            <div>
              <h1 className="text-lg font-semibold">本场尚未开放</h1>
              <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                {message}
              </p>
              <p className="text-muted-foreground mt-2 text-[11px] leading-relaxed">
                如果主持人已经开放本场，请刷新页面；开放后可直接从当前阶段加入。
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Button onClick={onRetry}>
                <RefreshCw />
                刷新状态
              </Button>
              <Button asChild variant="ghost">
                <Link to="/">回到首页</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

function HostCannotPlay({
  code,
  message,
}: {
  code: string;
  message: string;
}) {
  return (
    <div className="min-h-dvh">
      <SiteHeader backTo="/" backLabel="返回首页" />
      <main className="mx-auto w-full max-w-md px-4 py-10">
        <Card>
          <CardContent className="space-y-4 py-6 text-center">
            <span className="bg-primary/10 text-primary mx-auto flex size-12 items-center justify-center rounded-full">
              <UserRound className="size-5" />
            </span>
            <div>
              <p className="text-muted-foreground text-xs">房间 {code}</p>
              <h1 className="mt-1 text-lg font-semibold">房主不能参与本房间排名</h1>
              <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                {message}
              </p>
              <p className="text-muted-foreground mt-2 text-[11px] leading-relaxed">
                主持人身份不能同时作为玩家参与本房间。换一个浏览器即可作为玩家加入。
              </p>
            </div>
            <Button asChild>
              <Link to="/">回到首页</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

function RoomNotFound({ code }: { code: string }) {
  return (
    <div className="min-h-dvh">
      <SiteHeader backTo="/" backLabel="返回首页" />
      <main className="mx-auto w-full max-w-md px-4 py-10">
        <Card>
          <CardContent className="space-y-4 py-6 text-center">
            <span className="bg-muted text-muted-foreground mx-auto flex size-12 items-center justify-center rounded-full">
              <UserRound className="size-5" />
            </span>
            <div>
              <h1 className="text-lg font-semibold">找不到这个房间</h1>
              <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                房间号 {code || "—"} 不存在，或已经失效。请核对邀请链接。
              </p>
            </div>
            <Button asChild>
              <Link to="/">回到首页</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

function PlayerSkeleton() {
  return (
    <div className="min-h-dvh">
      <SiteHeader backTo="/" backLabel="返回首页" />
      <main className="mx-auto w-full max-w-5xl space-y-4 px-3 py-5 sm:px-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-6 w-20" />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </main>
    </div>
  );
}
