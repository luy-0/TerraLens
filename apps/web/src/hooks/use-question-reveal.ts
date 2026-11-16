import { useServerEstimate } from "@/hooks/use-countdown";
import { parseRevealAt, revealState, type RevealState } from "@/lib/question-reveal";

/**
 * 统一揭题的客户端呈现。
 *
 * - `preparing` 为真时：隐藏图片 / 题干 / 地图操作，只显示最长 5 秒的准备倒计时。
 * - 判定只用最佳中点估计：到绝对时刻 `questionStartedAt` 才揭题；
 *   晚到 / 刷新 / 重连不会重新等待，也不会因时钟不确定而提前。
 * - 使用共享的 `serverClock`，host 与 player 同一尺度。
 */
export function useQuestionReveal(
  revealAt: string | null | undefined,
  active = true,
): RevealState {
  const target = parseRevealAt(revealAt);
  const estimate = useServerEstimate(active && target !== null, 100);
  return revealState(target, estimate.nowMs);
}
