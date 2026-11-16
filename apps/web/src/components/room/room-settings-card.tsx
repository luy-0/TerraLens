import { useEffect, useState, type ReactNode } from "react";
import { Lock, Save, Timer } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { RoomSettings } from "@/lib/api/types";
import { MAX_ANSWER_DURATION_SECONDS } from "@/lib/api/types";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

const SECOND_PRESETS = [30, 45, 60, 90, 120];

export function RoomSettingsCard({
  settings,
  locked,
  saving,
  readyCount,
  onSave,
}: {
  settings: RoomSettings;
  locked: boolean;
  saving: boolean;
  readyCount: number;
  onSave: (settings: RoomSettings) => void;
}) {
  const [seconds, setSeconds] = useState(settings.answerSeconds);

  useEffect(() => {
    setSeconds(settings.answerSeconds);
  }, [settings.answerSeconds]);

  const selectedCount = settings.questionIds.length;
  const dirty = seconds !== settings.answerSeconds;
  const invalid =
    !Number.isFinite(seconds) ||
    seconds < 10 ||
    seconds > MAX_ANSWER_DURATION_SECONDS;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          <Timer className="text-muted-foreground size-4" />
          房间设置
          {locked && <Lock className="text-muted-foreground size-3.5" />}
        </CardTitle>
        <p className="text-muted-foreground text-xs leading-relaxed">
          默认每题 60 秒；等待阶段可调整，开赛后设置与题目顺序锁定。
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>本场题数</Label>
            <Badge
              variant={
                selectedCount > 0 && readyCount >= selectedCount
                  ? "success"
                  : "warning"
              }
            >
              已就绪 {readyCount} / {selectedCount} 题
            </Badge>
          </div>
          <p className="text-muted-foreground text-[11px] leading-relaxed">
            至少 1 道已就绪题目才能开放本场；未加入列表的题目不会出现。
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>每题作答时长</Label>
            <span className="text-muted-foreground text-xs">
              {formatDuration(seconds)}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SECOND_PRESETS.map((value) => (
              <PresetButton
                key={value}
                active={seconds === value}
                disabled={locked}
                onClick={() => setSeconds(value)}
              >
                {value} 秒
              </PresetButton>
            ))}
          </div>
          <Input
            type="number"
            min={10}
            max={MAX_ANSWER_DURATION_SECONDS}
            step={5}
            value={seconds}
            onChange={(event) => setSeconds(Number(event.target.value))}
            disabled={locked}
            aria-label="自定义每题秒数"
            className="h-9"
          />
          <p className="text-muted-foreground text-[11px]">
            10–{MAX_ANSWER_DURATION_SECONDS} 秒（默认 60 秒）。
          </p>
        </div>

        {!locked && (
          <Button
            variant={dirty ? "default" : "outline"}
            className="w-full"
            disabled={!dirty || invalid || saving}
            onClick={() => onSave({ ...settings, answerSeconds: seconds })}
          >
            <Save />
            {saving ? "保存中" : dirty ? "保存设置" : "设置已保存"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function PresetButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary/30 bg-primary/10 text-primary"
          : "bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      {children}
    </button>
  );
}

