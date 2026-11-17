import { useEffect, useState, type ReactNode } from "react";
import { Lock, Save, Search, Timer } from "lucide-react";

import { DEFAULT_SCORE_DECAY_METERS, MAX_SCORE_DECAY_METERS } from "@terralens/contracts";
import { ScoringTestPanel } from "@/components/room/scoring-test-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { RoomSettings } from "@/lib/api/types";
import { MAX_ROOM_DISPLAY_NAME_LENGTH } from "@/lib/api/types";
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
  const [tab, setTab] = useState<"settings" | "scoring">("settings");
  const [decay, setDecay] = useState(String(settings.scoreDecayMeters));
  const decayMeters = Number(decay);
  const validDecay = decay.trim() !== "" && Number.isInteger(decayMeters) && decayMeters >= 1 && decayMeters <= MAX_SCORE_DECAY_METERS;
  useEffect(() => setDecay(String(settings.scoreDecayMeters)), [settings.scoreDecayMeters]);
  const [seconds, setSeconds] = useState(settings.answerSeconds);
  const [displayName, setDisplayName] = useState(settings.displayName);
  const [citySearch, setCitySearch] = useState(settings.enableCitySearch);
  const [preciseSearch, setPreciseSearch] = useState(
    settings.enablePreciseSearch,
  );

  useEffect(() => {
    setSeconds(settings.answerSeconds);
  }, [settings.answerSeconds]);

  useEffect(() => {
    setDisplayName(settings.displayName);
  }, [settings.displayName]);

  useEffect(() => {
    setCitySearch(settings.enableCitySearch);
  }, [settings.enableCitySearch]);

  useEffect(() => {
    setPreciseSearch(settings.enablePreciseSearch);
  }, [settings.enablePreciseSearch]);

  // 精确搜索必定包含城市搜索：关城市会关精确；开精确会开城市。
  const toggleCitySearch = () => {
    const next = !citySearch;
    setCitySearch(next);
    if (!next) setPreciseSearch(false);
  };

  const togglePreciseSearch = () => {
    const next = !preciseSearch;
    setPreciseSearch(next);
    if (next) setCitySearch(true);
  };

  const selectedCount = settings.questionIds.length;
  const trimmedDisplayName = displayName.trim();
  const displayNameLength = Array.from(trimmedDisplayName).length;
  const dirty =
    decayMeters !== settings.scoreDecayMeters ||
    seconds !== settings.answerSeconds ||
    trimmedDisplayName !== settings.displayName ||
    citySearch !== settings.enableCitySearch ||
    preciseSearch !== settings.enablePreciseSearch;
  const invalid =
    !validDecay ||
    !Number.isFinite(seconds) ||
    seconds < 10 ||
    seconds > MAX_ANSWER_DURATION_SECONDS ||
    displayNameLength > MAX_ROOM_DISPLAY_NAME_LENGTH;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          <Timer className="text-muted-foreground size-4" />
          房间设置
          {locked && <Lock className="text-muted-foreground size-3.5" />}
        </CardTitle>
        <p className="text-muted-foreground text-xs leading-relaxed">
          默认每题 60 秒、城市搜索与精确搜索关闭；等待阶段可调整，开赛后设置与题目顺序锁定。
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="tablist" aria-label="房间设置分类" className="flex gap-2 border-b pb-2">
          <Button role="tab" aria-selected={tab === "settings"} aria-controls="room-settings-panel" id="room-settings-tab" size="sm" variant={tab === "settings" ? "default" : "ghost"} onClick={() => setTab("settings")}>基本设置</Button>
          <Button role="tab" aria-selected={tab === "scoring"} aria-controls="room-scoring-panel" id="room-scoring-tab" size="sm" variant={tab === "scoring" ? "default" : "ghost"} onClick={() => setTab("scoring")}>记分测试</Button>
        </div>
        <div className="space-y-2">
          <Label htmlFor="room-score-decay">评分参数 D（米）</Label>
          <Input id="room-score-decay" type="number" min={1} max={MAX_SCORE_DECAY_METERS} step={1} value={decay} disabled={locked || saving} onChange={event => setDecay(event.target.value)} aria-invalid={!validDecay} />
          <p className="text-muted-foreground text-xs">D 越大评分越宽松，越小越严格。默认 10,000,000 米；允许 1–100,000,000 米的整数。</p>
          {!validDecay && <p role="alert" className="text-destructive text-xs">请输入范围内的正整数。</p>}
          {!locked && <Button size="sm" variant="ghost" onClick={() => setDecay(String(DEFAULT_SCORE_DECAY_METERS))}>恢复默认 D</Button>}
        </div>
        {tab === "scoring" && <div role="tabpanel" id="room-scoring-panel" aria-labelledby="room-scoring-tab"><ScoringTestPanel decayMeters={decayMeters} valid={validDecay} /></div>}
        <div role="tabpanel" id="room-settings-panel" aria-labelledby="room-settings-tab" hidden={tab !== "settings"} className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="room-display-name">房间展示名称</Label>
            <span
              className={cn(
                "text-muted-foreground text-xs",
                displayNameLength > MAX_ROOM_DISPLAY_NAME_LENGTH &&
                  "text-destructive",
              )}
            >
              {displayNameLength}/{MAX_ROOM_DISPLAY_NAME_LENGTH}
            </span>
          </div>
          <Input
            id="room-display-name"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            disabled={locked}
            placeholder="留空则显示房间号"
            aria-describedby="room-display-name-help"
            className="h-9"
          />
          <p
            id="room-display-name-help"
            className="text-muted-foreground text-[11px] leading-relaxed"
          >
            显示在房主与玩家页顶部；留空则显示房间号。最多{" "}
            {MAX_ROOM_DISPLAY_NAME_LENGTH} 个字符，首尾空白会自动去除。
          </p>
          {displayNameLength > MAX_ROOM_DISPLAY_NAME_LENGTH && (
            <p className="text-destructive text-xs">
              房间展示名称最多 {MAX_ROOM_DISPLAY_NAME_LENGTH} 个字符。
            </p>
          )}
        </div>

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

        <div className="space-y-2">
          <SearchSwitch
            label="允许城市搜索"
            help="开启后玩家答题地图显示放大镜，按城市名 / 省份搜索本地城市清单；只移动地图视野，不改变或提交答案。"
            checked={citySearch}
            disabled={locked}
            testId="city-search-switch"
            onToggle={toggleCitySearch}
          />
          <SearchSwitch
            label="允许精确搜索"
            help="开启后玩家可联网搜索精确地点（必定包含城市搜索）；依赖公共 Photon 服务，联网可用性不作保证。选中只移动地图视野，不改变或提交答案。"
            checked={preciseSearch}
            disabled={locked}
            testId="precise-search-switch"
            onToggle={togglePreciseSearch}
          />
        </div>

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
                scoreDecayMeters: decayMeters,
                displayName: trimmedDisplayName,
                enableCitySearch: citySearch,
                enablePreciseSearch: preciseSearch,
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

function SearchSwitch({
  label,
  help,
  checked,
  disabled,
  testId,
  onToggle,
}: {
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  testId: string;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border px-3 py-3">
      <div className="min-w-0">
        <Label className="flex items-center gap-1.5">
          <Search className="text-muted-foreground size-3.5" />
          {label}
        </Label>
        <p className="text-muted-foreground mt-1 text-[11px] leading-relaxed">
          {help}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={onToggle}
        data-testid={testId}
        className={cn(
          "relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          checked
            ? "border-primary/40 bg-primary"
            : "border-border bg-muted-foreground/30",
          disabled && "cursor-not-allowed opacity-60",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "bg-background size-5 rounded-full shadow-sm transition-transform",
            checked ? "translate-x-[1.35rem]" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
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

