/**
 * 统一揭题真实浏览器回归。
 *
 * 合规说明（重要）：
 * - 不使用 `route.fulfill` / `page.route` 伪造任何响应，不使用 localStorage /
 *   sessionStorage 注入业务状态，不 mock 后端。
 * - 网络延迟只用 Chromium CDP 内核级网络模拟，请求仍真实发往生产 Node
 *   （`/api/...`），响应来自真实服务端：
 *   - `Network.emulateNetworkConditions`：整条链路统一延迟（全慢场景）。
 *   - `Network.emulateNetworkConditionsByRule`：按 URL 规则给不同请求不同延迟
 *     （同一“慢网玩家”里 `/api/health` 保持低延迟，其余请求仍 3 秒）。
 * - 本地时钟偏差使用 `context.addInitScript` 给 `Date.now()` 加固定偏移，模拟
 *   “手机系统时间慢/快几十秒”的真实设备，不改变任何服务端数据。
 *
 * 测量口径（严格按真实 DTO，不猜字段）：
 * - 页面内包装 `window.fetch`：对 `GET /api/rooms/:code/session`，**先 await
 *   `response.clone().json()` 成功拿到完整 body**，再取
 *   `performance.timeOrigin + performance.now()` 作为“完整视图到达时刻”。
 *   响应头 / headers 时间、clone 前的时刻都不算。
 * - 候选 body 记录 `phase` / `currentQuestion.id` / `questionStartedAt`；测试用
 *   服务端下发的目标（本题 id + 本题揭题时刻）挑**首条**匹配的 answering 视图。
 * - “题干可见”由页面内记录器捕获（揭题后才挂载的题目图片元素），同样是真实
 *   时间轴，不受被改写的 `Date.now()` 影响。
 * - 断言分两种口径，测试名称里明确区分：
 *   - 正常网络 / 分 URL 规则链路（`/api/health` 低延迟）：显示时刻相对
 *     `max(首个完整视图到达, 揭题时刻)` 的预算严格 < 1000ms。
 *   - 全慢非对称链路（该玩家全部请求统一 3 秒）：产品保持“中点估计 + 主动
 *     health”，不因 uncertainty 提前，因此迟展示只是首次可见瞬间所选样本
 *     `rtt/2` + 渲染预算量级；**不宣称严格 < 1000ms 同步**，只断言落在该上界内。
 *
 * 覆盖（两个 test 复用同一流程）：准备期隐藏图片/题干/地图、到时统一出现、
 * 揭题前提交被服务端拒绝、刷新 / 晚进入不重新等 5 秒、本地时钟偏差 +
 * 网络延迟下仍按绝对时刻揭题。
 */
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import {
  addQuestionViaUI,
  clickMap,
  GPS_ANSWER,
  GPS_IMAGE,
  joinAsPlayer,
  submitFirstAnswer,
  waitForMap,
} from './utils';

const DESCRIPTION = '统一揭题浏览器题干：只为验证准备期隐藏';
const LOCATION = '揭题测试地点';
/** 完整视图到手后，UI 必须在这个预算内揭题（不足一个 RTT 的重等）。 */
const DISPLAY_BUDGET_MS = 1_000;
/** 慢网玩家链路延迟：全慢场景 / 分 URL 规则里非 health 请求的延迟。 */
const SLOW_LINK_LATENCY_MS = 3_000;
/** 快网玩家链路延迟（整条链路统一）。 */
const FAST_LINK_LATENCY_MS = 300;
/**
 * 全慢非对称链路下，除 `rtt/2` 固有限幅外额外允许的渲染 / 主线程 / 轮询预算。
 * 只用于“慢端迟展示”的上界，不用于正常网络下的严格预算。
 */
const SLOW_RENDER_BUDGET_MS = 500;
/** 中点估计允许落在服务端揭题时刻之前的容差（rtt/2 量级，保留原口径）。 */
const MIDPOINT_TOLERANCE_MS = 700;
/** 分 URL 规则下 `/api/health` 的 RTT 上界（证明规则命中，不靠跳过）。 */
const HEALTH_RULE_MAX_RTT_MS = 500;
/** 慢链路非 health 请求的 RTT 下界（证明其余请求仍在 3 秒慢链路）。 */
const SLOW_RULE_MIN_RTT_MS = 1_000;
/**
 * 配置 3 秒慢链路时，真实完整 body RTT 的合理下界：低于此值说明慢链路实际没
 * 作用在该请求上（“规则空操作”），而不是规则生效后的正常抖动。
 */
const SLOW_LINK_MIN_RTT_MS = 2_500;

/**
 * 纯 RTT 分布（只含时钟口径：样本数、最小 / 中位 / 最大与逐条 RTT 毫秒值）。
 * 不含任何业务 body、昵称或管理 Key，可直接打进日志 / 附件。
 */
function rttDistribution(rtts: number[]): {
  count: number;
  minMs: number | null;
  medianMs: number | null;
  maxMs: number | null;
  rttsMs: number[];
} {
  const round = (value: number) => Math.round(value * 10) / 10;
  const sorted = [...rtts].sort((a, b) => a - b);
  if (sorted.length === 0) {
    return { count: 0, minMs: null, medianMs: null, maxMs: null, rttsMs: [] };
  }
  return {
    count: sorted.length,
    minMs: round(sorted[0]!),
    medianMs: round(sorted[Math.floor((sorted.length - 1) / 2)]!),
    maxMs: round(sorted[sorted.length - 1]!),
    rttsMs: sorted.map(round),
  };
}

