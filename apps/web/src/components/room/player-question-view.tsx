import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Clock3,
  EyeOff,
  Loader2,
  MapPin,
  Maximize2,
  PencilLine,
  Send,
  Timer,
  WifiOff,
} from "lucide-react";

import { InlineNotice } from "@/components/app/form-error";
import { AnswerCountdown } from "@/components/room/countdown";
import { ImageLightbox } from "@/components/room/image-lightbox";
import { ImagePanel } from "@/components/room/image-panel";
import { PrepPanel } from "@/components/room/prep-panel";
import { LocationPicker } from "@/components/map/location-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useCountdown } from "@/hooks/use-countdown";
import { usePreloadImage } from "@/hooks/use-preload-image";
import { useQuestionReveal } from "@/hooks/use-question-reveal";
import type { ConnectionState } from "@/hooks/use-room-live";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api/errors";
import type { Coordinates, PlayerLiveView } from "@/lib/api/types";
import { shouldEnableCitySearch, shouldEnablePreciseSearch } from "@/lib/city-search";
import {
  formatCoordinates,
  formatDateTime,
} from "@/lib/format";

function sameCoordinates(
  a: Coordinates | null | undefined,
  b: Coordinates | null | undefined,
): boolean {
  if (!a || !b) return false;
  return (
    Math.abs(a.lon - b.lon) < 1e-9 && Math.abs(a.lat - b.lat) < 1e-9
  );
}

