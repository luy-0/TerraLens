import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  QrCode,
  RotateCw,
  Trash2,
} from "lucide-react";

import { SiteHeader } from "@/components/app/site-header";
import { InlineNotice } from "@/components/app/form-error";
import { HostControlPanel } from "@/components/room/host-control-panel";
import { ManagementKeyDialog } from "@/components/room/management-key-dialog";
import { QuestionEditorDialog } from "@/components/room/question-editor-dialog";
import { QuestionList } from "@/components/room/question-list";
import { QuestionTestDialog } from "@/components/room/question-test-dialog";
import { RoomCode } from "@/components/room/room-code";
import { RoomSettingsCard } from "@/components/room/room-settings-card";
import { ShareCard } from "@/components/room/share-card";
import { StartSessionCard } from "@/components/room/start-session-card";
import { EmptyState } from "@/components/room/empty-state";
import { PhaseBadge } from "@/components/room/phase-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { usePageTitle } from "@/hooks/use-page-title";
import { api } from "@/lib/api";
import {
  errorMessage,
  isApiError,
  isAuthError,
} from "@/lib/api/errors";
import type {
  CreateRoomResult,
  Question,
  Room,
  RoomSettings,
} from "@/lib/api/types";
import { copyText, isValidRoomCode } from "@/lib/format";

type TabValue = "prepare" | "host";

function orderedQuestions(room: Room): Question[] {
  const byId = new Map(room.questions.map((question) => [question.id, question]));
  const ordered: Question[] = [];
  const seen = new Set<string>();
  for (const id of room.settings.questionIds) {
    const question = byId.get(id);
    if (question && !seen.has(question.id)) {
      ordered.push(question);
      seen.add(question.id);
    }
  }
  for (const question of room.questions) {
    if (!seen.has(question.id)) ordered.push(question);
  }
  return ordered;
}


