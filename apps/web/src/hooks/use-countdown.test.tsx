// @vitest-environment jsdom
/**
 * `useServerEstimate` 的渲染时序窄测试。
 *
 * 旧实现把估计值放在 `useState`，并在 `active` 变 true 的 effect 里补写：
 * effect 在提交之后运行，激活后的**首帧**会用上一次渲染的旧值。本地时钟偏快的
 * 设备首次拿到题目视图时会先渲染“已揭题 / 已超时”，下一帧才纠正（闪题）。
 *
 * 注意：`@testing-library` 的 `rerender` 用 `act` 包裹，会把紧随其后的 effect
 * 冲掉，只看最终 DOM 抓不到那一帧旧值。因此这里在组件函数体内记录**每一次
 * render** 的返回值，直接断言“激活后的第一个 render 就是校准快照”。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useServerEstimate } from "./use-countdown";
import { serverClock } from "@/lib/server-clock";

const realNow = Date.now.bind(Date);
/** 模拟“手机系统时间偏快 60 秒”。 */
const FAST_WALL_OFFSET_MS = 60_000;
/** 模拟服务端真实时间比本地真实时间快 120 秒。 */
const SERVER_AHEAD_MS = 120_000;

interface RenderSnapshot {
  active: boolean;
  calibrated: boolean;
  nowMs: number;
}

function Probe({
  active,
  renders,
}: {
  active: boolean;
  renders: RenderSnapshot[];
}) {
  const estimate = useServerEstimate(active, 1_000);
  // 记录每次 render 实际返回的值（不是 effect 之后的状态）。
  renders.push({
    active,
    calibrated: estimate.calibrated,
    nowMs: estimate.nowMs,
  });
  return (
    <span
      data-testid="probe"
      data-calibrated={estimate.calibrated ? "true" : "false"}
    >
      {Math.round(estimate.nowMs)}
    </span>
  );
}

describe("useServerEstimate 渲染时序", () => {
  beforeEach(() => {
    serverClock.reset();
    vi.spyOn(Date, "now").mockImplementation(
      () => realNow() + FAST_WALL_OFFSET_MS,
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    serverClock.reset();
  });

  it("未校准时首个渲染用本地墙钟，激活后首个渲染立即读校准快照", () => {
    const renders: RenderSnapshot[] = [];
    const { rerender } = render(<Probe active={false} renders={renders} />);

    // 未激活且没有任何 HTTP 样本：只能用本地墙钟（这里是偏快 60 秒的墙钟）。
    expect(renders).toHaveLength(1);
    expect(renders[0]!.calibrated).toBe(false);
    const uncalibrated = renders[0]!.nowMs;
    expect(
      Math.abs(uncalibrated - (realNow() + FAST_WALL_OFFSET_MS)),
    ).toBeLessThan(2_000);

    // 模拟一次真实 HTTP 往返样本：服务端时间比本地真实时间快 120 秒。
    const serverNowMs = realNow() + SERVER_AHEAD_MS;
    const receivedMonoMs = performance.now();
    expect(
      serverClock.record(serverNowMs, receivedMonoMs - 40, receivedMonoMs),
    ).toBe(true);

    // 激活：**第一个** active=true 的 render 就必须是校准值。
    rerender(<Probe active renders={renders} />);
    const firstActive = renders.find((snapshot) => snapshot.active);
    expect(firstActive, "激活后没有任何 render").toBeTruthy();
    expect(firstActive!.calibrated).toBe(true);
    // 往返中点估计：serverNow + rtt/2，再用单调时间推进几十毫秒。
    expect(Math.abs(firstActive!.nowMs - (serverNowMs + 20))).toBeLessThan(1_500);
    // 与首帧墙钟相差约 60 秒（服务端快 120 秒 - 墙钟偏快 60 秒）。
    expect(firstActive!.nowMs - uncalibrated).toBeGreaterThan(50_000);

    // 落定后的 DOM 也必须是校准值。
    expect(screen.getByTestId("probe").dataset.calibrated).toBe("true");
  });

  it("已校准时即使本地墙钟跳变，激活首帧也不回到墙钟值", () => {
    const renders: RenderSnapshot[] = [];
    const serverNowMs = realNow() + SERVER_AHEAD_MS;
    const receivedMonoMs = performance.now();
    serverClock.record(serverNowMs, receivedMonoMs - 40, receivedMonoMs);

    const { rerender } = render(<Probe active={false} renders={renders} />);
    expect(renders[0]!.calibrated).toBe(true);

    // 本地系统校时把墙上时钟往前跳 10 分钟，不应影响已校准的估计。
    vi.spyOn(Date, "now").mockImplementation(
      () => realNow() + FAST_WALL_OFFSET_MS + 600_000,
    );
    rerender(<Probe active renders={renders} />);

    const firstActive = renders.find((snapshot) => snapshot.active);
    expect(firstActive!.calibrated).toBe(true);
    expect(Math.abs(firstActive!.nowMs - (serverNowMs + 20))).toBeLessThan(1_500);
    expect(
      Math.abs(firstActive!.nowMs - (realNow() + 600_000 + FAST_WALL_OFFSET_MS)),
    ).toBeGreaterThan(300_000);
  });
});