export function PlayerQuestionView({
  view,
  connection,
  applyServerView,
}: {
  view: PlayerLiveView;
  connection: ConnectionState;
  applyServerView: (view: PlayerLiveView) => void;
}) {
  const { toast } = useToast();
  const question = view.question;
  const [selected, setSelected] = useState<Coordinates | null>(
    view.myAnswer?.coordinates ?? null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 揭题后才允许打开图片浮层；切题 / 回到准备期立即关闭，避免看到上一题图片。
  const [previewOpen, setPreviewOpen] = useState(false);

  const { expired, seconds } = useCountdown(
    question?.deadlineAt ?? null,
    view.serverTime,
    true,
  );
  // 统一揭题：准备期（questionStartedAt 之前）隐藏图片 / 题干 / 地图操作。
  const reveal = useQuestionReveal(question?.revealAt ?? null, Boolean(question));
  const preparing = reveal.preparing;
  // 完整视图在准备期已下发图片 URL 与题干，这里提前下载，避免揭题黑屏。
  usePreloadImage(question?.imageUrl);

  useEffect(() => {
    setSelected(view.myAnswer?.coordinates ?? null);
    setError(null);
    setPreviewOpen(false);
    // Reset only when the question changes, so an incoming sync does not
    // overwrite an unsaved point while the player is adjusting it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question?.id]);

  // 准备期（含下一题的准备倒计时）不允许停留在图片浮层上。
  useEffect(() => {
    if (preparing) setPreviewOpen(false);
  }, [preparing]);

  if (!question) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <InlineNotice tone="warning">
          <span className="col-start-2">
            题目正在加载。如果长时间没有显示，请刷新页面。
          </span>
        </InlineNotice>
      </div>
    );
  }

  const submitted = view.myAnswer?.coordinates ?? null;
  const unchanged = sameCoordinates(selected, submitted);
  const canPick = !expired && !preparing;
  const canSubmit =
    Boolean(selected) && canPick && !submitting && !(submitted && unchanged);
  const disconnected = connection === "offline" || connection === "reconnecting";

  const submit = async () => {
    if (!canSubmit || !selected) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await api.submitAnswer(
        view.roomCode,
        question.id,
        selected,
      );
      // Use the write response as the authoritative view; do not issue a GET
      // that could race with older in-flight reads.
      applyServerView(updated);
      setError(null);
      toast({
        title: "提交成功",
        description: "本题结束前可以继续修改。",
        variant: "success",
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const buttonLabel = preparing
    ? "准备中"
    : expired
      ? "本题已结束"
      : submitting
        ? "提交中"
        : submitted && unchanged
          ? "已提交"
          : submitted
            ? "更新答案"
            : "提交答案";

  return (
    <div className="mx-auto w-full max-w-5xl px-3 pt-3 pb-32 sm:px-6 sm:pt-5">
      {disconnected && (
        <InlineNotice tone="warning" className="mb-3">
          <WifiOff className="mt-0.5 size-4" />
          <span className="col-start-2 text-xs leading-relaxed">
            {connection === "offline"
              ? "网络已断开，答案暂时无法提交。恢复连接后会自动同步最新进度。"
              : "连接波动，正在恢复同步。已提交的答案不会丢失。"}
          </span>
        </InlineNotice>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div className="space-y-3">
          {preparing ? (
            <PrepPanel
              testId="player-prep-image"
              seconds={reveal.secondsUntilReveal}
              hint="图片将在统一揭题后出现"
              className="h-[34vh] min-h-52 lg:h-[54vh]"
            />
          ) : (
            <div className="relative">
              <ImagePanel
                src={question.imageUrl}
                alt={`第 ${question.index} 题图片`}
                className="h-[34vh] min-h-52 lg:h-[54vh]"
              />
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                aria-label={`放大查看第 ${question.index} 题图片`}
                aria-haspopup="dialog"
                data-testid="player-image-trigger"
                className="absolute inset-0 flex cursor-zoom-in items-start justify-end rounded-lg p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
              >
                <span className="bg-background/85 text-foreground pointer-events-none flex items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] shadow-sm backdrop-blur">
                  <Maximize2 className="size-3.5" />
                  查看大图
                </span>
              </button>
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground text-xs">
                第 {question.index} / {question.total} 题
              </span>
              <Badge
                variant={preparing ? "muted" : expired ? "muted" : "success"}
              >
                {preparing ? "准备中" : expired ? "等待结果" : "答题中"}
              </Badge>
            </div>
            {/* 地点简介只在公布答案后与地点名称一起展示，答题/准备期不显示。 */}
          </div>
        </div>

        <div className="space-y-3">
          {preparing ? (
            <div
              data-testid="player-prep-notice"
              className="bg-card rounded-lg border px-3 py-3"
            >
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Timer className="size-4" />
                本题将在 {reveal.secondsUntilReveal} 秒后揭题
              </p>
              <p className="text-muted-foreground mt-1 text-[11px] leading-relaxed">
                所有屏幕在同一时刻揭题；作答时长从揭题时刻开始计算。
              </p>
            </div>
          ) : (
            <div className="bg-card rounded-lg border px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <Clock3 className="size-3.5" />
                  作答倒计时
                </span>
                <span className="text-muted-foreground text-[11px]">
                  倒计时结束即锁定答案
                </span>
              </div>
              <AnswerCountdown
                deadlineAt={question.deadlineAt}
                serverTime={view.serverTime}
                totalSeconds={view.session.answerSeconds}
                className="mt-2"
              />
              {seconds !== null && seconds <= 10 && !expired && (
                <p className="text-destructive mt-2 text-[11px]">
                  最后 {seconds} 秒，请尽快确认。
                </p>
              )}
            </div>
          )}

          {preparing ? (
            <PrepPanel
              testId="player-prep-map"
              seconds={reveal.secondsUntilReveal}
              hint="地图选点在揭题后开放"
              className="h-[44vh] min-h-64 lg:h-[44vh]"
            />
          ) : (
            <LocationPicker
              value={selected}
              onChange={canPick ? setSelected : undefined}
              disabled={!canPick}
              fullscreenAnswerAction={{
                onSubmit: () => void submit(),
                disabled: !canSubmit,
                label: buttonLabel,
                error,
              }}
              citySearchEnabled={shouldEnableCitySearch(
                view.session.enableCitySearch,
                canPick,
              )}
              citySearchPreciseEnabled={shouldEnablePreciseSearch(
                view.session.enableCitySearch,
                view.session.enablePreciseSearch,
                canPick,
              )}
              citySearchResetKey={question.id}
              className="h-[44vh] min-h-64 lg:h-[44vh]"
              hint={
                expired
                  ? "本题已结束，等待主持人公布结果"
                  : submitted
                    ? "拖动标记修正位置，再点击“更新答案”"
                    : "点击地图放置你认为的位置，可拖动微调"
              }
            />
          )}

          {!preparing && submitted && (
            <InlineNotice tone="success" className="py-2.5">
              <Check className="mt-0.5 size-4" />
              <div className="col-start-2">
                <p className="text-xs font-medium">
                  {expired ? "本题已提交" : "答案已提交，可在结束前修改"}
                </p>
                <p className="text-muted-foreground mt-0.5 text-[11px] leading-relaxed">
                  提交时间 {formatDateTime(view.myAnswer?.submittedAt)} ·
                  坐标 {formatCoordinates(submitted.lon, submitted.lat)}
                </p>
              </div>
            </InlineNotice>
          )}

          {expired && !preparing && !submitted && (
            <InlineNotice tone="warning" className="py-2.5">
              <span className="col-start-2 text-xs">
                本题计时已结束，未提交的答案按 0 分计。等待结果。
              </span>
            </InlineNotice>
          )}
        </div>
      </div>

      <div className="bg-background/95 safe-bottom fixed inset-x-0 bottom-0 z-30 border-t backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs">
              {preparing ? (
                <EyeOff className="text-muted-foreground size-3.5" />
              ) : (
                <MapPin className="text-muted-foreground size-3.5" />
              )}
              {preparing ? (
                <span className="text-muted-foreground">题目即将揭题</span>
              ) : selected ? (
                <span
                  className="font-mono"
                  data-testid="player-selected-coordinate"
                >
                  {formatCoordinates(selected.lon, selected.lat)}
                </span>
              ) : (
                <span className="text-muted-foreground">尚未选择位置</span>
              )}
            </p>
            <p className="text-muted-foreground mt-0.5 text-[11px]">
              {preparing
                ? "揭题后才能选点，准备倒计时结束后自动展示题目。"
                : expired
                  ? "本题已结束，答案不可再修改。"
                  : submitted
                    ? "以最后一次成功提交为准。"
                    : "点击地图选点，再点击“提交答案”。"}
            </p>
            {error && (
              <p role="alert" className="text-destructive mt-1 text-xs">
                {error}
              </p>
            )}
          </div>
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={() => void submit()}
            disabled={!canSubmit}
          >
            {preparing ? (
              <EyeOff />
            ) : submitting ? (
              <Loader2 className="animate-spin" />
            ) : submitted && unchanged ? (
              <Check />
            ) : submitted ? (
              <PencilLine />
            ) : (
              <Send />
            )}
            {buttonLabel}
            {!preparing && !expired && !(submitted && unchanged) && (
              <ArrowUpRight />
            )}
          </Button>
        </div>
      </div>

      <ImageLightbox
        open={previewOpen && !preparing}
        onOpenChange={setPreviewOpen}
        src={question.imageUrl}
        alt={`第 ${question.index} 题图片`}
        title={`第 ${question.index} / ${question.total} 题图片`}
      />
    </div>
  );
}
