import { useEffect, useState } from "react";
import { Check, FlaskConical, MapPin, RotateCcw, Send } from "lucide-react";

import { InlineNotice } from "@/components/app/form-error";
import { LocationPicker, type MapPoint } from "@/components/map/location-picker";
import { ImagePanel } from "@/components/room/image-panel";
import { LocationIntro } from "@/components/room/location-intro";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Question } from "@/lib/api/types";
import {
  formatCoordinates,
  formatDistance,
  formatScore,
} from "@/lib/format";
import { questionTestBlocker } from "@/lib/question-test";
import {
  evaluateGuess,
  formatScoreFormula,
  type GeoCoordinates,
  type GuessEvaluation,
} from "@/lib/scoring";

type Props = {
  scoreDecayMeters?: number;
  question: Question | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 房间的城市搜索开关；测试面板跟随房间设置，不单独存储。 */
  enableCitySearch: boolean;
  /** 精确搜索必定包含城市搜索。 */
  enablePreciseSearch: boolean;
};

/**
 * 房主本地题目测试弹窗。
 *
 * 边界（刻意限制）：
 * - 只用管理页已经拿到的图片与答案，在浏览器内算距离 / 分数；
 * - 不调用任何 API、不创建赛次、不提交正式答案、不写 DB；
 * - 管理界面试玩需要对照，因此未提交、选点阶段的正确答案标记、名称与坐标
 *   也一直可见（简介仍在提交后显示）；首次地图聚焦正确答案，随后不因选点变化
 *   反复自动 fit，提交后一次框住正确答案与测试选点；
 * - 选点阶段同时保留正确答案与试答选点，试答点 id 固定为 `selection` 以复用
 *   LocationPicker 的拖动行为；
 * - 提交后地图锁定（不可选点、不可搜索），重新测试 / 关闭重开 / 换题都会
 *   以 `question.id + attempt` 作为地图 key 重建地图并回到聚焦正确答案。
 */