/** 给某个 player context 加整条链路的 Chromium CDP 网络延迟（真实请求，不 mock）。 */
async function emulateLatency(
  context: BrowserContext,
  page: Page,
  latencyMs: number,
): Promise<void> {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: latencyMs,
    downloadThroughput: 2_000_000,
    uploadThroughput: 1_000_000,
    connectionType: 'cellular3g',
  });
}

/**
 * 按 URL 规则模拟网络：匹配 `fastUrlPattern` 的请求保持低延迟，其余请求统一
 * `slowLatencyMs`。用 Chromium CDP `Network.emulateNetworkConditionsByRule`
 * （`urlPattern` 为空表示全局兜底规则），请求仍真实发往生产 Node，不拦截、
 * 不伪造响应。
 */
async function emulateLatencyByUrlRule(
  context: BrowserContext,
  page: Page,
  options: { fastUrlPattern: string; slowLatencyMs: number },
): Promise<void> {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  const result = await cdp.send('Network.emulateNetworkConditionsByRule', {
    matchedNetworkConditions: [
      {
        // 同一慢网链路里的实时时钟校准请求：保持低延迟、不限速。
        urlPattern: options.fastUrlPattern,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      },
      {
        // 空 urlPattern = 全局兜底，命中其余全部请求（session / SSE / 静态资源）。
        // 规则按顺序匹配，先命中者生效。
        urlPattern: '',
        latency: options.slowLatencyMs,
        downloadThroughput: 2_000_000,
        uploadThroughput: 1_000_000,
        connectionType: 'cellular3g',
      },
    ],
  });
  if (result.ruleIds.length !== 2) {
    throw new Error(
      `CDP Network.emulateNetworkConditionsByRule 未返回两条规则 id：${JSON.stringify(result)}`,
    );
  }
}

/**
 * 模拟设备本地时钟偏差（系统时间不准），不改服务端、不写存储。
 * 统一揭题必须使用校准后的服务端时间，因此偏差不应导致提前或推迟揭题。
 */
async function skewLocalClock(
  context: BrowserContext,
  offsetMs: number,
): Promise<void> {
  await context.addInitScript((skew) => {
    const originalNow = Date.now.bind(Date);
    Date.now = () => originalNow() + skew;
  }, offsetMs);
}

interface SessionBodyMark {
  /** 完整 body（`response.clone().json()`）解析成功的真实时刻。 */
  receivedRealMs: number;
  /** 该请求发出的真实时刻（用于诊断上行 / 下行不对称）。 */
  sentRealMs: number;
  phase: string | null;
  questionId: string | null;
  questionStartedAt: string | null;
  serverNow: string | null;
}

/**
 * 纯时钟诊断样本（只读）：任何 `/api/` 响应只要 JSON 里有 `serverNow` 就记一条。
 * 只保留路径、请求发出的真实时刻、完整 `clone().json()` 完成的真实时刻与
 * 原始 `serverNow` 字符串；**不记录任何业务 body、昵称或管理 Key**。
 */
interface ClockOnlySample {
  path: string;
  sentRealMs: number;
  receivedRealMs: number;
  serverNow: string;
}

/** 首次题干可见时，按生产 `ServerClock` 算法重建的样本选择与时点估计。 */
interface RevealClockSnapshot {
  /** 快照时点（首次题干可见的真实时刻）。 */
  atRealMs: number;
  /** 参与重建的样本数（最多 8，与生产 MAX_SAMPLES 一致）。 */
  sampleCount: number;
  /** 该页面累计记录的纯时钟样本总数。 */
  totalSampleCount: number;
  best: {
    path: string;
    serverNowMs: number;
    rttMs: number;
    sentRealMs: number;
    receivedRealMs: number;
  } | null;
  /** 该时点的服务端时间估计（serverNow + rtt/2 + 之后单调推进量）。 */
  estimatedServerNowMs: number | null;
  /** 该时点的误差上界（rtt/2，仅诊断）。 */
  uncertaintyMs: number | null;
}

/**
 * 页面内记录：完整会话 DTO 到达时刻 + 首次题干可见时刻。
 *
 * - 只认 `GET /api/rooms/:code/session`（排除 `/results`）的**完整 body**；
 *   时间戳在 `clone().json()` 解析成功之后取。
 * - 题干可见用揭题后才挂载的题目图片元素判定；地点简介仅在结果阶段展示，
 *   不能拿简介文本当揭题判定条件。
 */
