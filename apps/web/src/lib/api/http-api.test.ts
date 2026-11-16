// @vitest-environment jsdom
/**
 * HTTP 采样边界窄测试（只 mock `fetch` 与单调时钟，不 mock 后端服务）。
 *
 * 规则：`serverClock` 的 `receivedMonoMs` 必须是**完整 body 读完**之后的时刻。
 * `fetch` 只 resolve 到响应头；慢网下 body 还要再传一段。若用响应头时刻采样，
 * 服务端时间会被估晚一个 body 传输时长，揭题 / 倒计时整体滞后，而且与
 * `/api/health`（同样是完整 body）不在同一边界上。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { clock } = vi.hoisted(() => ({ clock: { now: 0 } }));

vi.mock("@/lib/server-clock", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server-clock")>();
  return { ...actual, monotonicNow: () => clock.now };
});

import { api } from ".";
import { serverClock } from "@/lib/server-clock";

function jsonResponse(
  status: number,
  body: unknown,
  onText?: (resolve: (text: string) => void) => void,
): Response {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () =>
      new Promise<string>((resolve) => {
        if (onText) onText(resolve);
        else resolve(text);
      }),
  } as unknown as Response;
}

describe("HTTP 采样边界", () => {
  beforeEach(() => {
    serverClock.reset();
    clock.now = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    serverClock.reset();
  });

  it("receivedMonoMs 在完整 body 读完后记录，而不是响应头到达时", async () => {
    let resolveHeaders!: (response: Response) => void;
    let resolveText!: (text: string) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveHeaders = resolve;
          }),
      ),
    );

    clock.now = 100; // 请求发出
    const pending = api.calibrateServerClock();

    // 响应头在 200ms 到达，body 还没读完：此时不应产生时间样本。
    clock.now = 200;
    resolveHeaders(
      jsonResponse(200, { status: "ok", serverNow: "2026-11-16T10:00:00.000Z" }, (resolve) => {
        resolveText = resolve;
      }),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(serverClock.bestSample()).toBeNull();

    // body 在 900ms 读完：样本 RTT 必须覆盖到 body 完成，而不是 100ms。
    clock.now = 900;
    resolveText(JSON.stringify({ status: "ok", serverNow: "2026-11-16T10:00:00.000Z" }));
    await pending;

    const sample = serverClock.bestSample();
    expect(sample).not.toBeNull();
    expect(sample!.rttMs).toBe(800);
  });

  it("204 没有 body / 时间样本：不读 body、不记录样本", async () => {
    const text = vi.fn(() => Promise.resolve(""));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 204, text }) as unknown as Response),
    );

    clock.now = 50;
    await api.deleteQuestion("123456", "question-1");

    expect(text).not.toHaveBeenCalled();
    expect(serverClock.bestSample()).toBeNull();
  });

  it("health 与 session 使用同一完成边界：都按完整 body 记录样本", async () => {
    const bodies = [
      { status: "ok", serverNow: "2026-11-16T10:00:00.000Z" },
      {
        role: "admin",
        phase: "waiting",
        serverNow: "2026-11-16T10:00:10.000Z",
      },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(200, bodies.shift())),
    );

    clock.now = 1_000;
    await api.calibrateServerClock();
    const first = serverClock.bestSample();
    expect(first?.rttMs).toBe(0);

    clock.now = 2_500;
    await api.startSession("123456", "missing-summary", 1).catch(() => undefined);
    // 上面这次调用会拿到第二个 body（没有 session），样本仍按完整 body 记录。
    const samples = serverClock.bestSample();
    expect(samples?.receivedMonoMs).toBe(2_500);
  });
});
