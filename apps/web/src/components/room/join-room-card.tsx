import { useState } from "react";
import { ArrowRight, Loader2, UserRound } from "lucide-react";

import { SiteHeader } from "@/components/app/site-header";
import { RoomCode } from "@/components/room/room-code";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api/errors";
import type { PlayerIdentity } from "@/lib/api/types";

export function JoinRoomCard({
  code,
  onJoined,
}: {
  code: string;
  onJoined: (player: PlayerIdentity) => Promise<void> | void;
}) {
  const [nickname, setNickname] = useState("");
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const trimmed = nickname.trim();
    if (!trimmed) {
      setError("请输入昵称。");
      return;
    }
    if (trimmed.length > 20) {
      setError("昵称最多 16 个字符。");
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const result = await api.joinRoom(code, trimmed);
      await onJoined(result.player);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="min-h-dvh">
      <SiteHeader backTo="/" backLabel="返回首页" />
      <main className="mx-auto w-full max-w-md px-4 py-8 sm:py-14">
        <Card className="overflow-hidden">
          <div className="bg-primary h-0.5 w-full" />
          <CardContent className="space-y-5 py-6">
            <div className="text-center">
              <span className="bg-primary/10 text-primary mx-auto flex size-12 items-center justify-center rounded-full">
                <UserRound className="size-5" />
              </span>
              <p className="text-muted-foreground mt-4 text-xs">加入房间</p>
              <RoomCode code={code} size="lg" className="mt-1" />
              <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
                输入一个现场可识别的昵称。身份会保存在此浏览器，
                刷新后自动恢复，不需要注册。
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="player-nickname">昵称</Label>
              <Input
                id="player-nickname"
                value={nickname}
                onChange={(event) => {
                  setNickname(event.target.value);
                  setError(null);
                }}
                placeholder="例如：山风"
                maxLength={20}
                autoFocus
                onKeyDown={(event) => {
                  if (event.key === "Enter") void submit();
                }}
              />
              <p className="text-muted-foreground text-[11px]">
                最多 20 个字符，可稍后在页面顶部修改。
              </p>
            </div>

            {error && <p className="text-destructive text-xs">{error}</p>}

            <Button
              className="w-full"
              size="lg"
              onClick={() => void submit()}
              disabled={joining}
            >
              {joining ? <Loader2 className="animate-spin" /> : <ArrowRight />}
              加入房间
            </Button>
            <p className="text-muted-foreground text-center text-[11px] leading-relaxed">
              加入后从当前阶段参与，已结束的题目不能补答。若主持人已再开一赛，
              请在这里重新加入新赛次。
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
