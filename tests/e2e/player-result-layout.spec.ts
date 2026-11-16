/**
 * 玩家本题结果布局 + 用户文案清理 专项浏览器验收。
 *
 * 目标（与 core-game 解耦，不改动既有流程用例）：
 * 1. 真实 UI 建房 / 上传图片 / 一道就绪题目 / 开放并开始本场。
 * 2. 1 桌面玩家 1280x800 + 1 手机玩家 390x844 真实选点提交，另有 1 名未作答玩家。
 * 3. 主持手动结束后，两个视口都用 DOM / boundingBox 证明：
 *    独立题目图片底边 <= 答案地图卡与答案文字卡顶边，且每题只有一张图片。
 *    图片还必须真实可见：`opacity=1`、加载遮罩消失、渲染尺寸与比例正确，
 *    并把真图画面画进 canvas 采样像素（绿色山脉而非黑屏）——
 *    `naturalWidth > 0` / `visible` 并不代表画面真的显示出来。
 * 4. 标准答案名称 / 坐标、本人提交坐标 / 距离 / 得分均可见，并与本人真实提交、真实结果 API 一致。
 * 5. 未作答分支：明确“本题未作答”，不伪造坐标、不显示本题得分。
 * 6. 结束前（含已提交状态）不展示标准答案名称、正确答案卡、他人坐标；直接检查真实 API 响应。
 * 7. 首页 / 题目编辑 / 管理 / 玩家答题 / 玩家结果不含开发者实现说明，但保留法定地图署名。
 * 8. 提交后的 toast 必须完整落在视口内（手机上不能被推到视口左侧裁切）；
 *    截图前等 toast 正常消失，不用遮挡换取“干净”截图。
 *
 * 截图只写无 Key 的玩家结果页，落在 ignored 的 test-results/e2e-artifacts/。
 */
