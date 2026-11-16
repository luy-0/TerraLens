import { describe, expect, it } from "vitest";

import { ServerClock, type ClockNowSource } from "./server-clock";
import {
  PREPARE_SECONDS,
  parseRevealAt,
  revealState,
} from "./question-reveal";

const T0 = Date.UTC(2026, 11, 16, 8, 0, 0);
const REVEAL_DELAY_MS = 5_000;

function createSource(): ClockNowSource & { advanceMono(ms: number): void } {
  let mono = 0;
  return {
    mono: () => mono,
    wall: () => T0 - 45_000, // 本地墙上时钟不可信；校准后不应使用
    advanceMono: (ms) => {
      mono += ms;
    },
  };
}

/**
 * 模拟一次 HTTP 往返：请求在 secondsAgo 秒前发出，服务端在 serverNow 生成响应，
 * 进程内单调时间刚推进到收到响应的时刻。
 */
function recordRoundTrip(
  clock: ServerClock,
  source: ReturnType<typeof createSource>,
  serverNowMs: number,
  rttMs: number,
): void {
  const receivedMonoMs = source.mono() + rttMs;
  clock.record(serverNowMs, source.mono(), receivedMonoMs);
  source.advanceMono(rttMs);
}

describe("revealState：正常绝对揭题判定", () => {
  it("准备期最多显示 5 秒倒计时", () => {
    expect(PREPARE_SECONDS).toBe(5);
    expect(revealState(T0 + REVEAL_DELAY_MS, T0 + REVEAL_DELAY_MS - 5_000)).toEqual({
      preparing: true,
      secondsUntilReveal: 5,
    });
    // 时钟偏差很大也不会显示超过 5 秒。
    expect(
      revealState(T0 + REVEAL_DELAY_MS, T0 + REVEAL_DELAY_MS - 120_000)
        .secondsUntilReveal,
    ).toBe(5);
    expect(
      revealState(T0 + REVEAL_DELAY_MS, T0 + REVEAL_DELAY_MS - 1),
    ).toEqual({ preparing: true, secondsUntilReveal: 1 });
  });

  it("到绝对揭题时刻立即揭题；晚到 / 刷新不重新等待", () => {
    expect(revealState(T0 + REVEAL_DELAY_MS, T0 + REVEAL_DELAY_MS)).toEqual({
      preparing: false,
      secondsUntilReveal: 0,
    });
    expect(
      revealState(T0 + REVEAL_DELAY_MS, T0 + REVEAL_DELAY_MS + 30_000),
    ).toEqual({ preparing: false, secondsUntilReveal: 0 });
  });

  it("缺少 / 非法时间时按已揭题处理（不阻塞老数据）", () => {
    expect(revealState(null, T0).preparing).toBe(false);
    expect(revealState(undefined, T0).preparing).toBe(false);
    expect(revealState(Number.NaN, T0).preparing).toBe(false);
    expect(revealState(T0 + 5_000, Number.NaN).preparing).toBe(false);
  });

  it("parseRevealAt 只接受合法 ISO 时间", () => {
    expect(parseRevealAt("2026-12-16T08:00:05.000Z")).toBe(T0 + 5_000);
    expect(parseRevealAt(null)).toBeNull();
    expect(parseRevealAt("")).toBeNull();
    expect(parseRevealAt("not-a-time")).toBeNull();
  });
});

