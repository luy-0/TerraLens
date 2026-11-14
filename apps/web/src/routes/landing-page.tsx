import { useState, type ComponentType } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  MapPinned,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { SiteHeader } from "@/components/app/site-header";
import { RoomCode } from "@/components/room/room-code";
import { InlineNotice } from "@/components/app/form-error";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { usePageTitle } from "@/hooks/use-page-title";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api/errors";
import type { CreateRoomResult } from "@/lib/api/types";
import {
  copyText,
  downloadText,
  formatRoomCodeInput,
  isValidRoomCode,
} from "@/lib/format";

export function LandingPage() {
  usePageTitle("山河图寻 · TerraLens");

  const { toast } = useToast();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreateRoomResult | null>(null);
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);

  const [manageCode, setManageCode] = useState("");
  const [manageKey, setManageKey] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const handleCreate = async () => {
    setCreating(true);
    setCreateError(null);
    try {
      const result = await api.createRoom();
      setCreated(result);
      setKeyDialogOpen(true);
    } catch (error) {
      setCreateError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const copyKey = async () => {
    if (!created) return;
    const ok = await copyText(created.managementKey);
    if (ok) {
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1800);
    } else {
      toast({ title: "复制失败，请手动选择文本", variant: "warning" });
    }
  };

  const downloadKey = () => {
    if (!created) return;
    downloadText(
      `terralens-room-${created.room.code}-management-key.txt`,
      [
        "山河图寻 · 房间管理 Key",
        "",
        `房间号：${created.room.code}`,
        `管理 Key：${created.managementKey}`,
        "",
        "此 Key 用于恢复主持人权限，只显示这一次。请离线保存，不要发给玩家。",
        "加入链接与二维码不包含此 Key。",
      ].join("\n"),
    );
  };

  return (
    <div className="min-h-dvh">
      <SiteHeader>
        <span className="text-muted-foreground hidden text-xs sm:inline">
          线下多人地理挑战
        </span>
      </SiteHeader>

      <main className="mx-auto w-full max-w-6xl px-4 pt-10 pb-16 sm:px-6 sm:pt-16">
        <section className="grid items-end gap-8 lg:grid-cols-[1.3fr_0.7fr]">
          <div className="panel-in">
            <p className="text-primary text-xs font-semibold tracking-[0.18em] uppercase">
              TerraLens · 山河图寻
            </p>
            <h1 className="font-serif mt-4 max-w-2xl text-4xl leading-[1.18] font-semibold tracking-tight sm:text-5xl lg:text-6xl">
              看一张山河照片，
              <br />
              找到它落在哪里。
            </h1>
            <p className="text-muted-foreground mt-5 max-w-xl text-sm leading-7 sm:text-base">
              在同一个房间里，大屏展示景区照片，玩家用手机在地图上选点。
              每题按距离评分，房主手动推进。无需注册，打开浏览器即可加入。
            </p>
            <div className="mt-7 flex flex-wrap gap-2">
              <FeatureChip icon={MapPinned} text="默认 60 秒 / 题" />
              <FeatureChip icon={ShieldCheck} text="六位房间号" />
              <FeatureChip icon={KeyRound} text="Key 不进链接与二维码" />
              <FeatureChip icon={Sparkles} text="同分并列" />
            </div>
          </div>

          <div className="border-border/70 bg-card/60 hidden rounded-xl border p-5 lg:block">
            <p className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
              现场流程
            </p>
            <ol className="mt-4 space-y-4">
              {[
                "创建房间，保存管理 Key",
                "上传题目并确认真实位置",
                "投屏主持，玩家扫码加入",
                "逐题揭晓，最后看总分",
              ].map((step, index) => (
                <li key={step} className="flex items-start gap-3 text-sm">
                  <span className="border-primary/20 bg-primary/10 text-primary flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold">
                    {index + 1}
                  </span>
                  <span className="text-muted-foreground leading-6">{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mt-10 grid gap-4 lg:grid-cols-3">
          <Card className="border-primary/20 relative overflow-hidden">
            <div className="bg-primary absolute inset-x-0 top-0 h-0.5" />
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <span className="bg-primary/10 text-primary flex size-7 items-center justify-center rounded-md">
                  <Sparkles className="size-4" />
                </span>
                创建房间
              </CardTitle>
              <CardDescription>
                生成六位房间号和一次性管理 Key。创建后先准备题目，再开放给玩家。
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto space-y-3">
              {createError && (
                <p className="text-destructive text-xs">{createError}</p>
              )}
              <Button
                size="lg"
                className="w-full"
                onClick={() => void handleCreate()}
                disabled={creating}
              >
                {creating ? (
                  <>
                    <Loader2 className="animate-spin" />
                    正在创建
                  </>
                ) : (
                  <>
                    创建新房间
                    <ArrowRight />
                  </>
                )}
              </Button>
              <p className="text-muted-foreground text-center text-[11px]">
                同一浏览器可恢复管理权限；换设备请使用管理 Key。
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>加入房间</CardTitle>
              <CardDescription>
                输入主持人给出的六位房间号，或直接扫描现场二维码。
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto">
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!isValidRoomCode(joinCode)) {
                    setJoinError("请输入六位数字房间号。");
                    return;
                  }
                  setJoinError(null);
                  window.location.assign(`/join/${joinCode}`);
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="join-code">房间号</Label>
                  <Input
                    id="join-code"
                    value={joinCode}
                    onChange={(event) => {
                      setJoinCode(formatRoomCodeInput(event.target.value));
                      setJoinError(null);
                    }}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="000000"
                    className="h-12 font-mono text-lg tracking-[0.35em] tabular-nums"
                    aria-invalid={Boolean(joinError)}
                  />
                  {joinError && (
                    <p className="text-destructive text-xs">{joinError}</p>
                  )}
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  className="w-full"
                  disabled={joinCode.length !== 6}
                >
                  进入玩家视角
                  <ArrowRight />
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="text-muted-foreground size-4" />
                恢复主持人
              </CardTitle>
              <CardDescription>
                在新设备或清除浏览器数据后，用房间号和管理 Key 恢复管理权限。
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto">
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!isValidRoomCode(manageCode)) {
                    setRestoreError("请输入六位数字房间号。");
                    return;
                  }
                  if (!manageKey.trim()) {
                    setRestoreError("请输入管理 Key。");
                    return;
                  }
                  setRestoring(true);
                  setRestoreError(null);
                  void api
                    .establishManagementSession(manageCode, manageKey.trim())
                    .then(() => {
                      window.location.assign(`/manage/${manageCode}`);
                    })
                    .catch((error) => setRestoreError(errorMessage(error)))
                    .finally(() => setRestoring(false));
                }}
              >
                <div className="grid grid-cols-[0.9fr_1.1fr] gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="manage-code">房间号</Label>
                    <Input
                      id="manage-code"
                      value={manageCode}
                      onChange={(event) => {
                        setManageCode(formatRoomCodeInput(event.target.value));
                        setRestoreError(null);
                      }}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="000000"
                      className="font-mono tracking-[0.18em]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="manage-key">管理 Key</Label>
                    <Input
                      id="manage-key"
                      value={manageKey}
                      onChange={(event) => {
                        setManageKey(event.target.value);
                        setRestoreError(null);
                      }}
                      type="password"
                      autoComplete="off"
                      placeholder="粘贴 Key"
                    />
                  </div>
                </div>
                {restoreError && (
                  <p className="text-destructive text-xs">{restoreError}</p>
                )}
                <Button
                  type="submit"
                  variant="outline"
                  className="w-full"
                  disabled={restoring}
                >
                  {restoring ? (
                    <>
                      <Loader2 className="animate-spin" />
                      验证中
                    </>
                  ) : (
                    "恢复管理权限"
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        </section>

        <section className="mt-12 grid gap-6 border-t pt-8 sm:grid-cols-2 lg:grid-cols-3">
          <InfoBlock
            title="一张图，一次判断"
            text="每题只展示一张景区图片。玩家在真实地图上选点，结束前可以反复修改，以最后一次提交为准。"
          />
          <InfoBlock
            title="计时由服务端掌握"
            text="倒计时结束或房主手动结束本题后进入结果页。结果绝不自动推进，下一题只由房主点击。"
          />
          <InfoBlock
            title="分数只看距离"
            text="每题 0–100 分，100 × 2^(−距离km/50)，不考虑速度。总分相加，同分并列。"
          />
        </section>

        <p className="text-muted-foreground mt-10 max-w-md text-[11px] leading-relaxed">
          山河图寻主要面向中国场景。地图使用自建 MapTiler 数据与同源代理，
          图片定位只读取 EXIF GPS，不进行视觉识别。
        </p>
      </main>

      <Dialog open={keyDialogOpen} onOpenChange={setKeyDialogOpen}>
        <DialogContent
          className="max-w-md"
          onInteractOutside={(event) => event.preventDefault()}
        >
          {created && (
            <>
              <DialogHeader>
                <DialogTitle>房间已创建，请保存管理 Key</DialogTitle>
                <DialogDescription>
                  管理 Key 只显示这一次。它相当于房间的主持人凭证，
                  不会出现在玩家链接或二维码中。
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="border-border/80 bg-muted/40 rounded-lg border p-4 text-center">
                  <p className="text-muted-foreground text-xs">房间号</p>
                  <RoomCode code={created.room.code} size="lg" className="mt-1" />
                </div>

                <div className="space-y-1.5">
                  <Label>管理 Key</Label>
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={created.managementKey}
                      onFocus={(event) => event.currentTarget.select()}
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => void copyKey()}
                      aria-label="复制管理 Key"
                    >
                      {copiedKey ? <Check /> : <Copy />}
                    </Button>
                  </div>
                </div>

                <InlineNotice tone="warning">
                  <ShieldCheck className="mt-0.5 size-4" />
                  <div className="col-start-2">
                    <p className="font-medium">不要截图发到玩家群</p>
                    <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                      持有 Key 的人可以控制题目和游戏进程。若丢失且当前浏览器会话失效，
                      将无法恢复管理权限。
                    </p>
                  </div>
                </InlineNotice>
              </div>

              <DialogFooter className="sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={downloadKey}
                  className="gap-1.5"
                >
                  <Download />
                  下载备份
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setKeyDialogOpen(false);
                    window.location.assign(`/manage/${created.room.code}`);
                  }}
                >
                  我已保存，进入准备
                  <ArrowRight />
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FeatureChip({
  icon: Icon,
  text,
}: {
  icon: ComponentType<{ className?: string }>;
  text: string;
}) {
  return (
    <span className="border-border/80 bg-card/70 text-muted-foreground inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium">
      <Icon className="text-primary size-3.5" />
      {text}
    </span>
  );
}

function InfoBlock({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="text-muted-foreground mt-1.5 text-xs leading-relaxed">
        {text}
      </p>
    </div>
  );
}