import { expect, test, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { ARTIFACT_DIR } from './env';
import {
  addQuestionViaUI,
  closeTopDialog,
  createRoomViaUI,
  GPS_IMAGE,
  joinAsPlayer,
  PLAYER_ONE,
  PLAYER_THREE,
  PLAYER_TWO,
  screenshot,
  submitFirstAnswer,
  waitForMap,
} from './utils';

const QUESTION_NAME = '玉龙雪山观景台';
const QUESTION_DESCRIPTION = '白云下的山谷，判断这条公路所在的省份。';
const QUESTION_NOTE = 'HOST_ONLY_NOTE_RESULT_LAYOUT_DO_NOT_LEAK';
const ANSWER_SECONDS = 300;

/**
 * 面向用户的文案不得出现实现/验收说明；MapTiler 与 OpenStreetMap 属法定署名，
 * 通过排除 `.maplibregl-ctrl-attrib` 子树单独放行，并在断言中显式验证其存在。
 */
const DEVELOPER_TERMS = [
  '服务端',
  'SSE',
  '轮询',
  'EXIF',
  '同源',
  '代理',
  'MapTiler',
  'WebGL',
  'EventSource',
  'WebSocket',
  '数据库',
  '快照',
  '视觉识别',
  '/map-tiles',
];

/** 与 apps/web/src/lib/format.ts 的纯展示函数保持一致（不在测试里引入 web 源码）。 */
function formatScore(score: number): string {
  return `${Math.round(score)} 分`;
}

function formatDistance(km: number): string {
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} 米`;
  if (km < 10) return `${km.toFixed(1)} 公里`;
  return `${Math.round(km).toLocaleString('zh-CN')} 公里`;
}

function formatCoordinates(lon: number, lat: number): string {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

type SessionJson = {
  role: 'admin' | 'player';
  phase: string;
  submissionCount: number;
  me?: {
    playerId: string;
    nickname: string;
    hasSubmitted: boolean;
    submission: { lat: number; lng: number } | null;
  };
  currentQuestion: {
    id: string;
    index: number;
    imageUrl: string | null;
    description: string;
    locationName: string | null;
    answer: { lat: number; lng: number } | null;
    revealed: boolean;
  } | null;
};

type ResultsJson = {
  questionId: string;
  questionIndex: number;
  phase: string;
  question: {
    id: string;
    imageUrl: string | null;
    description: string;
    locationName: string | null;
    answer: { lat: number; lng: number } | null;
  };
  submissions: {
    playerId: string;
    nickname: string;
    answer: { lat: number; lng: number };
    distanceKm: number;
    score: number;
  }[];
  unansweredPlayers: { id: string; nickname: string }[];
  answeredCount: number;
  playerCount: number;
};

async function sessionJson(page: Page, code: string): Promise<SessionJson> {
  const response = await page.request.get(`/api/rooms/${code}/session`);
  expect(response.status(), '读取真实 session 视图').toBe(200);
  return (await response.json()) as SessionJson;
}

async function resultsJson(page: Page, code: string): Promise<ResultsJson> {
  const response = await page.request.get(`/api/rooms/${code}/session/results`);
  expect(response.status(), '读取真实本题结果').toBe(200);
  return (await response.json()) as ResultsJson;
}

/** 可见文本（排除隐藏区块与法定地图署名子树）。 */
async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent) continue;
      if (
        parent.closest(
          '.maplibregl-ctrl-attrib, .maplibregl-ctrl-attrib-inner, .maplibregl-ctrl-attrib-button',
        )
      ) {
        continue;
      }
      if (parent.getClientRects().length === 0) continue;
      const style = window.getComputedStyle(parent);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const text = (node.textContent ?? '').trim();
      if (text) parts.push(text);
    }
    return parts.join(' ');
  });
}

async function expectNoDeveloperCopy(page: Page, label: string): Promise<void> {
  const text = await visibleText(page);
  const hits = DEVELOPER_TERMS.filter((term) => text.includes(term));
  expect(hits, `${label} 可见文案不应出现实现/验收说明：${hits.join('、')}`).toEqual([]);
}

/** 法定署名必须保留，不能因为上面的“无开发者文案”断言被误伤。 */
async function expectMapAttribution(page: Page): Promise<void> {
  const attribution = page.locator('.maplibregl-ctrl-attrib').first();
  await expect(attribution).toBeAttached({ timeout: 30_000 });
  const text = (await attribution.textContent()) ?? '';
  expect(text).toContain('MapTiler');
  expect(text).toContain('OpenStreetMap');
}

/** 等待“真实可作答”：题目图片真实解码 + 地图 canvas 可用。地点简介仅结果阶段展示。 */
async function waitForAnswerReady(page: Page): Promise<void> {
  // 答题页不是 <main> 容器，因此按 alt 定位题目图片本身。
  const questionImage = page.locator('img[alt*="题图片"]').first();
  await expect(questionImage).toBeVisible({ timeout: 45_000 });
  await expect
    .poll(
      () =>
        questionImage.evaluate(
          (element) =>
            element instanceof HTMLImageElement &&
            element.complete &&
            element.naturalWidth > 0 &&
            getComputedStyle(element).opacity === '1',
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
  // 头部的阶段徽标在窄视口隐藏，取“可见”的那个（题目卡上的答题中）。
  await expect(
    page
      .getByText('答题中', { exact: true })
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await waitForMap(page);
}

/**
 * 在真实地图上选点。揭题等中间态可能短暂吞掉首次点击，因此这里用
 * “坐标出现”作为成功条件重试，而不是固定等待。
 */
async function pickOnMap(
  page: Page,
  offset: { x: number; y: number },
): Promise<string> {
  const coordinate = page.getByTestId('player-selected-coordinate');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const canvas = page.locator('.maplibregl-canvas').first();
    const box = await canvas.boundingBox();
    if (!box) throw new Error('地图 canvas 没有可点击区域');
    await page.mouse.click(
      box.x + box.width / 2 + offset.x,
      box.y + box.height / 2 + offset.y,
    );
    try {
      await expect(coordinate).toBeVisible({ timeout: 3_000 });
      const text = (await coordinate.textContent())?.trim() ?? '';
      expect(text).toMatch(/^-?\d+\.\d{5}, -?\d+\.\d{5}$/);
      return text;
    } catch {
      // 地图尚未就绪或点击被中间态吞掉，重试。
    }
  }
  throw new Error('多次点击后地图仍未记录选点');
}

async function endQuestionFromHost(page: Page): Promise<void> {
  await page.getByRole('button', { name: '结束本题' }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await expect(dialog.getByText('提前结束本题？')).toBeVisible();
  await dialog.getByRole('button', { name: '结束本题' }).click();
  await expect(page.getByText('本题已结算')).toBeVisible({ timeout: 20_000 });
}

/** 结果页 toast 全部收起后再截图，避免遮挡图片与答案区域。 */
async function waitForNoToasts(page: Page): Promise<void> {
  await expect(page.locator('[aria-live="polite"] > div')).toHaveCount(0, {
    timeout: 20_000,
  });
}

/**
 * toast 使用固定定位，必须完整落在视口内。动画曾带 `translate(-50%)`，
 * 手机上把提示推到视口左侧被裁切，这里作为布局回归断言。
 */
async function expectToastsInsideViewport(
  page: Page,
  label: string,
): Promise<void> {
  const toasts = page.locator('[aria-live="polite"] > div');
  await expect(toasts.first(), `${label} 应出现 toast`).toBeVisible({
    timeout: 10_000,
  });
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('缺少视口尺寸');
  const boxes = await toasts.evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        width: rect.width,
      };
    }),
  );
  expect(boxes.length, `${label} toast 数量`).toBeGreaterThan(0);
  for (const box of boxes) {
    expect(box.width, `${label} toast 宽度`).toBeGreaterThan(120);
    expect(box.left, `${label} toast 左边缘不应被裁切`).toBeGreaterThanOrEqual(
      -0.5,
    );
    expect(
      box.right,
      `${label} toast 右边缘不应超出视口`,
    ).toBeLessThanOrEqual(viewport.width + 0.5);
    expect(box.top, `${label} toast 顶边`).toBeGreaterThanOrEqual(0);
  }
}

type ImageEvidence = {
  count: number;
  complete: boolean;
  naturalWidth: number;
  naturalHeight: number;
  renderedWidth: number;
  renderedHeight: number;
  opacity: string;
  paintedVisible: boolean;
  placeholderCount: number;
  errorVisible: boolean;
  sampling: {
    total: number;
    nonBlack: number;
    greenish: number;
    meanLuminance: number;
  } | null;
  samplingError: string | null;
};

/**
 * 一次 evaluate 内同时取 DOM 状态与解码像素：
 * - `opacity` / `paintedVisible` 证明图片在画面上真的可见（complete 不代表可见）；
 * - `sampling` 把图片真实解码内容画进 canvas 采样，证明渲染的是绿色山脉插画而非黑屏。
 */
async function imageEvidence(page: Page): Promise<ImageEvidence> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const images = main ? Array.from(main.querySelectorAll('img')) : [];
    const image = images[0] instanceof HTMLImageElement ? images[0] : null;
    const rect = image?.getBoundingClientRect();
    const style = image ? window.getComputedStyle(image) : null;

    const paintedVisible = (element: HTMLImageElement | null): boolean => {
      let node: Element | null = element;
      while (node) {
        const computed = window.getComputedStyle(node);
        if (
          computed.display === 'none' ||
          computed.visibility === 'hidden' ||
          Number(computed.opacity) === 0
        ) {
          return false;
        }
        node = node.parentElement;
      }
      return element !== null;
    };

    let sampling: ImageEvidence['sampling'] = null;
    let samplingError: string | null = null;
    if (image && image.complete && image.naturalWidth > 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 48;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('2d context unavailable');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let total = 0;
        let nonBlack = 0;
        let greenish = 0;
        let luminanceSum = 0;
        for (let index = 0; index < data.length; index += 4) {
          const red = data[index] ?? 0;
          const green = data[index + 1] ?? 0;
          const blue = data[index + 2] ?? 0;
          total += 1;
          if (red + green + blue > 60) nonBlack += 1;
          if (green > red + 12 && green > blue + 12) greenish += 1;
          luminanceSum += 0.299 * red + 0.587 * green + 0.114 * blue;
        }
        sampling = {
          total,
          nonBlack: nonBlack / total,
          greenish: greenish / total,
          meanLuminance: luminanceSum / total,
        };
      } catch (cause) {
        samplingError = String(cause);
      }
    }

    return {
      count: images.length,
      complete: image?.complete ?? false,
      naturalWidth: image?.naturalWidth ?? 0,
      naturalHeight: image?.naturalHeight ?? 0,
      renderedWidth: rect?.width ?? 0,
      renderedHeight: rect?.height ?? 0,
      opacity: style?.opacity ?? '',
      paintedVisible: paintedVisible(image),
      placeholderCount: main
        ? main.querySelectorAll('.image-placeholder').length
        : 0,
      errorVisible: (main?.textContent ?? '').includes('图片加载失败'),
      sampling,
      samplingError,
    };
  });
}

/**
 * 题目图片必须：解码完成、淡入结束（opacity=1）、加载遮罩消失、
 * 渲染尺寸非 0、盒子比例等于原图比例（无信箱黑边/拉伸），
 * 且真实像素是绿色山脉插画而不是黑屏。
 */
async function expectImageRendered(page: Page, label: string): Promise<void> {
  await expect
    .poll(async () => (await imageEvidence(page)).opacity, { timeout: 20_000 })
    .toBe('1');

  const evidence = await imageEvidence(page);
  expect(evidence.count, `${label} 题目图片数量`).toBe(1);
  expect(evidence.complete, `${label} 图片应完成加载`).toBe(true);
  expect(evidence.naturalWidth, `${label} 原图宽度`).toBe(640);
  expect(evidence.naturalHeight, `${label} 原图高度`).toBe(480);
  expect(evidence.opacity, `${label} 图片应完全不透明`).toBe('1');
  expect(evidence.paintedVisible, `${label} 图片应真实绘制`).toBe(true);
  expect(evidence.placeholderCount, `${label} 加载遮罩应消失`).toBe(0);
  expect(evidence.errorVisible, `${label} 不应显示“图片加载失败”`).toBe(false);
  expect(evidence.renderedWidth, `${label} 渲染宽度`).toBeGreaterThan(300);
  expect(evidence.renderedHeight, `${label} 渲染高度`).toBeGreaterThan(200);

  const renderedRatio = evidence.renderedWidth / evidence.renderedHeight;
  expect(
    Math.abs(renderedRatio - 640 / 480),
    `${label} 渲染比例 ${renderedRatio.toFixed(3)} 应等于原图 1.333（无黑边/拉伸）`,
  ).toBeLessThan(0.02);

  if (!evidence.sampling) {
    throw new Error(
      `${label} 无法采样图片像素：${evidence.samplingError ?? '未知原因'}`,
    );
  }
  expect(evidence.sampling.total).toBeGreaterThan(0);
  expect(
    evidence.sampling.nonBlack,
    `${label} 非黑像素占比（黑屏则为 0）`,
  ).toBeGreaterThan(0.95);
  expect(
    evidence.sampling.greenish,
    `${label} 绿色像素占比`,
  ).toBeGreaterThan(0.6);
  expect(
    evidence.sampling.meanLuminance,
    `${label} 平均亮度（纯黑为 0）`,
  ).toBeGreaterThan(60);
}

/**
 * 结果页截图。
 *
 * 桌面直接整页截图。移动端模拟（isMobile + deviceScaleFactor=2）下 Chromium
 * 的整页截图会让 MapLibre canvas 按临时视口重排，产出“地图只画一半、标记被
 * 裁到卡片外”的假象（DOM 实测 canvas 与卡片同宽）。因此移动端先把视口拉到
 * 文档高度再截视口：布局宽度仍是 390，并在拉伸前后校验题目图片盒子尺寸不变，
 * 保证截图忠实于真实渲染，而不是修图或掩盖。
 */
async function captureResultScreenshot(
  page: Page,
  testInfo: TestInfo,
  name: string,
  { stretchToContent }: { stretchToContent: boolean },
): Promise<string> {
  if (!stretchToContent) {
    return screenshot(page, testInfo, name, true);
  }

  const viewport = page.viewportSize();
  if (!viewport) throw new Error('缺少视口尺寸');
  const imageBox = () =>
    page
      .locator('main img')
      .first()
      .evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { width: Math.round(rect.width), height: Math.round(rect.height) };
      });

  const before = await imageBox();
  let height = viewport.height;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const needed = await page.evaluate(() =>
      Math.ceil(document.documentElement.scrollHeight),
    );
    if (needed <= height) break;
    height = needed;
    await page.setViewportSize({ width: viewport.width, height });
    // 等 MapLibre 响应 resize 后重绘。
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
  }

  expect(await imageBox(), `${name} 截图不应改变题目图片尺寸`).toEqual(before);
  const shot = await screenshot(page, testInfo, name, false);
  await page.setViewportSize(viewport);
  return shot;
}

type ResultGeometry = {
  imageCount: number;
  image: {
    top: number;
    bottom: number;
    complete: boolean;
    naturalWidth: number;
    src: string | null;
  } | null;
  mapCard: { top: number; bottom: number } | null;
  answerCard: { top: number; bottom: number } | null;
  markerCount: number;
};

/** 一次 evaluate 内取几何，避免多次测量之间页面滚动导致比较失真。 */
async function resultGeometry(page: Page): Promise<ResultGeometry> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) throw new Error('结果页缺少 main 容器');
    const cards = Array.from(main.querySelectorAll('[data-slot="card"]'));
    const findCard = (needle: string) =>
      cards.find((card) => (card.textContent ?? '').includes(needle)) ?? null;
    const box = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top + window.scrollY,
        bottom: rect.bottom + window.scrollY,
      };
    };
    const images = Array.from(main.querySelectorAll('img'));
    const image = images[0] instanceof HTMLImageElement ? images[0] : null;
    const mapCard = findCard('答案与提交位置');
    const answerCard = findCard('本题正确答案');
    return {
      imageCount: images.length,
      image: image
        ? {
            ...box(image),
            complete: image.complete,
            naturalWidth: image.naturalWidth,
            src: image.getAttribute('src'),
          }
        : null,
      mapCard: mapCard ? box(mapCard) : null,
      answerCard: answerCard ? box(answerCard) : null,
      markerCount: main.querySelectorAll('.maplibregl-marker').length,
    };
  });
}

test('玩家结果布局：图片在上、答案在下、单图与未作答分支，且结束前不泄露答案/他人坐标', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(240_000);
  if (!baseURL) throw new Error('Playwright baseURL 未配置');

  const hostContext = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    locale: 'zh-CN',
  });
  const desktopContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: 'zh-CN',
  });
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const idleContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const contexts: BrowserContext[] = [
    hostContext,
    desktopContext,
    mobileContext,
    idleContext,
  ];
  const hostPage = await hostContext.newPage();
  const desktopPage = await desktopContext.newPage();
  const mobilePage = await mobileContext.newPage();
  const idlePage = await idleContext.newPage();
  const allPages = [hostPage, desktopPage, mobilePage, idlePage];

  const pageErrors: string[] = [];
  const externalMapRequests: string[] = [];
  const screenshotPaths: string[] = [];
  const submitResponses: {
    playerId: string;
    submission: { lat: number; lng: number };
  }[] = [];

  for (const page of allPages) {
    page.on('pageerror', (error) => {
      pageErrors.push(`${page.url()}: ${error.message}`);
    });
    page.on('request', (request) => {
      if (request.url().includes(':3650')) externalMapRequests.push(request.url());
    });
  }
  for (const page of [desktopPage, mobilePage]) {
    page.on('response', (response) => {
      if (!response.url().includes('/session/submissions')) return;
      void response
        .json()
        .then((body: { session?: SessionJson; submission?: { lat: number; lng: number } }) => {
          const playerId = body.session?.me?.playerId;
          if (playerId && body.submission) {
            submitResponses.push({ playerId, submission: body.submission });
          }
        })
        .catch(() => undefined);
    });
  }

  try {
    // ---------- 首页：真实 UI 建房并检查用户文案 ----------
    await hostPage.goto('/');
    await expectNoDeveloperCopy(hostPage, '首页');
    const { code, key } = await createRoomViaUI(hostPage);
    expect(hostPage.url().includes(key)).toBe(false);

    await expect(hostPage.getByRole('heading', { name: /题目顺序/ })).toBeVisible();
    await expectNoDeveloperCopy(hostPage, '管理页');

    // ---------- 题目编辑：上传图片 + 就绪 ----------
    await addQuestionViaUI(hostPage, {
      name: QUESTION_NAME,
      description: QUESTION_DESCRIPTION,
      note: QUESTION_NOTE,
      filePath: GPS_IMAGE,
      hasGps: true,
      lat: 35.4,
      lng: 104.6,
    });
    await expect(
      hostPage.getByText(QUESTION_NAME, { exact: true }),
    ).toBeVisible();

    const questionItem = hostPage
      .getByRole('listitem')
      .filter({ hasText: QUESTION_NAME });
    await questionItem.getByRole('button', { name: '编辑题目' }).click();
    const editorDialog = hostPage.locator('[data-slot="dialog-content"]');
    await expect(
      editorDialog.getByRole('heading', { name: /编辑题目/ }),
    ).toBeVisible();
    await expectNoDeveloperCopy(hostPage, '题目编辑弹窗');
    await expect(editorDialog.getByLabel('地点简介')).toHaveValue(
      QUESTION_DESCRIPTION,
    );
    await closeTopDialog(hostPage);

    // ---------- 房间设置：作答时长用真实 UI 保存 ----------
    await hostPage.getByLabel('自定义每题秒数').fill(String(ANSWER_SECONDS));
    await hostPage.getByRole('button', { name: '保存设置' }).click();
    await expect(
      hostPage.getByText(`每题 ${ANSWER_SECONDS} 秒`, { exact: false }).first(),
    ).toBeVisible();
    await expect(hostPage.getByText(/已就绪\s*1\s*\/\s*1\s*题/).first()).toBeVisible();

    // ---------- 开放本场并加入 3 位玩家 ----------
    await hostPage.getByRole('button', { name: '创建本场并等待玩家' }).click();
    await expect(hostPage.getByText('等待玩家加入', { exact: true })).toBeVisible();

    await joinAsPlayer(desktopPage, code, PLAYER_ONE);
    await joinAsPlayer(mobilePage, code, PLAYER_TWO);
    await joinAsPlayer(idlePage, code, PLAYER_THREE);
    await expect(hostPage.getByText(/已加入 3 位玩家/)).toBeVisible();

    await hostPage.getByRole('button', { name: '开始本场' }).click();
    await expect(
      hostPage.locator('img[alt*="题图片"]').first(),
    ).toBeVisible({ timeout: 45_000 });
    await expect(hostPage.getByText(QUESTION_DESCRIPTION)).toHaveCount(0);

    // ---------- 等待真实可作答（不依赖固定睡眠） ----------
    for (const page of [desktopPage, mobilePage, idlePage]) {
      await waitForAnswerReady(page);
    }
    await expectMapAttribution(desktopPage);
    await expectMapAttribution(mobilePage);

    // 答题阶段：地点简介不可见，内部备注与标准答案不可见。
    for (const page of [desktopPage, mobilePage, idlePage]) {
      await expect(page.getByText(QUESTION_DESCRIPTION)).toHaveCount(0);
      await expect(page.getByText(QUESTION_NOTE)).toHaveCount(0);
      await expect(page.getByText(QUESTION_NAME)).toHaveCount(0);
      await expect(page.getByText('本题正确答案')).toHaveCount(0);
      await expectNoDeveloperCopy(page, '玩家答题页');
    }

    // 真实 API：答题阶段 session 视图不含标准答案字段。
    const answeringSession = await sessionJson(desktopPage, code);
    expect(answeringSession.phase).toBe('answering');
    expect(answeringSession.role).toBe('player');
    expect(answeringSession.currentQuestion).not.toBeNull();
    expect(answeringSession.currentQuestion?.locationName).toBeNull();
    expect(answeringSession.currentQuestion?.answer).toBeNull();
    expect(answeringSession.currentQuestion?.revealed).toBe(false);
    const answeringBody = JSON.stringify(answeringSession);
    expect(answeringBody.includes(QUESTION_NAME)).toBe(false);
    expect(answeringBody.includes(QUESTION_NOTE)).toBe(false);

    // 真实 API：答题阶段本题结果接口拒绝返回（不泄露标准答案）。
    const blockedResults = await desktopPage.request.get(
      `/api/rooms/${code}/session/results`,
    );
    expect(blockedResults.status()).toBe(409);
    const blockedBody = (await blockedResults.json()) as {
      error?: { code?: string; message?: string };
    };
    expect(blockedBody.error?.code).toBe('results_not_available');
    expect(JSON.stringify(blockedBody).includes(QUESTION_NAME)).toBe(false);

    // ---------- 真实作答：桌面 1280x800 + 手机 390x844 ----------
    const desktopCoordinate = await pickOnMap(desktopPage, { x: -48, y: 34 });
    await submitFirstAnswer(desktopPage);
    // 提交提示必须完整落在视口内（手机上曾被 translate(-50%) 推到左侧裁掉）。
    await expectToastsInsideViewport(desktopPage, '桌面 1280x800 提交后');
    const mobileCoordinate = await pickOnMap(mobilePage, { x: 46, y: -32 });
    await submitFirstAnswer(mobilePage);
    await expectToastsInsideViewport(mobilePage, '手机 390x844 提交后');
    expect(desktopCoordinate).not.toBe(mobileCoordinate);

    // 提交后仍在答题阶段：自己的坐标可见，标准答案与他人坐标不可见。
    await expect(
      desktopPage.getByTestId('player-selected-coordinate'),
    ).toHaveText(desktopCoordinate);
    await expect(
      mobilePage.getByTestId('player-selected-coordinate'),
    ).toHaveText(mobileCoordinate);

    const desktopAfterSubmit = await sessionJson(desktopPage, code);
    const mobileAfterSubmit = await sessionJson(mobilePage, code);
    expect(desktopAfterSubmit.me?.hasSubmitted).toBe(true);
    expect(mobileAfterSubmit.me?.hasSubmitted).toBe(true);
    expect(desktopAfterSubmit.submissionCount).toBe(2);

    // 已提交状态下的泄露检查：标准答案、正确答案卡、他人坐标。
    // 玩家视角不得出现标准答案名称；主持人视角按设计可见题目名称（管理端可信），
    // 只要求结束前不出现结果卡。
    for (const page of [desktopPage, mobilePage, idlePage]) {
      await expect(page.getByText(QUESTION_NAME)).toHaveCount(0);
    }
    for (const page of [desktopPage, mobilePage, idlePage, hostPage]) {
      await expect(page.getByText('本题正确答案')).toHaveCount(0);
      await expect(page.getByText('答案与提交位置')).toHaveCount(0);
    }
    await expect(hostPage.getByText('答题中 · 答案未公开')).toBeVisible();
    // 他人坐标在结束前不可见（结果阶段才可见，见下方反转断言）。
    await expect(
      desktopPage.getByText(mobileCoordinate),
    ).toHaveCount(0);
    await expect(
      mobilePage.getByText(desktopCoordinate),
    ).toHaveCount(0);
    const answerPreview = desktopAfterSubmit.currentQuestion;
    expect(answerPreview?.locationName).toBeNull();
    expect(answerPreview?.answer).toBeNull();
    expect(answerPreview?.revealed).toBe(false);

    const answerFromHost = await sessionJson(hostPage, code);
    expect(answerFromHost.role).toBe('admin');
    expect(answerFromHost.currentQuestion?.locationName).toBeNull();
    expect(answerFromHost.currentQuestion?.answer).toBeNull();
    expect(JSON.stringify(answerFromHost).includes(QUESTION_NAME)).toBe(false);

    // ---------- 主持手动结束本题 ----------
    await endQuestionFromHost(hostPage);

    const results = await resultsJson(desktopPage, code);
    expect(results.phase).toBe('question_result');
    expect(results.questionId).toBe(answerPreview?.id);
    expect(results.question.locationName).toBe(QUESTION_NAME);
    expect(results.question.description).toBe(QUESTION_DESCRIPTION);
    expect(results.question.answer).not.toBeNull();
    expect(results.answeredCount).toBe(2);
    expect(results.playerCount).toBe(3);
    expect(results.unansweredPlayers.map((player) => player.nickname)).toContain(
      PLAYER_THREE,
    );

    const answerCoordinate = formatCoordinates(
      results.question.answer!.lng,
      results.question.answer!.lat,
    );

    // 结束前“他人坐标不可见”的断言在结果阶段必须反转：他人坐标现在可见。
    const desktopSubmission = results.submissions.find(
      (item) => item.playerId === desktopAfterSubmit.me?.playerId,
    );
    const mobileSubmission = results.submissions.find(
      (item) => item.playerId === mobileAfterSubmit.me?.playerId,
    );
    expect(desktopSubmission, '结果应包含桌面玩家真实提交').toBeTruthy();
    expect(mobileSubmission, '结果应包含手机玩家真实提交').toBeTruthy();

    // 结果里的坐标必须等于本人真实提交（提交响应 + UI 选点）。
    const desktopSubmitBody = submitResponses.find(
      (item) => item.playerId === desktopAfterSubmit.me?.playerId,
    );
    const mobileSubmitBody = submitResponses.find(
      (item) => item.playerId === mobileAfterSubmit.me?.playerId,
    );
    expect(desktopSubmitBody, '应捕获到桌面玩家真实提交响应').toBeTruthy();
    expect(mobileSubmitBody, '应捕获到手机玩家真实提交响应').toBeTruthy();
    expect(desktopSubmission!.answer).toEqual({
      lat: desktopSubmitBody!.submission.lat,
      lng: desktopSubmitBody!.submission.lng,
    });
    expect(mobileSubmission!.answer).toEqual({
      lat: mobileSubmitBody!.submission.lat,
      lng: mobileSubmitBody!.submission.lng,
    });
    expect(
      formatCoordinates(
        desktopSubmission!.answer.lng,
        desktopSubmission!.answer.lat,
      ),
    ).toBe(desktopCoordinate);
    expect(
      formatCoordinates(mobileSubmission!.answer.lng, mobileSubmission!.answer.lat),
    ).toBe(mobileCoordinate);

    const cases = [
      {
        page: desktopPage,
        label: '桌面 1280x800',
        mine: desktopSubmission!,
        other: mobileSubmission!,
        screenshotName: 'player-result-desktop-1280x800',
      },
      {
        page: mobilePage,
        label: '手机 390x844',
        mine: mobileSubmission!,
        other: desktopSubmission!,
        screenshotName: 'player-result-mobile-390x844',
      },
    ];

    for (const scenario of cases) {
      const { page, label, mine } = scenario;
      await expect(page.getByText('我的本题得分')).toBeVisible({
        timeout: 30_000,
      });
      await expectNoDeveloperCopy(page, `${label} 玩家结果页`);
      await expectMapAttribution(page);

      // 1) 单图 + 图片真实加载 + 图片在上、答案在下。
      await expect
        .poll(async () => (await resultGeometry(page)).imageCount, {
          timeout: 30_000,
        })
        .toBe(1);
      const geometry = await resultGeometry(page);
      expect(geometry.image, `${label} 应有独立题目图片`).not.toBeNull();
      expect(geometry.image!.complete).toBe(true);
      expect(geometry.image!.naturalWidth).toBeGreaterThan(0);
      expect(geometry.image!.src).toBe(results.question.imageUrl);
      expect(geometry.mapCard, `${label} 应有答案地图卡`).not.toBeNull();
      expect(geometry.answerCard, `${label} 应有答案文字卡`).not.toBeNull();

      await expect(page.locator('main img').first()).toBeVisible();
      expect(
        geometry.image!.bottom,
        `${label} 题目图片底边应不晚于答案地图卡顶边`,
      ).toBeLessThanOrEqual(geometry.mapCard!.top + 0.5);
      expect(
        geometry.image!.bottom,
        `${label} 题目图片底边应不晚于答案文字卡顶边`,
      ).toBeLessThanOrEqual(geometry.answerCard!.top + 0.5);
      expect(
        geometry.image!.top,
        `${label} 题目图片应位于地图卡之上`,
      ).toBeLessThan(geometry.mapCard!.top);
      expect(
        geometry.image!.top,
        `${label} 题目图片应位于答案文字卡之上`,
      ).toBeLessThan(geometry.answerCard!.top);

      // 标记数量 = 1 个标准答案 + 全部已提交玩家（本人提交在列表内）。
      expect(geometry.markerCount, `${label} 地图标记数量`).toBe(
        1 + results.submissions.length,
      );

      // 2) 标准答案与本人提交信息可见且与真实数据一致。
      const answerCard = page
        .locator('[data-slot="card"]')
        .filter({ hasText: '本题正确答案' });
      const mapCard = page
        .locator('[data-slot="card"]')
        .filter({ hasText: '答案与提交位置' });
      await expect(answerCard).toBeVisible();
      await expect(
        mapCard.getByText(
          '绿点为正确答案，我的提交为高亮数字标记，其他玩家为普通数字标记',
        ),
      ).toBeVisible();
      await expect(mapCard.getByText('我的提交', { exact: true })).toBeVisible();
      await expect(page.getByText(QUESTION_NAME, { exact: true })).toBeVisible();
      await expect(page.getByText(QUESTION_DESCRIPTION)).toBeVisible();
      await expect(answerCard.getByText(answerCoordinate)).toBeVisible();
      await expect(answerCard.getByText('我的提交')).toBeVisible();
      await expect(
        answerCard.getByText(
          formatCoordinates(mine.answer.lng, mine.answer.lat),
        ),
      ).toBeVisible();
      await expect(
        answerCard.getByText(`距正确答案 ${formatDistance(mine.distanceKm)}`),
      ).toBeVisible();
      await expect(answerCard.getByText('我的本题得分')).toBeVisible();
      await expect(
        answerCard.getByText(formatScore(mine.score), { exact: true }),
      ).toBeVisible();

      // 3) 他人坐标在结果阶段可见（与结束前的不可见形成对照）。
      await expect(
        page.getByText(
          formatCoordinates(scenario.other.answer.lng, scenario.other.answer.lat),
        ),
      ).toBeVisible();
      await expect(page.getByText(/未提交：.*黑岩/)).toBeVisible();

      // 图片必须真正可见（缓存命中时也要淡入完成），而不是只有 complete 标记。
      await expectImageRendered(page, label);

      // 截图前清空 toast：等它正常淡出，不用截图掩盖遮挡。
      await waitForNoToasts(page);
      const shot = await captureResultScreenshot(
        page,
        testInfo,
        scenario.screenshotName,
        { stretchToContent: scenario.screenshotName.includes('mobile') },
      );
      expect(shot.startsWith(`${ARTIFACT_DIR}/`)).toBe(true);
      screenshotPaths.push(shot);

      // 几何证据写入 annotation，便于验收文档引用。
      testInfo.annotations.push(
        {
          type: `${label} 图片数/地图标记数`,
          description: `${geometry.imageCount} / ${geometry.markerCount}`,
        },
        {
          type: `${label} 图片底边`,
          description: `${geometry.image!.bottom.toFixed(1)}px`,
        },
        {
          type: `${label} 地图卡顶边`,
          description: `${geometry.mapCard!.top.toFixed(1)}px`,
        },
        {
          type: `${label} 答案卡顶边`,
          description: `${geometry.answerCard!.top.toFixed(1)}px`,
        },
      );
    }

    // ---------- 未作答分支 ----------
    await expect(
      idlePage.getByText('本题未作答，按 0 分计入本场总分。'),
    ).toBeVisible({ timeout: 30_000 });
    await expectNoDeveloperCopy(idlePage, '未作答玩家结果页');
    await expectMapAttribution(idlePage);
    const idleGeometry = await resultGeometry(idlePage);
    expect(idleGeometry.imageCount).toBe(1);
    expect(idleGeometry.image!.complete).toBe(true);
    expect(idleGeometry.image!.naturalWidth).toBeGreaterThan(0);
    expect(idleGeometry.image!.bottom).toBeLessThanOrEqual(
      idleGeometry.mapCard!.top + 0.5,
    );
    expect(idleGeometry.image!.bottom).toBeLessThanOrEqual(
      idleGeometry.answerCard!.top + 0.5,
    );
    // 未作答不增加标记：1 个标准答案 + 2 位已提交玩家。
    expect(idleGeometry.markerCount).toBe(1 + results.submissions.length);
    testInfo.annotations.push({
      type: '未作答 图片数/地图标记数',
      description: `${idleGeometry.imageCount} / ${idleGeometry.markerCount}`,
    });

    await expectImageRendered(idlePage, '未作答 390x844');

    const idleAnswerCard = idlePage
      .locator('[data-slot="card"]')
      .filter({ hasText: '本题正确答案' });
    const idleMapCard = idlePage
      .locator('[data-slot="card"]')
      .filter({ hasText: '答案与提交位置' });
    await expect(idleAnswerCard.getByText('本题未作答，按 0 分计入本场总分。')).toBeVisible();
    await expect(idleAnswerCard.getByText('我的本题得分')).toHaveCount(0);
    // 未作答不伪造本人坐标与距离，也不在地图图例/提示里声称有“我的提交”。
    await expect(idleAnswerCard.getByText(/距正确答案/)).toHaveCount(0);
    await expect(idleMapCard.getByText('我的提交')).toHaveCount(0);
    await expect(
      idleMapCard.getByText('绿点为正确答案，数字为玩家提交位置'),
    ).toBeVisible();
    await expect(idlePage.getByText(QUESTION_NAME, { exact: true })).toBeVisible();
    await expect(idleAnswerCard.getByText(answerCoordinate)).toBeVisible();
    await waitForNoToasts(idlePage);
    const idleShot = await captureResultScreenshot(
      idlePage,
      testInfo,
      'player-result-unanswered-390x844',
      { stretchToContent: true },
    );
    expect(idleShot.startsWith(`${ARTIFACT_DIR}/`)).toBe(true);
    screenshotPaths.push(idleShot);
    for (const shot of screenshotPaths) {
      // 截图只允许落在 ignored 的 test-results 目录，且均为无 Key 的玩家结果页。
      expect(shot).toContain('test-results/e2e-artifacts');
    }

    expect(externalMapRequests, '浏览器不得直接访问 MapTiler 3650').toEqual([]);
    expect(pageErrors, '页面不应有未处理异常').toEqual([]);
    expect(screenshotPaths.length).toBe(3);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
