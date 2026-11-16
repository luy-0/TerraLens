/**
 * 服务端时钟校准（统一揭题 / 倒计时的唯一时间源）。
 *
 * 手机与大屏的 `Date.now()` 可能快或慢几十秒，直接用本地时间比较服务端下发的
 * `questionStartedAt` / `deadlineAt` 会让不同屏幕在不同时刻揭题、不同时结束。
 *
 * 采样：HTTP 边界记录请求发出的单调时刻 `sentMono` 与收到响应的单调时刻
 * `receivedMono`；响应中的 `serverNow` 生成于两者之间。假设往返对称，则收到响应时
 * 服务端时间为 `serverNow + rtt/2`，估计误差上界为 `±rtt/2`（记为 uncertainty）。
 * 客户端还可用轻量 `/api/health`（只含 serverNow）主动重采样，冷启动时以最小负载
 * 尽快拿到低 RTT 样本。
 *
 * 选择：保留最近若干样本，选择 uncertainty 最小（RTT 最小）的一条；RTT 接近时取
 * 更新的样本以跟踪时钟漂移。**高 RTT 样本不会被丢弃**：冷启动 / 弱网下它是唯一
 * 可用信息，丢弃会退化为“把旧 serverNow 锚到收到时刻”，从而让晚到的响应重新等满
 * 整段准备期。高 RTT 样本自带较大 uncertainty，但 uncertainty **只作诊断**：
 * 揭题策略不会因“不确定”而提前（见 `lib/question-reveal.ts`）。
 *
 * 推进：锚定后一律用单调时间（`performance.now`）推进，本地 `Date.now()` 被系统
 * 校时跳变也不会让倒计时倒退或跳跃。
 *
 * 限制：单次往返无法消除网络上下行不对称误差；真实服务端时间落在
 * `[serverNow, serverNow + rtt]` 内，任何估计都有 `rtt/2` 量级的不确定性。因此：
 * - 揭题只用最佳中点估计与绝对时刻比较；uncertainty 不参与判定，不会因“不确定”
 *   主动提前，也不会因“迟到的响应”重新等待完整 5 秒；
 * - 中点估计本身仍可能有 `rtt/2` 量级误差（可能提前或滞后），文档不承诺绝对同步；
 * - 截止时间仍由服务端裁决，客户端倒计时只作提示，超时提交由服务端 409 拒绝。
 */

export interface ClockNowSource {
  /** 单调时间，用于推进锚点，不受系统墙上时钟调整影响。 */
  mono(): number;
  /** 本地墙上时间，仅在没有任何服务端样本时兜底。 */
  wall(): number;
}

export interface ServerClockSample {
  /** 响应中的 serverNow（毫秒）。 */
  serverNowMs: number;
  /** 该响应的往返时延（毫秒）。 */
  rttMs: number;
  sentMonoMs: number;
  receivedMonoMs: number;
}

export interface ServerTimeEstimate {
  /** 当前估计的服务端时间（往返中点）。 */
  nowMs: number;
  /** 估计误差上界（rtt/2）：越大越不确定。 */
  uncertaintyMs: number;
  /** 是否已收到至少一个 HTTP 往返样本。 */
  calibrated: boolean;
}

/** 只保留最近这些样本，避免长会话里旧样本无限堆积。 */
const MAX_SAMPLES = 8;
/** 认为“足够准”的误差上界：冷启动会以更快节奏重采样直到满足。 */
export const LOW_UNCERTAINTY_MS = 300;
/** 两个样本 RTT 差异小于该值视为同等可靠，取更新的那个。 */
const RTT_TIE_MS = 1;

export function monotonicNow(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

const defaultSource: ClockNowSource = {
  mono: monotonicNow,
  wall: () => Date.now(),
};

export class ServerClock {
  private samples: ServerClockSample[] = [];
  private readonly source: ClockNowSource;

  constructor(source: ClockNowSource = defaultSource) {
    this.source = source;
  }

  /**
   * 记录一次 HTTP 往返样本。任意（有限、非负）RTT 都会被接受：
   * 冷启动 / 弱网下高 RTT 样本仍比“本地墙上时钟”或“把旧 serverNow 锚到收到时刻”可靠。
   */
  record(
    serverNowMs: number,
    sentMonoMs: number,
    receivedMonoMs: number,
  ): boolean {
    if (!Number.isFinite(serverNowMs)) return false;
    if (!Number.isFinite(sentMonoMs) || !Number.isFinite(receivedMonoMs)) {
      return false;
    }
    const rttMs = Math.abs(receivedMonoMs - sentMonoMs);
    if (!Number.isFinite(rttMs)) return false;
    this.samples.push({ serverNowMs, rttMs, sentMonoMs, receivedMonoMs });
    if (this.samples.length > MAX_SAMPLES) this.samples.shift();
    return true;
  }

  /**
   * 当前最佳样本：RTT 最小；RTT 相等时取更新的样本。
   * 旧的低 RTT 样本会在 `MAX_SAMPLES` 次采样后被轮换掉，从而跟随慢漂移。
   */
  bestSample(): ServerClockSample | null {
    let best: ServerClockSample | null = null;
    for (const sample of this.samples) {
      if (!best || sample.rttMs < best.rttMs - RTT_TIE_MS) {
        best = sample;
      } else if (
        Math.abs(sample.rttMs - best.rttMs) <= RTT_TIE_MS &&
        sample.receivedMonoMs > best.receivedMonoMs
      ) {
        best = sample;
      }
    }
    return best;
  }

  /** 当前服务端时间估计 + 不确定度。 */
  nowEstimate(): ServerTimeEstimate {
    const sample = this.bestSample();
    if (!sample) {
      return {
        nowMs: this.source.wall(),
        uncertaintyMs: 0,
        calibrated: false,
      };
    }
    // serverNow 生成于往返中点；收到响应时服务端已再前进 RTT/2。
    const serverAtReceiveMs = sample.serverNowMs + sample.rttMs / 2;
    return {
      nowMs: serverAtReceiveMs + (this.source.mono() - sample.receivedMonoMs),
      uncertaintyMs: sample.rttMs / 2,
      calibrated: true,
    };
  }

  /** 当前估计的服务端时间（毫秒）。 */
  now(): number {
    return this.nowEstimate().nowMs;
  }

  /** 当前估计误差上界（毫秒）。 */
  uncertaintyMs(): number {
    return this.nowEstimate().uncertaintyMs;
  }

  /** 是否已有真实 HTTP 往返样本。 */
  calibrated(): boolean {
    return this.bestSample() !== null;
  }

  /** 估计偏移量（服务端 - 本地墙上时间），用于诊断。 */
  offsetMs(): number {
    return this.now() - this.source.wall();
  }

  reset(): void {
    this.samples = [];
  }
}

export const serverClock = new ServerClock();

function readServerNow(body: unknown): number | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const nested =
    record.session && typeof record.session === "object"
      ? (record.session as Record<string, unknown>)
      : null;
  const raw = record.serverNow ?? nested?.serverNow;
  if (typeof raw !== "string") return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * HTTP 边界：从响应体（顶层 `serverNow` 或 `session.serverNow`）记录校准样本。
 */
export function observeServerTime(
  body: unknown,
  sentMonoMs: number,
  receivedMonoMs: number,
): boolean {
  const serverNowMs = readServerNow(body);
  if (serverNowMs === null) return false;
  return serverClock.record(serverNowMs, sentMonoMs, receivedMonoMs);
}
