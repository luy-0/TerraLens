import { useEffect, useState, type ReactNode } from "react";
import { Lock, Save, Search, Timer } from "lucide-react";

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
  const [citySearch, setCitySearch] = useState(settings.enableCitySearch);

  useEffect(() => {
    setSeconds(settings.answerSeconds);
  }, [settings.answerSeconds]);

  useEffect(() => {
    setCitySearch(settings.enableCitySearch);
  }, [settings.enableCitySearch]);

  const selectedCount = settings.questionIds.length;
  const dirty =
    seconds !== settings.answerSeconds ||
    citySearch !== settings.enableCitySearch;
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
          默认每题 60 秒、城市搜索关闭；等待阶段可调整，开赛后设置与题目顺序锁定。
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

        <div className="flex items-start justify-between gap-3 rounded-lg border px-3 py-3">
          <div className="min-w-0">
            <Label
              className="flex items-center gap-1.5"
              id="room-city-search-label"
            >
              <Search className="text-muted-foreground size-3.5" />
              城市搜索
            </Label>
            <p
              id="room-city-search-help"
              className="text-muted-foreground mt-1 text-[11px] leading-relaxed"
            >
              开启后玩家答题地图显示放大镜；搜索只移动地图视野，不改变或提交答案。准备、等待与结果阶段不显示入口。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={citySearch}
            aria-label="允许玩家使用城市搜索"
            aria-labelledby="room-city-search-label"
            aria-describedby="room-city-search-help"
            disabled={locked}
            onClick={() => setCitySearch((current) => !current)}
            data-testid="city-search-switch"
            className={cn(
              "relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              citySearch
                ? "border-primary/40 bg-primary"
                : "border-border bg-muted-foreground/30",
              locked && "cursor-not-allowed opacity-60",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "bg-background size-5 rounded-full shadow-sm transition-transform",
                citySearch ? "translate-x-[1.35rem]" : "translate-x-0.5",
              )}
            />
          </button>
        </div>

        {!locked && (
          <Button
            variant={dirty ? "default" : "outline"}
            className="w-full"
            disabled={!dirty || invalid || saving}
            onClick={() =>
              onSave({
                ...settings,
                answerSeconds: seconds,
                enableCitySearch: citySearch,
              })
            }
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