describe("冷启动 / 慢网络下的中点估计（不使用 uncertainty 提前揭题）", () => {
  it("唯一 6 秒慢样本：中点估计只等剩余 2 秒，不重等完整 5 秒、也不立即揭题", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    // 题目揭题时刻 = T0+5s；请求在 T0 发出，响应 6 秒后到达，serverNow=T0。
    const revealAt = T0 + REVEAL_DELAY_MS;
    recordRoundTrip(clock, source, T0, 6_000);

    const state = revealState(revealAt, clock.now());
    expect(state.preparing).toBe(true);
    // 中点 = T0+3s，剩余 2s；不是 5s（硬锚定 bug），也不是 0（不确定就提前）。
    expect(state.secondsUntilReveal).toBe(2);
    expect(clock.uncertaintyMs()).toBe(3_000);
  });

  it("唯一 10 秒慢样本：中点已到揭题时刻，立即展示而不是再等 5 秒", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    const revealAt = T0 + REVEAL_DELAY_MS;
    recordRoundTrip(clock, source, T0, 10_000);

    expect(clock.now()).toBe(T0 + 5_000);
    expect(revealState(revealAt, clock.now())).toEqual({
      preparing: false,
      secondsUntilReveal: 0,
    });
    // 不确定度只作诊断，不参与提前判定。
    expect(clock.uncertaintyMs()).toBe(5_000);
  });

  it("大不确定度不会提前揭题：remaining 4s > uncertainty 3s 时仍显示准备期", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    recordRoundTrip(clock, source, T0, 6_000); // uncertainty = 3s
    const revealAt = T0 + 7_000; // 中点估计 T0+3s → 剩余 4s
    const state = revealState(revealAt, clock.now());
    expect(state.preparing).toBe(true);
    expect(state.secondsUntilReveal).toBe(4);
  });

  it("6 秒旧题响应 + 随后快速 health 采样：立即展示且不重等", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    const revealAt = T0 + REVEAL_DELAY_MS;

    // 冷启动慢响应：t=0 发出，t=6000 收到，serverNow=T0。
    recordRoundTrip(clock, source, T0, 6_000);
    expect(revealState(revealAt, clock.now()).preparing).toBe(true);

    // 页面随后主动 health 校准：t=6060 发出，RTT=40ms，响应 serverNow=T0+6100。
    recordRoundTrip(clock, source, T0 + 6_100, 40);
    expect(clock.bestSample()?.rttMs).toBe(40);
    // 真实时间已过揭题时刻：立即展示，不再等 2 秒或完整 5 秒。
    expect(revealState(revealAt, clock.now())).toEqual({
      preparing: false,
      secondsUntilReveal: 0,
    });
  });

  it("单上行长延迟（服务端收到才开题、回包快）：health 校正后等待真实未来时刻", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    // 玩家请求上行 6 秒；服务端在 t=6000 收到后才设置 questionStartedAt=T0+11s。
    // 响应很快生成（serverNow=T0+6000）并在 t=6060 到达（RTT 记为 6060，含上行）。
    const revealAt = T0 + 11_000;
    recordRoundTrip(clock, source, T0 + 6_000, 6_060);
    // 慢样本中点 = T0+6000+3030 = T0+9030 → 剩余 1970ms（会提前约 2 秒）。
    expect(revealState(revealAt, clock.now()).preparing).toBe(true);

    // 健康路径恢复后立即 health 校准：serverNow=T0+6150，RTT=40。
    recordRoundTrip(clock, source, T0 + 6_150, 40);
    const state = revealState(revealAt, clock.now());
    // 等待真实未来时刻（约 4.8 秒），不因慢样本立即揭题、也不提前。
    expect(state.preparing).toBe(true);
    expect(state.secondsUntilReveal).toBe(5);

    // 只推进单调时间到真揭题时刻才揭题。
    source.advanceMono(revealAt - clock.now());
    expect(revealState(revealAt, clock.now())).toEqual({
      preparing: false,
      secondsUntilReveal: 0,
    });
  });

  it("刷新 / 新 clock 实例：只拿到慢响应也按中点估计，不硬锚收到时刻", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    // 刷新时题目已揭题 10 秒，请求仍然很慢（RTT 6s），serverNow = 揭题后 5 秒。
    const revealAt = T0;
    recordRoundTrip(clock, source, T0 + 5_000, 6_000);
    expect(revealState(revealAt, clock.now())).toEqual({
      preparing: false,
      secondsUntilReveal: 0,
    });
  });
});
