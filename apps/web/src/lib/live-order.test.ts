/**
 * 完整视图排序与请求代次的窄测试。
 *
 * 背景：慢网下 SSE 触发的刷新会与轮询 GET 重叠。旧 `LiveRequestGate` 只允许
 * “最新一次读”应用结果，于是一个已经到手的完整当前题视图会被后来的请求作废，
 * 客户端白等下一个 RTT（实测 3 秒单向延迟下揭题整体推迟约 6 秒）。
 *
 * 现在：同一代次的读都允许应用，由 `shouldApplyView` 保证不会回退；
 * 只有权威写入（提交 / 阶段动作）通过 `invalidate()` 提升代次作废在读 GET。
 */
import { describe, expect, it } from "vitest";

import { LiveRequestGate, shouldApplyView, type LiveViewOrder } from "./live-order";

function view(overrides: Partial<LiveViewOrder> = {}): LiveViewOrder {
  const base: LiveViewOrder = {
    roomCode: "123456",
    session: { id: "session-1", sequence: 1, version: 1 },
    serverTime: "2026-11-16T10:00:00.000Z",
    myAnswer: null,
  };
  return { ...base, ...overrides };
}

describe("LiveRequestGate", () => {
  it("同一代次内被新读取代的旧读仍可应用（顺序交给 shouldApplyView）", () => {
    const gate = new LiveRequestGate();
    const first = gate.begin();
    const second = gate.begin();

    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
    // 关键：旧读不是“作废”，只是不再是最新一次读。
    expect(gate.isLive(first)).toBe(true);
    expect(gate.isLive(second)).toBe(true);
  });

  it("权威写入后作废所有在读 GET，写入后的新读正常可用", () => {
    const gate = new LiveRequestGate();
    const inFlight = gate.begin();

    gate.invalidate();
    expect(gate.isLive(inFlight)).toBe(false);

    const afterWrite = gate.begin();
    expect(gate.isLive(afterWrite)).toBe(true);
    expect(gate.isCurrent(afterWrite)).toBe(true);
  });

  it("切换房间 / 代次推进后旧读永久失效", () => {
    const gate = new LiveRequestGate();
    const oldRead = gate.begin();
    gate.advanceGeneration();
    expect(gate.isLive(oldRead)).toBe(false);
    expect(gate.isLive(gate.begin())).toBe(true);
  });
});

describe("shouldApplyView", () => {
  it("首帧总是应用", () => {
    expect(shouldApplyView(null, view())).toBe(true);
  });

  it("同一赛次版本下拒绝更旧的 serverTime，接受更新的", () => {
    const current = view({ serverTime: "2026-11-16T10:00:05.000Z" });
    expect(
      shouldApplyView(current, view({ serverTime: "2026-11-16T10:00:04.000Z" })),
    ).toBe(false);
    expect(
      shouldApplyView(current, view({ serverTime: "2026-11-16T10:00:06.000Z" })),
    ).toBe(true);
  });

  it("阶段版本更高优先，更低拒绝；不同 session id 不覆盖", () => {
    const current = view({ session: { id: "s1", sequence: 1, version: 3 } });
    expect(
      shouldApplyView(current, view({ session: { id: "s1", sequence: 1, version: 4 } })),
    ).toBe(true);
    expect(
      shouldApplyView(current, view({ session: { id: "s1", sequence: 1, version: 2 } })),
    ).toBe(false);
    expect(
      shouldApplyView(current, view({ session: { id: "s2", sequence: 1, version: 4 } })),
    ).toBe(false);
    expect(
      shouldApplyView(current, view({ roomCode: "654321", session: { id: "s1", sequence: 1, version: 4 } })),
    ).toBe(false);
  });

  it("本人提交修订号更新的视图优先", () => {
    const current = view({ myAnswer: { revision: 2 } });
    expect(shouldApplyView(current, view({ myAnswer: { revision: 1 } }))).toBe(false);
    expect(shouldApplyView(current, view({ myAnswer: { revision: 3 } }))).toBe(true);
  });
});