export function ManagePage() {
  const { code = "" } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [room, setRoom] = useState<Room | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsKey, setNeedsKey] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabValue>("prepare");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [testQuestion, setTestQuestion] = useState<Question | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Question | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copiedRoom, setCopiedRoom] = useState<CreateRoomResult | null>(null);
  const [copyDialogOpen, setCopyDialogOpen] = useState(false);
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [gateKey, setGateKey] = useState("");
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateBusy, setGateBusy] = useState(false);

  const initialTabSet = useRef(false);
  const validCode = isValidRoomCode(code);

  const displayName = room?.settings.displayName ?? "";
  usePageTitle(
    room
      ? displayName
        ? `准备与主持 · ${displayName} · 山河图寻`
        : `准备与主持 · ${room.code} · 山河图寻`
      : "房间管理 · 山河图寻",
  );

  const fetchRoom = useCallback(async () => {
    if (!validCode) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const result = await api.getManagedRoom(code);
      setRoom(result);
      setNeedsKey(false);
      setNotFound(false);
    } catch (error) {
      if (isAuthError(error)) {
        setNeedsKey(true);
      } else if (isApiError(error) && error.status === 404) {
        setNotFound(true);
      } else {
        setLoadError(errorMessage(error));
      }
    } finally {
      setLoading(false);
    }
  }, [code, validCode]);

  useEffect(() => {
    setLoading(true);
    setRoom(null);
    setNeedsKey(false);
    setNotFound(false);
    setShareOpen(false);
    setCopyDialogOpen(false);
    setKeyDialogOpen(false);
    setCopiedRoom(null);
    setEditorOpen(false);
    setEditingQuestion(null);
    setTestOpen(false);
    setTestQuestion(null);
    setDeleteTarget(null);
    initialTabSet.current = false;
    void fetchRoom();
  }, [fetchRoom]);

  useEffect(() => {
    if (!room || initialTabSet.current) return;
    initialTabSet.current = true;
    setTab(
      room.activeSession && room.activeSession.phase !== "finished"
        ? "host"
        : "prepare",
    );
  }, [room]);

  const questions = useMemo(() => (room ? orderedQuestions(room) : []), [room]);
  const readyCount = useMemo(() => {
    const ordered = new Set(room?.settings.questionIds ?? []);
    return questions.filter(
      (question) => question.status === "ready" && ordered.has(question.id),
    ).length;
  }, [questions, room?.settings.questionIds]);
  const locked =
    room?.activeSession?.phase === "answering" ||
    room?.activeSession?.phase === "result";

  const replaceQuestion = (updated: Question) => {
    setRoom((current) => {
      if (!current) return current;
      const hasQuestion = current.questions.some(
        (question) => question.id === updated.id,
      );
      return {
        ...current,
        questions: hasQuestion
          ? current.questions.map((question) =>
              question.id === updated.id ? updated : question,
            )
          : [...current.questions, updated],
        settings: {
          ...current.settings,
          questionIds: current.settings.questionIds.includes(updated.id)
            ? current.settings.questionIds
            : [...current.settings.questionIds, updated.id],
        },
      };
    });
  };

  const handleAdd = async () => {
    if (!room) return;
    setAdding(true);
    try {
      // Question creation and room order are separate server operations.
      // The room only plays questions listed in orderedQuestionIds.
      const created = await api.createQuestion(code);
      const existingOrder = orderedQuestions(room).map(
        (question) => question.id,
      );
      const questionIds = await api.reorderQuestions(code, [
        ...existingOrder,
        created.id,
      ]);
      setRoom((current) =>
        current
          ? {
              ...current,
              questions: [...current.questions, created],
              settings: { ...current.settings, questionIds },
            }
          : current,
      );
      setEditingQuestion(created);
      setEditorOpen(true);
    } catch (error) {
      toast({
        title: "新增题目失败",
        description: errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !room) return;
    setDeleting(true);
    try {
      const remaining = room.settings.questionIds.filter(
        (id) => id !== deleteTarget.id,
      );
      await api.deleteQuestion(code, deleteTarget.id);
      const questionIds = await api.reorderQuestions(code, remaining);
      setRoom((current) =>
        current
          ? {
              ...current,
              questions: current.questions.filter(
                (question) => question.id !== deleteTarget.id,
              ),
              settings: { ...current.settings, questionIds },
            }
          : current,
      );
      toast({ title: "题目已删除", variant: "success" });
      setDeleteTarget(null);
    } catch (error) {
      toast({
        title: "删除失败",
        description: errorMessage(error),
        variant: "destructive",
      });
      void fetchRoom();
    } finally {
      setDeleting(false);
    }
  };

  const handleMove = async (questionId: string, direction: -1 | 1) => {
    if (!room || locked || reordering) return;
    const currentOrder = orderedQuestions(room).map((question) => question.id);
    const index = currentOrder.indexOf(questionId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= currentOrder.length) return;
    const nextOrder = [...currentOrder];
    [nextOrder[index], nextOrder[target]] = [
      nextOrder[target],
      nextOrder[index],
    ];
    const previous = room;
    setReordering(true);
    setRoom({
      ...room,
      settings: { ...room.settings, questionIds: nextOrder },
    });
    try {
      const questionIds = await api.reorderQuestions(code, nextOrder);
      setRoom((current) =>
        current
          ? {
              ...current,
              settings: { ...current.settings, questionIds },
            }
          : current,
      );
    } catch (error) {
      setRoom(previous);
      toast({
        title: "排序保存失败",
        description: errorMessage(error),
        variant: "destructive",
      });
      void fetchRoom();
    } finally {
      setReordering(false);
    }
  };

  const handleSaveSettings = async (settings: RoomSettings) => {
    if (!room) return;
    setSavingSettings(true);
    try {
      const updated = await api.updateSettings(code, {
        ...settings,
        questionIds: room.settings.questionIds,
      });
      setRoom((current) =>
        current
          ? {
              ...current,
              settings: {
                ...current.settings,
                ...updated,
                questionIds: current.settings.questionIds,
              },
            }
          : current,
      );
      toast({ title: "房间设置已保存", variant: "success" });
    } catch (error) {
      toast({
        title: "保存设置失败",
        description: errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateSession = async () => {
    setCreatingSession(true);
    try {
      await api.createSession(code);
      await fetchRoom();
      setTab("host");
      toast({
        title: "本场已开放",
        description: "分享房间号或二维码，然后等待玩家加入。",
        variant: "success",
      });
    } catch (error) {
      toast({
        title: "开放本场失败",
        description: errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setCreatingSession(false);
    }
  };

  const handleCopyRoom = async () => {
    setCopying(true);
    try {
      const copied = await api.copyRoom(code);
      setCopiedRoom(copied);
      setCopyDialogOpen(true);
    } catch (error) {
      toast({
        title: "复制房间失败",
        description: errorMessage(error),
        variant: "destructive",
      });
    } finally {
      setCopying(false);
    }
  };

  const submitGate = async (event: FormEvent) => {
    event.preventDefault();
    if (!gateKey.trim()) {
      setGateError("请输入管理 Key。");
      return;
    }
    setGateBusy(true);
    setGateError(null);
    try {
      const recovery = await api.recoverManagementSession(gateKey.trim());
      setGateKey("");
      if (recovery.code !== code) {
        toast({
          title: `已恢复房间 ${recovery.code}`,
          description: "这个管理 Key 属于另一个房间，正在跳转到对应房间。",
        });
        navigate(recovery.managePath, { replace: true });
        return;
      }
      setNeedsKey(false);
      setLoading(true);
      await fetchRoom();
    } catch (error) {
      setGateError(errorMessage(error));
    } finally {
      setGateBusy(false);
    }
  };

  if (loading) {
    return <ManageSkeleton />;
  }

  if (notFound) {
    return (
      <Shell code={code}>
        <EmptyState
          icon={KeyRound}
          title="房间不存在或房间号有误"
          description={`没有找到房间 ${code}。请核对首页的房间号，或联系主持人重新确认。`}
          action={
            <Button asChild>
              <Link to="/">回到首页</Link>
            </Button>
          }
        />
      </Shell>
    );
  }

  if (!needsKey && !room) {
    return (
      <Shell code={code}>
        <EmptyState
          icon={KeyRound}
          title="暂时无法读取房间"
          description={loadError ?? "网络异常，请稍后重试。"}
          action={
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void fetchRoom()}>
                <RotateCw />
                重试
              </Button>
              <Button asChild variant="ghost">
                <Link to="/">回到首页</Link>
              </Button>
            </div>
          }
        />
      </Shell>
    );
  }

  if (needsKey) {
    return (
      <Shell code={code}>
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-4 py-6">
            <div className="text-center">
              <span className="bg-primary/10 text-primary mx-auto flex size-11 items-center justify-center rounded-full">
                <KeyRound className="size-5" />
              </span>
              <h1 className="mt-3 text-lg font-semibold">需要管理权限</h1>
              <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                输入管理 Key，即可进入对应房间。
              </p>
            </div>
            <form className="space-y-3" onSubmit={submitGate}>
              <div className="space-y-1.5">
                <Label htmlFor="gate-key">管理 Key</Label>
                <Input
                  id="gate-key"
                  type="password"
                  value={gateKey}
                  onChange={(event) => {
                    setGateKey(event.target.value);
                    setGateError(null);
                  }}
                  autoComplete="off"
                  placeholder="粘贴创建房间时保存的 Key"
                  autoFocus
                />
              </div>
              {gateError && (
                <p className="text-destructive text-xs">{gateError}</p>
              )}
              {loadError && (
                <p className="text-destructive text-xs">{loadError}</p>
              )}
              <Button type="submit" className="w-full" disabled={gateBusy}>
                {gateBusy && <Loader2 className="animate-spin" />}
                验证并进入
              </Button>
              <Button asChild variant="ghost" className="w-full">
                <Link to="/">返回首页</Link>
              </Button>
            </form>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  if (!room) return null;

  return (
    <div className="min-h-dvh">
      <SiteHeader backTo="/" backLabel="返回首页">
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => setKeyDialogOpen(true)}
          aria-label="查看房间管理 Key"
        >
          <KeyRound className="size-3.5" />
          房主
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => setShareOpen(true)}
        >
          <QrCode />
          <span className="hidden sm:inline">分享</span>
        </Button>
      </SiteHeader>

      <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {room.settings.displayName ? (
              <h1 className="text-xl font-semibold leading-snug break-words">
                {room.settings.displayName}
              </h1>
            ) : (
              <p className="text-muted-foreground text-xs">房间号</p>
            )}
            <div className="mt-0.5 flex flex-wrap items-center gap-3">
              <RoomCode code={room.code} size="lg" />
              {room.activeSession && <PhaseBadge phase={room.activeSession.phase} />}
            </div>
          </div>
          <div className="text-muted-foreground flex flex-wrap items-center gap-3 text-xs">
            <span>
              已就绪 <strong className="text-foreground">{readyCount}</strong> /{" "}
              {room.settings.questionIds.length} 题
            </span>
            <span>每题 {room.settings.answerSeconds} 秒</span>
          </div>
        </div>

        {loadError && (
          <InlineNotice tone="warning" className="mt-4">
            <span className="col-start-2 flex items-center justify-between gap-2">
              {loadError}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void fetchRoom()}
                className="h-7 gap-1 text-xs"
              >
                <RotateCw className="size-3.5" />
                重试
              </Button>
            </span>
          </InlineNotice>
        )}

        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as TabValue)}
          className="mt-5"
        >
          <TabsList className="w-full sm:w-auto">
            <TabsTrigger value="prepare">题目准备</TabsTrigger>
            <TabsTrigger value="host">
              主持控场
              {room.activeSession && room.activeSession.phase !== "finished" && (
                <span className="ml-1 inline-block size-1.5 rounded-full bg-emerald-500" />
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {tab === "prepare" && (
          <div className="mt-4 space-y-4">
            {locked && (
              <InlineNotice tone="warning">
                <Lock className="mt-0.5 size-4" />
                <div className="col-start-2">
                  <p className="font-medium">本场进行中，准备内容已锁定</p>
                  <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                    题目、顺序和设置在本场结束前不可修改。请到「主持控场」推进游戏。
                  </p>
                </div>
              </InlineNotice>
            )}

            <div className="grid gap-5 lg:grid-cols-[1.35fr_0.8fr]">
              <div className="bg-card/40 rounded-xl border p-3 sm:p-4">
                <QuestionList
                  questions={questions}
                  locked={locked || reordering || adding}
                  onAdd={() => void handleAdd()}
                  onEdit={(question) => {
                    setEditingQuestion(question);
                    setEditorOpen(true);
                  }}
                  onTest={(question) => {
                    setTestQuestion(question);
                    setTestOpen(true);
                  }}
                  onDelete={(question) => setDeleteTarget(question)}
                  onMove={(id, direction) => void handleMove(id, direction)}
                />
                {adding && (
                  <p className="text-muted-foreground mt-2 flex items-center gap-1.5 text-xs">
                    <Loader2 className="size-3.5 animate-spin" />
                    正在创建题目
                  </p>
                )}
              </div>

              <div className="space-y-4">
                <StartSessionCard
                  room={room}
                  readyCount={readyCount}
                  totalCount={room.settings.questionIds.length}
                  locked={locked}
                  busy={creatingSession}
                  onOpen={() => void handleCreateSession()}
                  onOpenHost={() => setTab("host")}
                />
                <RoomSettingsCard
                  settings={room.settings}
                  locked={locked}
                  saving={savingSettings}
                  readyCount={readyCount}
                  onSave={(settings) => void handleSaveSettings(settings)}
                />
                <ShareCard code={room.code} compact />
                <Button
                  variant="ghost"
                  className="text-muted-foreground w-full"
                  onClick={() => void handleCopyRoom()}
                  disabled={copying}
                >
                  {copying ? <Loader2 className="animate-spin" /> : <Copy />}
                  复制房间（生成新号码和 Key）
                </Button>
              </div>
            </div>
          </div>
        )}

        {tab === "host" && (
          <div className="mt-4">
            {room.activeSession ? (
              <HostControlPanel
                code={room.code}
                onSessionMutated={() => void fetchRoom()}
                onCopyRoom={() => void handleCopyRoom()}
              />
            ) : (
              <EmptyState
                icon={Plus}
                title="本场还没有开放"
                description="先在「题目准备」中加入至少 1 道就绪题目，然后创建本场。题目数量由已选顺序决定。"
                action={
                  <Button variant="outline" onClick={() => setTab("prepare")}>
                    去准备题目
                    <ArrowRight />
                  </Button>
                }
                className="bg-card/40 py-16"
              />
            )}
          </div>
        )}
      </main>

      <QuestionEditorDialog
        roomCode={room.code}
        question={editingQuestion}
        open={editorOpen}
        locked={locked}
        onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) setEditingQuestion(null);
        }}
        onSaved={(updated) => {
          replaceQuestion(updated);
          setEditingQuestion(null);
        }}
      />

      <QuestionTestDialog
        scoreDecayMeters={room.settings.scoreDecayMeters}
        question={testQuestion}
        open={testOpen}
        onOpenChange={(open) => {
          setTestOpen(open);
          if (!open) setTestQuestion(null);
        }}
        enableCitySearch={room.settings.enableCitySearch}
        enablePreciseSearch={room.settings.enablePreciseSearch}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>删除这道题？</DialogTitle>
            <DialogDescription>
              「{deleteTarget?.locationName || "未命名题目"}」将从房间和排序中移除。
              已结束的赛次成绩不受影响。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={deleting}
            >
              {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>分享房间</DialogTitle>
            <DialogDescription>
              玩家扫码或打开链接后进入玩家视角。链接不包含管理 Key。
            </DialogDescription>
          </DialogHeader>
          <ShareCard code={room.code} />
        </DialogContent>
      </Dialog>

      <Dialog open={copyDialogOpen} onOpenChange={setCopyDialogOpen}>
        <DialogContent
          className="max-w-md"
          showCloseButton={false}
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
        >
          {copiedRoom && (
            <>
              <DialogHeader>
                <DialogTitle>房间已复制</DialogTitle>
                <DialogDescription>
                  新房间有独立的六位房间号和管理 Key，题目与设置已复制。
                  之后可在管理页右上角再次查看该 Key；当前浏览器的管理权限会切换到新房间。
                </DialogDescription>
              </DialogHeader>
              <div className="bg-muted/40 rounded-lg border p-4 text-center">
                <p className="text-muted-foreground text-xs">新房间号</p>
                <RoomCode code={copiedRoom.room.code} size="lg" className="mt-1" />
              </div>
              <div className="space-y-1.5">
                <Label>新管理 Key</Label>
                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={copiedRoom.managementKey}
                    onFocus={(event) => event.currentTarget.select()}
                    className="font-mono text-xs"
                  />
                  <CopyKeyButton value={copiedRoom.managementKey} />
                </div>
              </div>
              <DialogFooter>
                <Button
                  onClick={() => {
                    // The component is reused across params; close the modal
                    // before navigation so it cannot hide the new room UI.
                    setCopyDialogOpen(false);
                    setCopiedRoom(null);
                    navigate(`/manage/${copiedRoom.room.code}`);
                  }}
                >
                  进入新房间
                  <ArrowRight />
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ManagementKeyDialog
        open={keyDialogOpen}
        code={room.code}
        onOpenChange={setKeyDialogOpen}
        loadKey={api.getManagementKey}
        verifyKey={api.verifyRoomManagementKey}
      />
    </div>
  );
}

function CopyKeyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      onClick={() => {
        void copyText(value).then((ok) => {
          if (!ok) return;
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
      aria-label="复制管理 Key"
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  );
}

function Shell({ code, children }: { code: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <SiteHeader backTo="/" backLabel="返回首页">
        <Badge variant="outline" className="gap-1">
          <KeyRound className="size-3" />
          房间 {code}
        </Badge>
      </SiteHeader>
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}

function ManageSkeleton() {
  return (
    <div className="min-h-dvh">
      <SiteHeader backTo="/" backLabel="返回首页" />
      <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-10 w-44" />
          <Skeleton className="h-8 w-40" />
        </div>
        <Skeleton className="h-9 w-56" />
        <div className="grid gap-5 lg:grid-cols-[1.35fr_0.8fr]">
          <Skeleton className="h-96 w-full" />
          <div className="space-y-4">
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        </div>
      </main>
    </div>
  );
}