async function installRevealRecorder(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const state: {
      visibleRealMs: number | null;
      sessions: SessionBodyMark[];
      clockSamples: ClockOnlySample[];
      revealClock: RevealClockSnapshot | null;
    } = {
      visibleRealMs: null,
      sessions: [],
      clockSamples: [],
      revealClock: null,
    };
    Object.defineProperty(window, '__tlReveal', {
      value: state,
      configurable: true,
    });
    const originalFetch = window.fetch.bind(window);
    // 与 `apps/web/src/lib/server-clock.ts` 的 readServerNow 相同口径：
    // 顶层 `serverNow` 或 `session.serverNow`。
    const readRawServerNow = (body: unknown): string | null => {
      if (!body || typeof body !== 'object') return null;
      const record = body as Record<string, unknown>;
      const nested =
        record.session && typeof record.session === 'object'
          ? (record.session as Record<string, unknown>)
          : null;
      const raw = record.serverNow ?? nested?.serverNow;
      return typeof raw === 'string' ? raw : null;
    };
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const sentRealMs = performance.timeOrigin + performance.now();
      const response = await originalFetch(input, init);
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const pathname = new URL(url, location.href).pathname;
      const method = (
        init?.method ??
        (typeof input === 'object' && 'method' in input
          ? (input as Request).method
          : 'GET')
      ).toUpperCase();
      // 只读诊断：包裹全部真实 `/api/` 请求，不 mock、不重放。静态资源 / 瓦片
      // 直接跳过，避免把二进制当 JSON 读。
      if (!pathname.startsWith('/api/')) return response;
      try {
        // 必须等完整 body 解析成功；时间戳在 clone().json() 完成之后取
        // （不从 headers 取时间）。
        const body = (await response.clone().json()) as {
          phase?: string;
          questionStartedAt?: string | null;
          serverNow?: string;
          currentQuestion?: { id?: string } | null;
        };
        const receivedRealMs = performance.timeOrigin + performance.now();
        // 纯时钟样本：只留 path / 发出时刻 / 完整 body 完成时刻 / serverNow，
        // 不含业务 body 与任何凭据（Key 只在请求头，不会被读到）。
        const rawServerNow = readRawServerNow(body);
        if (rawServerNow !== null) {
          state.clockSamples.push({
            path: pathname,
            sentRealMs,
            receivedRealMs,
            serverNow: rawServerNow,
          });
        }
        if (
          method === 'GET' &&
          /\/api\/rooms\/[^/]+\/session$/.test(pathname)
        ) {
          state.sessions.push({
            receivedRealMs,
            sentRealMs,
            phase: body.phase ?? null,
            questionId: body.currentQuestion?.id ?? null,
            questionStartedAt: body.questionStartedAt ?? null,
            serverNow: body.serverNow ?? null,
          });
        }
      } catch {
        // 忽略：204 / 非 JSON / 流被取消，都不是可用的完整视图。
      }
      return response;
    };
    /**
     * 按生产 `ServerClock.bestSample()` / `nowEstimate()` 的同一算法重建：
     * 最近 8 个已完成样本中 RTT 最小，RTT 相差 <= 1ms 视为并列取更新的，
     * 服务端时间 = serverNow + rtt/2 + 自收到以来的单调推进量。
     * 纯只读重建，不影响页面校准。
     */
    const reconstructClockAt = (atRealMs: number): RevealClockSnapshot => {
      const recent = state.clockSamples.slice(-8);
      let best: ClockOnlySample | null = null;
      let bestRttMs = Number.POSITIVE_INFINITY;
      for (const sample of recent) {
        const rttMs = Math.abs(sample.receivedRealMs - sample.sentRealMs);
        if (best === null || rttMs < bestRttMs - 1) {
          best = sample;
          bestRttMs = rttMs;
        } else if (
          Math.abs(rttMs - bestRttMs) <= 1 &&
          sample.receivedRealMs > best.receivedRealMs
        ) {
          best = sample;
          bestRttMs = rttMs;
        }
      }
      const base = {
        atRealMs,
        sampleCount: recent.length,
        totalSampleCount: state.clockSamples.length,
      };
      if (best === null) {
        return {
          ...base,
          best: null,
          estimatedServerNowMs: null,
          uncertaintyMs: null,
        };
      }
      const picked = best as ClockOnlySample;
      const rttMs = Math.abs(picked.receivedRealMs - picked.sentRealMs);
      const serverNowMs = Date.parse(picked.serverNow);
      return {
        ...base,
        best: {
          path: picked.path,
          serverNowMs,
          rttMs,
          sentRealMs: picked.sentRealMs,
          receivedRealMs: picked.receivedRealMs,
        },
        estimatedServerNowMs: Number.isFinite(serverNowMs)
          ? serverNowMs + rttMs / 2 + (atRealMs - picked.receivedRealMs)
          : null,
        uncertaintyMs: rttMs / 2,
      };
    };
    // 用 MutationObserver（而不是 setInterval）：后台页面会把定时器节流到
    // ~1 秒，会把“揭题”测晚一整个节流周期；DOM 变更回调不受该节流影响。
    const recordVisible = () => {
      if (state.visibleRealMs !== null) return;
      // 揭题后才挂载的题目图片元素；主持管理页开赛前只有题目列表（alt 是地点名），
      // 不会误判。
      if (!document.querySelector('img[alt*="题图片"]')) return;
      state.visibleRealMs = performance.timeOrigin + performance.now();
      // 证据必须冻结在“首次可见”这一时点，而不是事后再取。
      state.revealClock = reconstructClockAt(state.visibleRealMs);
      observer.disconnect();
    };
    const observer = new MutationObserver(recordVisible);
    observer.observe(document, { childList: true, subtree: true });
    recordVisible();
    window.addEventListener('pagehide', () => observer.disconnect());
  });
}

async function firstVisibleRealMs(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const state = (
      window as unknown as { __tlReveal?: { visibleRealMs: number | null } }
    ).__tlReveal;
    return state?.visibleRealMs ?? null;
  });
}

/** 读取该页面全部纯时钟样本 + 首次可见时点冻结的时钟重建结果。 */
async function clockDiagnostics(page: Page): Promise<{
  samples: ClockOnlySample[];
  revealClock: RevealClockSnapshot | null;
}> {
  return page.evaluate(() => {
    const state = (
      window as unknown as {
        __tlReveal?: {
          clockSamples?: ClockOnlySample[];
          revealClock?: RevealClockSnapshot | null;
        };
      }
    ).__tlReveal;
    return {
      samples: state?.clockSamples ?? [],
      revealClock: state?.revealClock ?? null,
    };
  });
}

