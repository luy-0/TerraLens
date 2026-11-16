import { useEffect, useState } from "react";

import { serverClock, type ServerTimeEstimate } from "@/lib/server-clock";

/**
 * 以服务端时间为基准的“现在”。使用 `serverClock`：
 * 低 RTT 的 HTTP 样本校准 + 单调时间推进，避免手机本地时钟偏差 / 跳变。
 * 没有任何往返样本时才退回本地墙上时钟（此时 `calibrated` 为 false）。
 */
export function useServerEstimate(
  active: boolean,
  resolutionMs = 200,
): ServerTimeEstimate {
  // 每个渲染周期都直接读 `serverClock`（纯计算，无副作用），因此激活后的**首个**
  // 渲染就已经是校准值。若改在 effect 里 setState，首帧会用上一次渲染的旧估计：
  // 本地墙钟偏快的设备会在首次拿到题目视图时先渲染“已揭题 / 已超时”，再被纠正，
  // 造成闪题与不一致。
  const estimate = serverClock.nowEstimate();
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(
      () => setTick((tick) => tick + 1),
      resolutionMs,
    );
    return () => window.clearInterval(timer);
  }, [active, resolutionMs]);

  return estimate;
}

export function useServerNow(active: boolean, resolutionMs = 200): number {
  return useServerEstimate(active, resolutionMs).nowMs;
}

/**
 * Countdown based on the server-provided deadline and calibrated server time.
 *
 * `serverTime` is the timestamp that came with the view; it is kept in the
 * signature as documentation only. The authoritative anchor is the HTTP
 * round-trip sample recorded in `serverClock` (a view timestamp anchored at
 * receive time would over-wait by the downlink delay).
 */
export function useCountdown(
  deadlineAt: string | null | undefined,
  _serverTime?: string | null,
  active = true,
) {
  const now = useServerNow(active && Boolean(deadlineAt));
  const deadline = deadlineAt ? Date.parse(deadlineAt) : Number.NaN;
  if (!deadlineAt || Number.isNaN(deadline)) {
    return {
      seconds: null as number | null,
      remainingMs: null as number | null,
      expired: false,
    };
  }

  const remainingMs = Math.max(0, deadline - now);
  return {
    seconds: Math.ceil(remainingMs / 1000),
    remainingMs,
    expired: remainingMs <= 0,
  };
}
