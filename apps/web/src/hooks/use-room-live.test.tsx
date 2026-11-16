// @vitest-environment jsdom
/**
 * `useRoomLive` 的在读请求时序测试（只 mock 数据层模块，不 mock 真实后端）。
 *
 * 关注三条真实规则：
 * 1. 重叠读：被后一次读“取代”的旧读，只要仍比屏幕上的视图新，就必须应用——
 *    否则慢网下 SSE 与轮询重叠会白等一个 RTT（揭题整体推迟）。
 * 2. 顺序：先到的更新视图不能被后到的旧视图覆盖（交给 `shouldApplyView`）。
 * 3. 权威写入 / 旧失败：写入后作废在读 GET；旧读的 401 / 网络错误不得清空已经
 *    更新成功的视图，也不得改最新读的 loading 状态。
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PlayerLiveView } from "@/lib/api/types";
import { serverClock } from "@/lib/server-clock";

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getPlayerRoom: vi.fn(),
    getHostRoom: vi.fn(),
    subscribeRoom: vi.fn(() => () => undefined),
    health: vi.fn(async () => undefined),
  },
}));

vi.mock("@/lib/api", () => ({ api: mockApi }));

import { useRoomLive } from "./use-room-live";

function playerView(serverTime: string, version = 1): PlayerLiveView {
  return {
    role: "player",
    roomCode: "123456",
    session: {
      id: "session-1",
      sequence: 1,
      version,
      phase: "answering",
      phaseVersion: version,
      questionCount: 1,
      currentIndex: 0,
      lastSettledIndex: -1,
      isLastQuestion: true,
      settings: {
        answerDurationSeconds: 60,
        enableCitySearch: false,
        enablePreciseSearch: false,
      },
      players: [],
      playerCount: 0,
      submissionCount: 0,
      currentQuestion: null,
      questionStartedAt: null,
      deadlineAt: null,
      startedAt: null,
      endedAt: null,
      serverNow: serverTime,
      serverTime,
    },
    me: {
      playerId: "p1",
      nickname: "玩家",
      hasSubmitted: false,
      submittedAt: null,
      submission: null,
    },
    question: null,
    myAnswer: null,
    result: null,
    ranking: null,
  } as unknown as PlayerLiveView;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((resolveFn, rejectFn) => {
    resolve = resolveFn;
    reject = rejectFn;
  });
  return { promise, resolve, reject };
}

describe("useRoomLive 在读请求时序", () => {
  beforeEach(() => {
    serverClock.reset();
    mockApi.getPlayerRoom.mockReset();
    mockApi.getHostRoom.mockReset();
    mockApi.health.mockReset();
    mockApi.health.mockResolvedValue(undefined);
    mockApi.subscribeRoom.mockClear();
  });

  afterEach(() => {
    cleanup();
    serverClock.reset();
    vi.clearAllTimers();
  });

  it("被取代的旧读仍可应用（不因重叠 GET 白等一个 RTT），且不回退到更旧数据", async () => {
    const first = deferred<PlayerLiveView>();
    const second = deferred<PlayerLiveView>();
    mockApi.getPlayerRoom
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderHook(() => useRoomLive("player", "123456"));

    // 挂载时已有一次在读；再发起第二次，模拟 SSE 与轮询重叠。
    let secondRefresh!: Promise<void>;
    await act(async () => {
      secondRefresh = result.current.refresh();
    });
    expect(mockApi.getPlayerRoom).toHaveBeenCalledTimes(2);

    // 旧读先完成且数据比屏幕上的更新：必须应用，而不是被丢弃。
    const older = playerView("2026-11-16T10:00:05.000Z");
    await act(async () => {
      first.resolve(older);
      await Promise.resolve();
    });
    expect(result.current.view?.serverTime).toBe(older.serverTime);

    // 后一次读完成（更新）→ 应用。
    const newer = playerView("2026-11-16T10:00:07.000Z");
    await act(async () => {
      second.resolve(newer);
      await secondRefresh;
    });
    expect(result.current.view?.serverTime).toBe(newer.serverTime);

    // 若旧读此时才到（比屏幕上的旧），必须被 `shouldApplyView` 拒绝，不回退。
    const stale = playerView("2026-11-16T10:00:04.000Z");
    await act(async () => {
      first.resolve(stale);
      await Promise.resolve();
    });
    expect(result.current.view?.serverTime).toBe(newer.serverTime);
  });

  it("权威写入作废在读 GET，旧读完成后不得覆盖写入结果", async () => {
    const inFlight = deferred<PlayerLiveView>();
    mockApi.getPlayerRoom.mockReturnValueOnce(inFlight.promise);

    const { result } = renderHook(() => useRoomLive("player", "123456"));

    const written = playerView("2026-11-16T10:00:09.000Z");
    await act(async () => {
      result.current.applyServerView(written);
    });
    expect(result.current.view?.serverTime).toBe(written.serverTime);

    // 写入前发出的 GET 现在才回来（数据更旧）：不得覆盖写入结果。
    await act(async () => {
      inFlight.resolve(playerView("2026-11-16T10:00:03.000Z"));
      await Promise.resolve();
    });
    expect(result.current.view?.serverTime).toBe(written.serverTime);
  });

  it("旧读失败不清空更新成功的视图，也不改最新读的 loading", async () => {
    const first = deferred<PlayerLiveView>();
    const second = deferred<PlayerLiveView>();
    mockApi.getPlayerRoom
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderHook(() => useRoomLive("player", "123456"));

    let secondRefresh!: Promise<void>;
    await act(async () => {
      secondRefresh = result.current.refresh();
    });

    const fresh = playerView("2026-11-16T10:00:08.000Z");
    await act(async () => {
      second.resolve(fresh);
      await secondRefresh;
    });
    expect(result.current.view?.serverTime).toBe(fresh.serverTime);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);

    // 旧读此时才失败（401 / 网络）：不能清空已成功的视图。
    const unauthorized = Object.assign(new Error("登录已失效"), {
      status: 401,
      code: "admin_required",
      name: "ApiError",
    });
    await act(async () => {
      first.reject(unauthorized);
      await Promise.resolve();
    });

    expect(result.current.view?.serverTime).toBe(fresh.serverTime);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });
});
