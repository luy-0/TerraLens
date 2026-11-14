import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Link2, QrCode } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RoomCode } from "@/components/room/room-code";
import { useToast } from "@/components/ui/toast";
import { copyText, shareJoinUrl } from "@/lib/format";
import { cn } from "@/lib/utils";

export function ShareCard({
  code,
  compact = false,
  className,
}: {
  code: string;
  compact?: boolean;
  className?: string;
}) {
  const { toast } = useToast();
  const [copied, setCopied] = useState<"url" | "code" | null>(null);
  const url = shareJoinUrl(code);

  const copy = async (kind: "url" | "code") => {
    const ok = await copyText(kind === "url" ? url : code);
    if (!ok) {
      toast({ title: "复制失败", description: url, variant: "warning" });
      return;
    }
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 1600);
    toast({
      title: kind === "url" ? "加入链接已复制" : "房间号已复制",
      variant: "success",
    });
  };

  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardHeader className={compact ? "pb-2" : undefined}>
        <CardTitle className="flex items-center gap-2">
          <QrCode className="text-primary size-4" />
          邀请玩家
        </CardTitle>
        {!compact && (
          <p className="text-muted-foreground text-xs leading-relaxed">
            二维码与链接只包含房间号，不含管理 Key。
          </p>
        )}
      </CardHeader>
      <CardContent
        className={cn(
          "flex gap-4",
          compact ? "items-center" : "flex-col items-center sm:flex-row",
        )}
      >
        <div className="bg-white shrink-0 rounded-lg border p-2 shadow-sm">
          <QRCodeSVG
            value={url}
            size={compact ? 88 : 132}
            level="M"
            bgColor="#ffffff"
            fgColor="#172522"
            marginSize={0}
            aria-label={`加入房间 ${code} 的二维码`}
          />
        </div>
        <div className={cn("min-w-0 flex-1", compact ? "space-y-1" : "w-full space-y-2.5")}>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-muted-foreground text-xs">房间号</span>
            <RoomCode code={code} size={compact ? "md" : "md"} />
          </div>
          <p className="text-muted-foreground truncate font-mono text-[11px]" title={url}>
            {url}
          </p>
          <div className={cn("flex gap-2", compact ? "pt-0.5" : "pt-1")}>
            <Button
              type="button"
              variant="outline"
              size={compact ? "sm" : "default"}
              onClick={() => void copy("url")}
              className="gap-1.5"
            >
              {copied === "url" ? <Check /> : <Link2 />}
              {copied === "url" ? "已复制" : "复制链接"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size={compact ? "sm" : "default"}
              onClick={() => void copy("code")}
              className="gap-1.5"
            >
              {copied === "code" ? <Check /> : <Copy />}
              房间号
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