export function QuestionTestDialog({
  question,
  scoreDecayMeters,
  open,
  onOpenChange,
  enableCitySearch,
  enablePreciseSearch,
}: Props) {
  const [guess, setGuess] = useState<GeoCoordinates | null>(null);
  const [result, setResult] = useState<GuessEvaluation | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // 关闭重开 / 换题都回到初始态：不残留上一题或上一次的选点与结果。
  useEffect(() => {
    if (!open) return;
    setGuess(null);
    setResult(null);
    setAttempt(0);
    setError(null);
  }, [open, question?.id]);

  if (!question) return null;

  const blocker = questionTestBlocker(question);
  const answerPoint = question.answer;
  const locked = result !== null;

  // 正确答案标记从一开始就存在；有试答点时追加 id 为 `selection` 的标记，
  // 否则 LocationPicker 的拖动只会对 `selection` 生效，试答点会拖不动。
  const markers: MapPoint[] = answerPoint
    ? guess
      ? [
          {
            id: "correct",
            coordinates: answerPoint,
            label: "正确答案",
            tone: "correct",
          },
          {
            id: "selection",
            coordinates: guess,
            label: "测试选点",
            tone: "pick",
          },
        ]
      : [
          {
            id: "correct",
            coordinates: answerPoint,
            label: "正确答案",
            tone: "correct",
          },
        ]
    : [];

  const submit = () => {
    if (!guess || !answerPoint) return;
    setError(null);
    try {
      setResult(evaluateGuess(answerPoint, guess, scoreDecayMeters));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法计算本题分数。");
    }
  };

  const restart = () => {
    setGuess(null);
    setResult(null);
    setAttempt((current) => current + 1);
    setError(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="scroll-thin max-h-[95dvh] max-w-5xl gap-0 overflow-y-auto p-0 sm:p-0">
        <div className="bg-background/95 sticky top-0 z-10 border-b px-5 py-4 pr-14 backdrop-blur sm:px-6">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <FlaskConical className="size-4" />
              测试题目
              <Badge variant="outline">仅本地 · 不提交</Badge>
            </DialogTitle>
            <DialogDescription>
              模拟玩家用这张图片作答，提交后显示距正确答案的距离、得分与公式代入。
              只在本浏览器计算，不创建赛次、不写入正式答案，也不会影响进行中的游戏。
            </DialogDescription>
          </DialogHeader>
        </div>

        {blocker ? (
          <div className="px-5 py-5 sm:px-6">
            <InlineNotice tone="warning">
              <span className="col-start-2 text-xs leading-relaxed">
                {blocker}
              </span>
            </InlineNotice>
          </div>
        ) : (
          <>
            <div className="grid gap-5 px-5 py-5 sm:px-6 lg:grid-cols-[1fr_1fr]">
              <div className="space-y-3">
                <ImagePanel
                  src={question.imageUrl}
                  alt="题目图片"
                  className="aspect-[16/10]"
                />
                <p className="text-muted-foreground text-[11px] leading-relaxed">
                  管理界面试玩始终显示正确答案；地点简介在提交后补充展示。
                </p>
              </div>

              <div className="space-y-3">
                <LocationPicker
                  // key 变化会卸载重建地图：清空选点后重新聚焦正确答案，
                  // 不停留在上次试答点或拖动后的视野。
                  key={`${question.id}:${attempt}`}
                  value={guess}
                  onChange={locked ? undefined : setGuess}
                  markers={markers}
                  // 首次聚焦正确答案即可；选点 / 拖动时不再自动 fit，避免打断操作，
                  // 提交后再一次框住正确答案与测试选点。
                  focus={answerPoint}
                  fitMarkers={Boolean(result && guess && answerPoint)}
                  disabled={locked}
                  citySearchEnabled={enableCitySearch && !locked}
                  citySearchPreciseEnabled={
                    enableCitySearch && enablePreciseSearch && !locked
                  }
                  citySearchResetKey={`${question.id}:${attempt}`}
                  className="h-64 sm:h-80"
                  hint={
                    locked
                      ? "绿点为正确答案，高亮标记是你的测试选点"
                      : "绿点为正确答案；点击地图放置试答点，标记可拖动微调"
                  }
                />

                {!guess && !result && (
                  <p className="text-muted-foreground font-mono text-[11px]">
                    尚未选择测试位置
                  </p>
                )}
                {guess && !result && (
                  <p className="flex items-center gap-1.5 font-mono text-[11px]">
                    <MapPin className="text-muted-foreground size-3.5" />
                    {formatCoordinates(guess.lon, guess.lat)}
                  </p>
                )}

                {error && (
                  <p className="text-destructive text-xs">{error}</p>
                )}

                {answerPoint && (
                  <div
                    data-testid="question-test-answer"
                    className="rounded-lg border px-3 py-2.5"
                  >
                    <p className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      <Check className="size-3.5" strokeWidth={3} />
                      正确答案
                    </p>
                    <p className="mt-1 font-serif text-lg leading-snug font-semibold">
                      {question.locationName || "未命名地点"}
                    </p>
                    {result && (
                      <LocationIntro
                        source={question.description}
                        className="mt-1.5"
                      />
                    )}
                    <p className="text-muted-foreground mt-1.5 flex items-center gap-1.5 font-mono text-[11px]">
                      <MapPin className="size-3.5" />
                      {formatCoordinates(answerPoint.lon, answerPoint.lat)}
                    </p>
                  </div>
                )}

                {result && answerPoint && (
                  <div
                    data-testid="question-test-result"
                    className="space-y-3"
                  >
                    <div className="bg-muted/50 flex items-center justify-between rounded-lg border px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-muted-foreground text-[11px]">
                          本次测试得分
                        </p>
                        <p className="text-muted-foreground mt-0.5 text-[11px]">
                          距正确答案 {formatDistance(result.distanceKm)}
                        </p>
                      </div>
                      <span className="text-primary text-xl font-semibold tabular-nums">
                        {formatScore(result.score)}
                      </span>
                    </div>

                    <div className="bg-muted/30 rounded-lg border px-3 py-2.5">
                      <p className="text-muted-foreground text-[11px]">
                        评分公式（代入本次数值）
                      </p>
                      <p
                        data-testid="question-test-formula"
                        className="mt-1 font-mono text-[11px] leading-relaxed break-words"
                      >
                        {formatScoreFormula(
                          result.distanceMeters,
                          result.score,
                          scoreDecayMeters,
                        )}
                      </p>
                      <p className="text-muted-foreground mt-1 text-[10px] leading-relaxed">
                        距离按 Haversine 球面大圆计算（地球半径 6,371.0088 公里），
                        结果限制在 0–100 分。
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-background/95 sticky bottom-0 flex flex-col-reverse gap-2 border-t px-5 py-4 backdrop-blur sm:flex-row sm:justify-end sm:px-6">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
              {result ? (
                <Button variant="outline" onClick={restart}>
                  <RotateCcw />
                  重新测试
                </Button>
              ) : (
                <Button onClick={submit} disabled={!guess}>
                  <Send />
                  提交测试选点
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
