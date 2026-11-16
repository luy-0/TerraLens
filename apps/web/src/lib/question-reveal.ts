import { QUESTION_REVEAL_DELAY_MS } from "@terralens/contracts";

/**
 * 准备期最长秒数（与契约的 `QUESTION_REVEAL_DELAY_MS` 一致）。
 * 界面只展示“最多 5 秒”，真正是否揭题由绝对时刻 `questionStartedAt` 决定。
 */
export const PREPARE_SECONDS = Math.ceil(QUESTION_REVEAL_DELAY_MS / 1000);

export interface RevealState {
  /** 仍在准备期：应隐藏图片 / 题干 / 地图操作。 */
  preparing: boolean;
  /** 距离揭题的秒数，准备期内为 1..PREPARE_SECONDS。 */
  secondsUntilReveal: number;
}

/**
 * 统一揭题的客户端判定：只有服务端时间估计**确实到达**绝对揭题时刻才揭题。
 *
 * 判定严格使用最佳中点估计（`ServerClock.now()`），没有任何“不确定就提前”的
 * 退化规则：上行慢、服务端收到请求时才开题时，真实揭题时刻仍可能在未来，
 * 提前展示会主动破坏多端同步。全部链路都慢时中点估计有 `rtt/2` 量级误差，
 * 这是单次往返无法消除的固有误差，不做“绝对同步”的虚假保证。
 *
 * 时间估计的可靠性由 `ServerClock` 负责：保留高 RTT 样本（冷启动唯一信息），
 * 客户端再用轻量 `/api/health` 主动重采样，尽快换成低 RTT 样本。
 *
 * 晚到 / 刷新 / 重连不会重新等：它们读取同一个绝对 `questionStartedAt`，只要
 * 估计时间已到达就立即揭题。
 */
export function revealState(
  revealAtMs: number | null | undefined,
  nowMs: number,
): RevealState {
  if (
    revealAtMs === null ||
    revealAtMs === undefined ||
    !Number.isFinite(revealAtMs) ||
    !Number.isFinite(nowMs)
  ) {
    return { preparing: false, secondsUntilReveal: 0 };
  }
  const remainingMs = revealAtMs - nowMs;
  if (remainingMs <= 0) {
    // 到点、晚到、刷新 / 重连：立即揭题，不重新等待。
    return { preparing: false, secondsUntilReveal: 0 };
  }
  return {
    preparing: true,
    secondsUntilReveal: Math.min(
      PREPARE_SECONDS,
      Math.max(1, Math.ceil(remainingMs / 1000)),
    ),
  };
}

export function parseRevealAt(revealAt: string | null | undefined): number | null {
  if (!revealAt) return null;
  const parsed = Date.parse(revealAt);
  return Number.isFinite(parsed) ? parsed : null;
}