async function sessionBodyMarks(page: Page): Promise<SessionBodyMark[]> {
  return page.evaluate(() => {
    const state = (
      window as unknown as { __tlReveal?: { sessions?: SessionBodyMark[] } }
    ).__tlReveal;
    return state?.sessions ?? [];
  });
}

async function waitForFirstVisible(page: Page, timeoutMs: number): Promise<void> {
  await expect
    .poll(() => firstVisibleRealMs(page), {
      timeout: timeoutMs,
      intervals: [50, 100, 250],
    })
    .not.toBeNull();
}

/** 加入进行中的赛次：与等待阶段加入不同，加入后直接进入当前题目视图。 */
async function joinInProgress(
  page: Page,
  code: string,
  nickname: string,
): Promise<void> {
  await page.goto(`/join/${code}`);
  await page.getByLabel('昵称').fill(nickname);
  await page.getByRole('button', { name: '加入房间' }).click();
  await page.waitForURL(new RegExp(`/room/${code}$`));
}

async function expectPrepHiddenContent(page: Page): Promise<void> {
  await expect(page.getByTestId('question-prep').first()).toBeVisible({
    timeout: 10_000,
  });
  // 题干、图片、地图在准备期都不得出现。
  await expect(page.getByText(DESCRIPTION)).toHaveCount(0);
  await expect(page.locator('img[alt*="题图片"]')).toHaveCount(0);
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);
}

async function expectRevealed(page: Page): Promise<void> {
  await expect(
    page.locator('img[alt*="题图片"]').first(),
  ).toBeVisible({ timeout: 20_000 });
  // 地点简介在准备 / 答题阶段都不可见，只有结果阶段才展示。
  await expect(page.getByText(DESCRIPTION)).toHaveCount(0);
  await expect(page.getByTestId('question-prep')).toHaveCount(0);
}

/** 两个 test 的差异只在这里：慢端链路模拟方式与慢端展示预算口径。 */
interface ScenarioConfig {
  /** `per-url`：同一慢链路里 `/api/health` 低延迟；`uniform`：整条链路统一 3 秒。 */
  slowLink: 'per-url' | 'uniform';
  /** `strict`：严格 <1000ms；`rtt-half`：所选样本 `rtt/2` + 渲染预算。 */
  slowBudget: 'strict' | 'rtt-half';
}

/**
 * 统一揭题流程（两个 test 复用）。除慢端链路与慢端预算外，业务流程、证据口径、
 * 安全 / 刷新 / 未提前断言完全一致。
 */
