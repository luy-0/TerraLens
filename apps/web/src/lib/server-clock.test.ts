import { describe, expect, it } from "vitest";

import { observeServerTime, ServerClock, serverClock, type ClockNowSource } from "./server-clock";

const SERVER_NOW = Date.UTC(2026, 11, 16, 8, 0, 0);

function createSource(): ClockNowSource & {
  advanceMono(ms: number): void;
  jumpWall(ms: number): void;
} {
  let mono = 0;
  let wall = SERVER_NOW + 45_000; // 本地时钟故意偏快 45 秒
  return {
    mono: () => mono,
    wall: () => wall,
    advanceMono: (ms) => {
      mono += ms;
      wall += ms;
    },
    jumpWall: (ms) => {
      // 只跳本地墙上时钟（系统校时）；单调时间不受影响。
      wall += ms;
    },
  };
}

describe("ServerClock 采样与中点估计", () => {
  it("用往返中点锚定服务端时间，并按单调时间推进", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    // 请求发出于 mono=0，响应收到于 mono=120：RTT=120，中点 60。
    expect(clock.record(SERVER_NOW, 0, 120)).toBe(true);
    source.advanceMono(120);
    expect(clock.now()).toBe(SERVER_NOW + 60);
    expect(clock.uncertaintyMs()).toBe(60);

    source.advanceMono(2_500);
    expect(clock.now()).toBe(SERVER_NOW + 60 + 2_500);
  });

  it("本地时钟偏差与跳变不影响已校准的时间", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    clock.record(SERVER_NOW, 0, 40);
    source.advanceMono(40);
    const before = clock.now();

    source.jumpWall(120_000);
    expect(clock.now()).toBe(before);
    source.jumpWall(-240_000);
    expect(clock.now()).toBe(before);
    // 本地墙上时间与估计值相差很大也不影响判定。
    expect(Math.abs(clock.offsetMs())).toBeGreaterThan(30_000);
  });

  it("唯一初始 6 秒 / 10 秒高 RTT 样本会被接受，不做硬锚定", () => {
    const six = new ServerClock(createSource());
    expect(six.record(SERVER_NOW, 0, 6_000)).toBe(true);
    six.nowEstimate(); // 确保不会因高 RTT 被丢弃
    expect(six.calibrated()).toBe(true);
    expect(six.uncertaintyMs()).toBe(3_000);

    const ten = new ServerClock(createSource());
    expect(ten.record(SERVER_NOW, 0, 10_000)).toBe(true);
    expect(ten.calibrated()).toBe(true);
    expect(ten.uncertaintyMs()).toBe(5_000);
  });

  it("旧 6 秒响应按中点估计，不会把旧 serverNow 锚到收到时刻", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    // 请求在 t=0 发出，响应在 t=6000 收到；serverNow 生成于 t=0。
    clock.record(SERVER_NOW, 0, 6_000);
    source.advanceMono(6_000);
    // 中点估计：serverNow + 3 秒；而不是 serverNow + 6 秒。
    expect(clock.now()).toBe(SERVER_NOW + 3_000);
    // 没有任何 fallback 会把旧 serverNow 当作“收到时刻”。
    expect(clock.now()).not.toBe(SERVER_NOW);
  });

  it("随后的快速 health 样本立即替换慢样本锚点", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    clock.record(SERVER_NOW, 0, 6_000); // 冷启动慢样本
    source.advanceMono(6_000);
    expect(clock.uncertaintyMs()).toBe(3_000);

    // health 校准：t=6060 发出，t=6100 收到，服务端时间 = 6100。
    clock.record(SERVER_NOW + 6_100, 6_060, 6_100);
    source.advanceMono(100);
    expect(clock.bestSample()?.rttMs).toBe(40);
    expect(clock.uncertaintyMs()).toBe(20);
    // 推进到收到响应的时刻后：中点估计 = serverNow + rtt/2 = +6120。
    expect(clock.now()).toBe(SERVER_NOW + 6_100 + 20);
  });

  it("RTT 相同取更新的样本，旧样本会随窗口轮换", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    clock.record(SERVER_NOW, 0, 100);
    source.advanceMono(100);
    clock.record(SERVER_NOW + 5_000, 5_000, 5_100);
    source.advanceMono(5_100);
    expect(clock.bestSample()?.receivedMonoMs).toBe(5_100);
    // 采样窗口只保留最近 8 条；写满后最旧的慢样本被淘汰。
    for (let index = 0; index < 8; index += 1) {
      const start = source.mono();
      source.advanceMono(50);
      clock.record(SERVER_NOW + 10_000 + index * 100, start, source.mono());
      source.advanceMono(50);
    }
    expect(clock.bestSample()?.rttMs).toBe(50);
    expect(clock.uncertaintyMs()).toBe(25);
  });

  it("没有校准样本时退回本地墙上时钟，并标记未校准", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    const estimate = clock.nowEstimate();
    expect(estimate.calibrated).toBe(false);
    expect(estimate.uncertaintyMs).toBe(0);
    expect(estimate.nowMs).toBe(source.wall());
    expect(clock.calibrated()).toBe(false);

    // 新实例（刷新 / 冷启动）不会继承旧锚点。
    const refreshed = new ServerClock(source);
    refreshed.record(SERVER_NOW, 100, 140);
    expect(refreshed.calibrated()).toBe(true);
    expect(clock.calibrated()).toBe(false);
  });

  it("忽略无效输入，reset 清空样本", () => {
    const source = createSource();
    const clock = new ServerClock(source);
    expect(clock.record(Number.NaN, 0, 10)).toBe(false);
    expect(clock.record(SERVER_NOW, Number.NaN, 10)).toBe(false);
    expect(clock.record(SERVER_NOW, 0, Number.NaN)).toBe(false);

    clock.record(SERVER_NOW, 0, 20);
    expect(clock.calibrated()).toBe(true);
    clock.reset();
    expect(clock.calibrated()).toBe(false);
    expect(clock.now()).toBe(source.wall());
  });
});

describe("observeServerTime", () => {
  it("识别顶层 serverNow 并记录样本，忽略没有 serverNow 的响应", () => {
    serverClock.reset();
    expect(
      observeServerTime({ status: "ok" }, 0, 50),
    ).toBe(false);
    expect(serverClock.calibrated()).toBe(false);

    const received = 50;
    expect(
      observeServerTime(
        { status: "ok", serverNow: new Date(SERVER_NOW).toISOString() },
        0,
        received,
      ),
    ).toBe(true);
    expect(serverClock.calibrated()).toBe(true);
    expect(serverClock.bestSample()?.rttMs).toBe(50);
    serverClock.reset();
  });

  it("识别嵌套 session.serverNow（提交 / 会话视图）", () => {
    serverClock.reset();
    expect(
      observeServerTime(
        {
          session: { serverNow: new Date(SERVER_NOW + 1_000).toISOString() },
          submission: { revision: 1 },
        },
        0,
        80,
      ),
    ).toBe(true);
    expect(serverClock.bestSample()?.serverNowMs).toBe(SERVER_NOW + 1_000);
    serverClock.reset();
  });
});