async function runRevealScenario(
  fixtures: { browser: Browser; baseURL: string | undefined; browserName: string },
  testInfo: TestInfo,
  config: ScenarioConfig,
): Promise<void> {
  const { browser, baseURL, browserName } = fixtures;
  test.setTimeout(240_000);
  if (!baseURL) throw new Error('Playwright baseURL 未配置');
  // CDP 网络模拟仅 Chromium 支持。
  test.skip(browserName !== 'chromium', '需要 Chromium CDP 网络模拟');

  const hostContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
  });
  const fastContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const slowContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const lateContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const contexts = [hostContext, fastContext, slowContext, lateContext];
  // 设备时钟分别偏快 45 秒 / 偏慢 20 秒；晚加入者为正常时钟。
  await skewLocalClock(slowContext, 45_000);
  await skewLocalClock(fastContext, -20_000);
  for (const context of contexts) {
    await installRevealRecorder(context);
  }

  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const watchPage = (page: Page) => {
    page.on('pageerror', (error) => pageErrors.push(`${page.url()}: ${error.message}`));
    page.on('request', (request) => {
      if (request.url().includes(':3650')) externalRequests.push(request.url());
    });
  };

  const hostPage = await hostContext.newPage();
  const fastPage = await fastContext.newPage();
  const slowPage = await slowContext.newPage();
  const latePage = await lateContext.newPage();
  for (const page of [hostPage, fastPage, slowPage, latePage]) watchPage(page);

  try {
    // ---------- 建房 / 一题 / 等待赛次（沿用既有 UI 流程） ----------
    await hostPage.goto('/');
    await hostPage.getByRole('button', { name: '创建新房间' }).click();
    const createDialog = hostPage.locator('[data-slot="dialog-content"]');
    await expect(
      createDialog.getByText('房间已创建，请保存管理 Key'),
    ).toBeVisible();
    await createDialog
      .getByRole('button', { name: '我已保存，进入准备' })
      .click();
    await hostPage.waitForURL(/\/manage\/\d{6}$/);
    const code = new URL(hostPage.url()).pathname.split('/').pop() ?? '';
    expect(code).toMatch(/^\d{6}$/);

    await addQuestionViaUI(hostPage, {
      name: LOCATION,
      description: DESCRIPTION,
      note: '揭题内部备注不得出现在玩家页',
      filePath: GPS_IMAGE,
      hasGps: true,
      lat: GPS_ANSWER.lat,
      lng: GPS_ANSWER.lng,
    });
    await hostPage
      .getByRole('button', { name: '创建本场并等待玩家' })
      .click();
    await expect(
      hostPage.getByText('等待玩家加入', { exact: true }),
    ).toBeVisible();

    // ---------- 玩家加入（慢网络 + 偏快时钟 / 快网络 + 偏慢时钟） ----------
    if (config.slowLink === 'per-url') {
      // 同一条“慢网玩家”链路：只让 `/api/health`（时钟校准）保持低延迟，
      // 其余请求（session / SSE / 静态资源）仍然 3 秒。
      await emulateLatencyByUrlRule(slowContext, slowPage, {
        fastUrlPattern: `${new URL(baseURL).origin}/api/health`,
        slowLatencyMs: SLOW_LINK_LATENCY_MS,
      });
    } else {
      // 全慢链路：整条链路统一 3 秒，`/api/health` 也慢（run03 的 1502ms 场景）。
      await emulateLatency(slowContext, slowPage, SLOW_LINK_LATENCY_MS);
    }
    await joinAsPlayer(slowPage, code, '慢网玩家');
    await emulateLatency(fastContext, fastPage, FAST_LINK_LATENCY_MS);
    await joinAsPlayer(fastPage, code, '快网玩家');

    // 时钟偏差断言：页面真实时间轴上，本地 `Date.now()` 确实偏了设定值，
    // 但揭题仍必须按服务端绝对时刻发生。
    const clockSkewOf = (page: Page) =>
      page.evaluate(
        () => Date.now() - (performance.timeOrigin + performance.now()),
      );
    await expect
      .poll(() => clockSkewOf(fastPage), { timeout: 5_000 })
      .toBeLessThan(-15_000);
    await expect
      .poll(() => clockSkewOf(slowPage), { timeout: 5_000 })
      .toBeGreaterThan(40_000);

    // ---------- 开始：真实绝对揭题时刻 ----------
    const actionAt = Date.now();
    await hostPage.getByRole('button', { name: '开始本场' }).click();

    // 准备期隐藏断言与后续准备期动作并行，避免串行等待吃掉 5 秒窗口。
    await Promise.all([
      expectPrepHiddenContent(hostPage),
      expectPrepHiddenContent(fastPage),
    ]);

    // 准备期内真实请求提交：服务端按自身时间拒绝，且不写入作答。
    // 断言请求确实在 5 秒准备窗口内发出（否则 409 可能只是“已截止”而不是“未揭题”）。
    const sessionResponse = await fastPage.request.get(
      `${baseURL}/api/rooms/${code}/session`,
    );
    expect(sessionResponse.status()).toBe(200);
    const session = (await sessionResponse.json()) as {
      phase: string;
      questionStartedAt: string | null;
      currentQuestion: { id: string } | null;
    };
    expect(session.phase).toBe('answering');
    expect(session.questionStartedAt).not.toBeNull();
    const questionId = session.currentQuestion?.id;
    expect(questionId).toBeTruthy();
    const targetQuestionStartedAt = session.questionStartedAt!;
    const submitSentAt = Date.now();
    const earlySubmit = await fastPage.request.put(
      `${baseURL}/api/rooms/${code}/session/submissions`,
      {
        data: { questionId, lat: GPS_ANSWER.lat, lng: GPS_ANSWER.lng },
      },
    );
    expect(
      submitSentAt - actionAt,
      '准备期提交必须在 5 秒准备窗口内发出',
    ).toBeLessThan(5_000);
    expect(earlySubmit.status()).toBe(409);
    const earlyError = (await earlySubmit.json()) as {
      error?: { code?: string };
    };
    expect(earlyError.error?.code).toBe('question_not_started');

    // 准备期刷新：不得重新等 5 秒（重新读取同一个绝对时刻）。
    await fastPage.reload();
    await expectPrepHiddenContent(fastPage);
    expect(
      Date.now() - actionAt,
      '准备期刷新必须在 5 秒准备窗口内完成',
    ).toBeLessThan(5_000);

    // 准备期晚加入的玩家：也是同一绝对时刻，不会从加入起重新等 5 秒。
    await joinInProgress(latePage, code, '晚加入玩家');
    const lateJoinedAt = Date.now();
    expect(
      lateJoinedAt - actionAt,
      '准备期晚加入必须仍在 5 秒准备窗口附近',
    ).toBeLessThan(5_000);

    // ---------- 各端并行等待“首次题干可见”的真实时间 ----------
    await Promise.all([
      waitForFirstVisible(hostPage, 20_000),
      waitForFirstVisible(fastPage, 20_000),
      waitForFirstVisible(latePage, 20_000),
      // 慢网玩家的完整视图可能晚到（3 秒单向延迟），单独放宽等待上限。
      waitForFirstVisible(slowPage, 30_000),
    ]);
    const [hostVisible, fastVisible, lateVisible, slowVisible] = await Promise.all([
      firstVisibleRealMs(hostPage),
      firstVisibleRealMs(fastPage),
      firstVisibleRealMs(latePage),
      firstVisibleRealMs(slowPage),
    ]);
    const revealWindow = Date.parse(targetQuestionStartedAt);

    // 每端挑出“首个当前题完整 DTO”的到达时刻：phase=answering、
    // currentQuestion.id 等于本题、questionStartedAt 等于本题揭题时刻。
    const pages = [
      ['主持大屏', hostPage, hostVisible],
      ['快网玩家', fastPage, fastVisible],
      ['晚加入玩家', latePage, lateVisible],
      ['慢网玩家', slowPage, slowVisible],
    ] as const;
    const evidence: Record<string, unknown> = {
      actionAt,
      revealWindow,
      submitOffsetMs: submitSentAt - actionAt,
      lateJoinOffsetMs: lateJoinedAt - actionAt,
    };
    const clockEvidence: Record<
      string,
      { revealClock: RevealClockSnapshot | null; samples: ClockOnlySample[] }
    > = {};
    /**
     * 第一轮只收集证据（完整视图到达、首次可见、时钟样本），不做任何展示预算
     * 判定：链路 setup 断言（health / 本题 session 的真实 RTT）必须在该场景的
     * 展示判定之前实际执行，否则展示断言先失败会让 setup 断言被跳过（假绿）。
     */
    const collected: Record<
      string,
      {
        visible: number;
        firstBody: SessionBodyMark;
        expectedDisplayAt: number;
        displayDelayMs: number;
      }
    > = {};
    for (const [label, page, visible] of pages) {
      expect(visible, `${label} 首次题干可见时间未记录`).not.toBeNull();
      const marks = await sessionBodyMarks(page);
      // 首个（不是最新）满足“本题 answering + 本题 id + 顶层 questionStartedAt”的
      // 完整 body；到达时刻在 `clone().json()` 解析成功之后取得。
      const firstCurrentBody = marks.find(
        (mark) =>
          mark.phase === 'answering' &&
          mark.questionId === questionId &&
          mark.questionStartedAt === targetQuestionStartedAt,
      );
      expect(
        firstCurrentBody,
        `${label} 未收到当前题的完整会话 DTO（phase/questionId/questionStartedAt 不匹配）`,
      ).toBeTruthy();
      const expectedDisplayAt = Math.max(
        firstCurrentBody!.receivedRealMs,
        revealWindow,
      );
      const sent = firstCurrentBody!.sentRealMs;
      const serverNowMs = firstCurrentBody!.serverNow
        ? Date.parse(firstCurrentBody!.serverNow)
        : Number.NaN;
      const displayDelayMs = visible! - expectedDisplayAt;
      collected[label] = {
        visible: visible!,
        firstBody: firstCurrentBody!,
        expectedDisplayAt,
        displayDelayMs,
      };
      evidence[label] = {
        visible,
        firstBody: firstCurrentBody!.receivedRealMs,
        expectedDisplayAt,
        displayDelayMs,
        candidates: marks.length,
        rttMs: firstCurrentBody!.receivedRealMs - sent,
        // 收到响应时的中点估计误差：>0 表示估计偏慢（客户端会晚揭题）。
        estimateErrorMs: serverNowMs + (firstCurrentBody!.receivedRealMs - sent) / 2 - firstCurrentBody!.receivedRealMs,
      };
      // 时钟证据：`revealClock` 冻结在“首次题干可见”那一时点（不是事后时点），
      // 按生产 ServerClock 算法在页面已收到的真实 API 样本上重建。纯只读诊断：
      // 样本只含 path / 请求发出与完整 body 完成时刻 / serverNow，不含业务 body、
      // 昵称或管理 Key。
      const clock = await clockDiagnostics(page);
      clockEvidence[label] = {
        revealClock: clock.revealClock,
        samples: clock.samples,
      };
      if (label === '慢网玩家') {
        // eslint-disable-next-line no-console
        console.log(
          'SLOW_CANDIDATES',
          JSON.stringify(
            marks.map((mark) => ({
              received: mark.receivedRealMs,
              rttMs: mark.receivedRealMs - mark.sentRealMs,
              phase: mark.phase,
              same:
                mark.questionId === questionId &&
                mark.questionStartedAt === targetQuestionStartedAt,
            })),
          ),
        );
      }
      // eslint-disable-next-line no-console
      console.log('PAGE_EVIDENCE', label, JSON.stringify(evidence[label]));
    }
    // 每端（含主持 / 快网 / 晚加入 / 慢网）的时钟重建证据先落盘（即使后面的
    // 链路规则断言失败也有证据）。
    await testInfo.attach('reveal-clock-diagnostic', {
      body: JSON.stringify(
        {
          scenario: config.slowLink,
          slowBudget: config.slowBudget,
          clockEvidence,
        },
        null,
        2,
      ),
      contentType: 'application/json',
    });
    // 先证明 CDP 网络规则真实生效（否则“无慢链路 / 规则空操作”会偷着通过）：
    // 分 URL 场景要求 health 确实低 RTT、其余 `/api/` 与本题 session 确实慢；
    // 全慢场景要求 health 与本题 session 同样慢（run04 的 1502ms 场景）。
    // 这段 setup 断言在下面的展示预算判定之前执行，保证场景判定前已真实跑过。
    {
      const rttOf = (sample: ClockOnlySample) =>
        Math.abs(sample.receivedRealMs - sample.sentRealMs);
      const slowSamples = clockEvidence['慢网玩家'].samples;
      const healthRtts = slowSamples
        .filter((sample) => sample.path === '/api/health')
        .map(rttOf);
      const otherApiRtts = slowSamples
        .filter((sample) => sample.path !== '/api/health')
        .map(rttOf);
      // 慢端全部 session 完整 body 的 RTT 分布（纯时钟口径）。
      const slowSessionMarks = await sessionBodyMarks(slowPage);
      const slowSessionRtts = slowSessionMarks.map(
        (mark) => mark.receivedRealMs - mark.sentRealMs,
      );
      // 首个“本题 session 完整 body”的真实 RTT：只认 phase/questionId/
      // questionStartedAt 全匹配、且 `clone().json()` 已完成的那一条。
      const firstSessionRttMs =
        collected['慢网玩家']!.firstBody.receivedRealMs -
        collected['慢网玩家']!.firstBody.sentRealMs;
      expect(
        healthRtts.length,
        '慢端未记录到 /api/health 时钟样本（无法证明链路规则生效）',
      ).toBeGreaterThan(0);
      expect(
        otherApiRtts.length,
        '慢端未记录到非 health 的 /api/ 完整响应样本（无法证明慢链路生效）',
      ).toBeGreaterThan(0);
      expect(
        slowSessionRtts.length,
        '慢端未记录到本题 session 完整 body 样本（无法证明 session 链路）',
      ).toBeGreaterThan(0);
      const fastestHealthMs = Math.min(...healthRtts);
      const fastestOtherApiMs = Math.min(...otherApiRtts);
      const linkRuleForced = {
        scenario: config.slowLink,
        healthSampleCount: healthRtts.length,
        fastestHealthMs,
        healthRttDistribution: rttDistribution(healthRtts),
        otherApiSampleCount: otherApiRtts.length,
        fastestOtherApiMs,
        otherApiRttDistribution: rttDistribution(otherApiRtts),
        slowSessionSampleCount: slowSessionRtts.length,
        slowSessionRttDistribution: rttDistribution(slowSessionRtts),
        firstSessionRttMs,
      };
      // eslint-disable-next-line no-console
      console.log('SLOW_LINK_RULE', JSON.stringify(linkRuleForced));
      if (config.slowLink === 'per-url') {
        expect(
          fastestHealthMs,
          `按 URL 规则应让 /api/health 保持低延迟（阈值 ${HEALTH_RULE_MAX_RTT_MS}ms，满足 <600ms），实测最小 RTT ${fastestHealthMs}ms`,
        ).toBeLessThanOrEqual(HEALTH_RULE_MAX_RTT_MS);
        expect(
          fastestOtherApiMs,
          `按 URL 规则其余请求应仍是慢链路，实测最小 RTT ${fastestOtherApiMs}ms`,
        ).toBeGreaterThanOrEqual(SLOW_RULE_MIN_RTT_MS);
        expect(
          firstSessionRttMs,
          `按 URL 规则首个本题 session 完整 body 应走 3 秒慢链路（合理下界 ${SLOW_LINK_MIN_RTT_MS}ms），实测 RTT ${firstSessionRttMs}ms`,
        ).toBeGreaterThanOrEqual(SLOW_LINK_MIN_RTT_MS);
      } else {
        expect(
          fastestHealthMs,
          `全慢链路下 /api/health 也必须慢，实测最小 RTT ${fastestHealthMs}ms`,
        ).toBeGreaterThanOrEqual(SLOW_RULE_MIN_RTT_MS);
        // 全慢场景：health 与 session 都必须真实落在 3 秒慢链路的下界之上。
        expect(
          fastestHealthMs,
          `全慢链路下 /api/health 的 RTT 应不低于 ${SLOW_LINK_MIN_RTT_MS}ms（3 秒配置的合理下界），实测最小 RTT ${fastestHealthMs}ms`,
        ).toBeGreaterThanOrEqual(SLOW_LINK_MIN_RTT_MS);
        expect(
          firstSessionRttMs,
          `全慢链路下首个本题 session 完整 body 的 RTT 应不低于 ${SLOW_LINK_MIN_RTT_MS}ms（3 秒配置的合理下界），实测 RTT ${firstSessionRttMs}ms`,
        ).toBeGreaterThanOrEqual(SLOW_LINK_MIN_RTT_MS);
      }
    }

    // 展示预算判定（在链路 setup 断言之后执行）。
    for (const [label] of pages) {
      const { visible, firstBody, expectedDisplayAt, displayDelayMs } =
        collected[label]!;
      // 不得早于服务端揭题时刻（中点估计的 rtt/2 量级误差容差，不因不确定度提前）。
      expect(visible, `${label} 不得早于服务端揭题时刻`).toBeGreaterThanOrEqual(
        revealWindow - MIDPOINT_TOLERANCE_MS,
      );

      const isSlowPlayer = label === '慢网玩家';
      if (isSlowPlayer && config.slowBudget === 'rtt-half') {
        // 全慢非对称链路：产品保持中点估计 + 主动 health，不因 uncertainty 提前。
        // 因此只断言“迟展示 ≈ 首次可见瞬间所选样本的 rtt/2 + 渲染预算”，
        // 明确不宣称严格 < 1000ms 同步。
        const revealClock = clockEvidence['慢网玩家'].revealClock;
        expect(
          revealClock,
          '慢端缺少首次可见时点的时钟重建结果（无法按 rtt/2 口径断言）',
        ).not.toBeNull();
        const uncertaintyMs = revealClock!.uncertaintyMs;
        expect(
          uncertaintyMs,
          '慢端首次可见时点没有可用时钟样本（无法按 rtt/2 口径断言）',
        ).not.toBeNull();
        const allowedDelayMs = uncertaintyMs! + SLOW_RENDER_BUDGET_MS;
        const slowBound = {
          scenario: config.slowLink,
          revealAt: targetQuestionStartedAt,
          revealWindowMs: revealWindow,
          visibleRealMs: visible,
          firstCurrentBodyRealMs: firstBody.receivedRealMs,
          expectedDisplayAtMs: expectedDisplayAt,
          displayDelayMs,
          selectedRttMs: revealClock!.best?.rttMs ?? null,
          uncertaintyMs,
          renderBudgetMs: SLOW_RENDER_BUDGET_MS,
          allowedDelayMs,
          revealClock,
        };
        // eslint-disable-next-line no-console
        console.log('SLOW_RTT_HALF_BOUND', JSON.stringify(slowBound));
        expect(
          displayDelayMs,
          `慢端迟展示 ${displayDelayMs}ms 超出首次可见瞬间所选样本 rtt/2(${uncertaintyMs}ms) + 渲染预算(${SLOW_RENDER_BUDGET_MS}ms) = ${allowedDelayMs}ms；全慢非对称链路按 ADR 不承诺严格 <1000ms 同步`,
        ).toBeLessThanOrEqual(allowedDelayMs);
        // 仍然不是“从收到完整视图起重新等一个准备期”。
        expect(displayDelayMs, '慢端不得重新等待完整准备期').toBeLessThan(
          5_000,
        );
      } else {
        // 正常网络与分 URL 规则链路（health 低延迟）继续执行严格展示预算。
        expect(
          displayDelayMs,
          `${label} 拿到完整视图后未及时揭题（严格 <${DISPLAY_BUDGET_MS}ms）`,
        ).toBeLessThan(DISPLAY_BUDGET_MS);
      }
    }

    // 快网与晚加入都在几乎同一时刻看到题干（300ms CDP 延迟 + 设备时钟偏差内）。
    expect(Math.abs(fastVisible! - hostVisible!)).toBeLessThan(1_500);
    expect(Math.abs(lateVisible! - hostVisible!)).toBeLessThan(1_500);
    // 晚加入不是从加入时刻重新等 5 秒。
    expect(lateVisible!).toBeLessThan(lateJoinedAt + 5_000);
    // eslint-disable-next-line no-console
    console.log('REVEAL_EVIDENCE', JSON.stringify(evidence, null, 2));

    // 内容与选择器层面的收尾断言（与上面的时间断言互相独立）。
    await expectRevealed(hostPage);
    await expectRevealed(fastPage);
    await expectRevealed(latePage);
    await expect(slowPage.getByTestId('question-prep')).toHaveCount(0);

    // 快网玩家刷新后仍是同一揭题结果，不会回到准备期；地图真实可用。
    await fastPage.reload();
    await expect(
      fastPage.locator('img[alt*="题图片"]').first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(fastPage.getByText(DESCRIPTION)).toHaveCount(0);
    await waitForMap(fastPage);
    const coordinate = await clickMap(fastPage);
    expect(coordinate).toMatch(/^-?\d+\.\d+, -?\d+\.\d+$/);
    await submitFirstAnswer(fastPage);

    // 慢网玩家同样可以拿到地图（真实瓦片经同源代理）。
    await expect(
      slowPage.locator('img[alt*="题图片"]').first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(slowPage.getByText(DESCRIPTION)).toHaveCount(0);
    await waitForMap(slowPage);

    // 玩家页始终不出现房主内部备注。
    await expect(fastPage.getByText('揭题内部备注不得出现在玩家页')).toHaveCount(
      0,
    );
    await expect(slowPage.getByText('揭题内部备注不得出现在玩家页')).toHaveCount(
      0,
    );

    // 真实请求只走同源 Node，不直连 MapTiler 管理端口。
    expect(externalRequests, '浏览器不得直接访问 MapTiler 3650').toEqual([]);
    expect(pageErrors, '页面不应有未处理异常').toEqual([]);
    await testInfo.attach('reveal-notes', {
      body: JSON.stringify(
        {
          code,
          scenario: config.slowLink,
          slowBudget: config.slowBudget,
          ...evidence,
          skewMs: { fast: -20_000, slow: 45_000 },
        },
        null,
        2,
      ),
      contentType: 'application/json',
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}

/**
 * 场景一：同一“慢网玩家”链路上按 URL 应用 CDP 网络规则 —— `/api/health`
 * 保持低延迟、其余请求 3 秒。此时主动 health 能给出低 RTT 样本，因此四端仍
 * 可以用严格的 <1000ms 展示预算断言。
 */
test('统一揭题（分 URL 网络规则：health 低延迟、其余 3s）：准备期隐藏、到时出现、揭题前拒绝提交、刷新/晚进入不重等、严格 <1s 展示', async ({
  browser,
  baseURL,
  browserName,
}, testInfo) => {
  await runRevealScenario(
    { browser, baseURL, browserName },
    testInfo,
    { slowLink: 'per-url', slowBudget: 'strict' },
  );
});

/**
 * 场景二：慢网玩家整条链路统一 3 秒（含 `/api/health`，即 run03 的 1502ms
 * 场景）。中点估计在非对称链路上存在 `rtt/2` 固有误差，产品已决定保留中点 +
 * 主动 health、不因 uncertainty 提前；因此这里只断言迟展示落在“首次可见瞬间
 * 所选样本 rtt/2 + 渲染预算”内，不宣称严格 <1s 同步。主持 / 快网 / 晚加入仍
 * 执行原严格预算。
 */
test('统一揭题（全慢链路 3s 含 health）：准备期隐藏、到时出现、揭题前拒绝提交、刷新/晚进入不重等，慢端只断言 rtt/2 上界（不宣称严格同步）', async ({
  browser,
  baseURL,
  browserName,
}, testInfo) => {
  await runRevealScenario(
    { browser, baseURL, browserName },
    testInfo,
    { slowLink: 'uniform', slowBudget: 'rtt-half' },
  );
});
