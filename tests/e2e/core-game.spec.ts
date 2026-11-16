import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  addQuestionViaUI,
  closeTopDialog,
  clickMap,
  createRoomViaUI,
  GPS_ANSWER,
  GPS_IMAGE,
  joinAsPlayer,
  NO_GPS_IMAGE,
  openShareDialog,
  PLAYER_ONE,
  PLAYER_THREE,
  PLAYER_TWO,
  screenshot,
  submitFirstAnswer,
  submitUpdatedAnswer,
  waitForMap,
} from './utils';

async function endQuestionFromHost(page: Page): Promise<void> {
  await page.getByRole('button', { name: '结束本题' }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await expect(dialog.getByText('提前结束本题？')).toBeVisible();
  await dialog.getByRole('button', { name: '结束本题' }).click();
  await expect(page.getByText('本题已结算')).toBeVisible({ timeout: 15_000 });
}

test('真实浏览器完整游戏：主持+3玩家/双手机视口、地图提交/修改、刷新恢复、倒计时、零分排名与历史隔离', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(200_000);
  if (!baseURL) throw new Error('Playwright baseURL 未配置');

  const hostContext = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    locale: 'zh-CN',
  });
  const playerOneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const playerTwoContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: 'zh-CN',
  });
  const playerThreeContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: 'zh-CN',
  });
  const contexts: BrowserContext[] = [
    hostContext,
    playerOneContext,
    playerTwoContext,
    playerThreeContext,
  ];
  const hostPage = await hostContext.newPage();
  const playerOnePage = await playerOneContext.newPage();
  const playerTwoPage = await playerTwoContext.newPage();
  const playerThreePage = await playerThreeContext.newPage();
  const pageErrors: string[] = [];
  const externalMapRequests: string[] = [];
  const imageStatuses: number[] = [];
  const tileStatuses: number[] = [];

  for (const page of [hostPage, playerOnePage, playerTwoPage, playerThreePage]) {
    page.on('pageerror', (error) => {
      pageErrors.push(`${page.url()}: ${error.message}`);
    });
    page.on('request', (request) => {
      if (request.url().includes(':3650')) {
        externalMapRequests.push(request.url());
      }
    });
  }
  playerOnePage.on('response', (response) => {
    const url = response.url();
    if (url.includes('/api/images/')) imageStatuses.push(response.status());
    if (url.includes('/map-tiles/')) tileStatuses.push(response.status());
  });

  try {
    const { code, key } = await createRoomViaUI(hostPage);
    await expect(
      hostPage.getByRole('heading', { name: /题目顺序/ }),
    ).toBeVisible();

    const firstDescription = '第一题公开说明 · 仅玩家可见';
    const firstNote = 'HOST_ONLY_NOTE_ONE_DO_NOT_LEAK';
    const secondDescription = '第二题公开说明 · 仅玩家可见';
    const secondNote = 'HOST_ONLY_NOTE_TWO_DO_NOT_LEAK';
    const firstQuestion = '测试地点 GPS';
    const secondQuestion = '测试地点 无GPS';

    await addQuestionViaUI(hostPage, {
      name: firstQuestion,
      description: firstDescription,
      note: firstNote,
      filePath: GPS_IMAGE,
      hasGps: true,
      lat: GPS_ANSWER.lat,
      lng: GPS_ANSWER.lng,
    });
    await screenshot(hostPage, testInfo, 'manage-first-question');

    await addQuestionViaUI(hostPage, {
      name: secondQuestion,
      description: secondDescription,
      note: secondNote,
      filePath: NO_GPS_IMAGE,
      hasGps: false,
      lat: GPS_ANSWER.lat,
      lng: GPS_ANSWER.lng,
    });

    // 顺序按钮真实可用；随后恢复 GPS 题为第一题。
    const firstItem = hostPage
      .getByRole('listitem')
      .filter({ hasText: firstQuestion });
    const secondItem = hostPage
      .getByRole('listitem')
      .filter({ hasText: secondQuestion });
    await expect(firstItem).toBeVisible();
    await expect(secondItem).toBeVisible();
    await firstItem.getByRole('button', { name: '下移题目' }).click();
    await expect
      .poll(async () =>
        firstItem.evaluate(
          (el) => el.previousElementSibling?.textContent?.includes('测试地点 无GPS') ?? false,
        ),
      )
      .toBe(true);
    await firstItem.getByRole('button', { name: '上移题目' }).click();
    await expect
      .poll(async () => firstItem.evaluate((el) => el.previousElementSibling === null))
      .toBe(true);

    // 公开说明与内部备注是两个独立字段。
    await firstItem.getByRole('button', { name: '编辑题目' }).click();
    const editor = hostPage.locator('[data-slot="dialog-content"]');
    await expect(editor.getByLabel('地点简介')).toHaveValue(firstDescription);
    await expect(editor.getByLabel('内部备注')).toHaveValue(firstNote);
    await closeTopDialog(hostPage);

    // 作答时长使用真实 UI 配置（非固定 60）；题数由已选题目列表派生，
    // 当前已添加并选中 2 道题，因此本场就是 2 题，不再填写“计划题数”。
    await hostPage.getByLabel('自定义每题秒数').fill('25');
    await hostPage.getByRole('button', { name: '保存设置' }).click();
    await expect(hostPage.getByText('每题 25 秒')).toBeVisible();
    await expect(hostPage.getByText('已就绪 2 / 2 题').first()).toBeVisible();

    const share = await openShareDialog(hostPage, code);
    expect(new URL(share.shareUrl).pathname).toBe(`/join/${code}`);
    expect(share.shareUrl.includes(code)).toBe(true);
    expect(share.shareUrl.includes(key)).toBe(false);
    await screenshot(hostPage, testInfo, 'manage-share-qr');
    await closeTopDialog(hostPage);

    await hostPage
      .getByRole('button', { name: '创建本场并等待玩家' })
      .click();
    await expect(
      hostPage.getByText('等待玩家加入', { exact: true }),
    ).toBeVisible();

    await joinAsPlayer(playerOnePage, code, PLAYER_ONE);
    await joinAsPlayer(playerTwoPage, code, PLAYER_TWO);
    await joinAsPlayer(playerThreePage, code, PLAYER_THREE);
    await expect(hostPage.getByText(/已加入 3 位玩家/)).toBeVisible();

    await hostPage.getByRole('button', { name: '开始本场' }).click();
    // 答题已开始以题目图片可见为判定；地点简介只在结果阶段展示。
    await expect(
      playerOnePage.locator('img[alt="第 1 题图片"]').first(),
    ).toBeVisible({ timeout: 30_000 });
    for (const page of [hostPage, playerOnePage, playerTwoPage, playerThreePage]) {
      await expect(page.getByText(firstDescription)).toHaveCount(0);
    }
    await expect(playerOnePage.getByText(firstNote)).toHaveCount(0);
    await expect(playerTwoPage.getByText(firstNote)).toHaveCount(0);

    await expect
      .poll(() => imageStatuses.filter((status) => status === 200).length, {
        timeout: 30_000,
      })
      .toBeGreaterThan(0);
    await expect
      .poll(() => tileStatuses.filter((status) => status === 200).length, {
        timeout: 30_000,
      })
      .toBeGreaterThan(0);

    for (const assetPath of [
      '/maps/maptiler-light-zh.json',
      '/maps/maptiler-dark-zh.json',
      '/maps/china-provinces.geojson',
    ]) {
      const response = await playerOnePage.request.get(
        `${baseURL}${assetPath}`,
      );
      expect(response.status(), assetPath).toBe(200);
      expect((await response.body()).byteLength).toBeGreaterThan(100);
    }
    await waitForMap(playerOnePage);
    await waitForMap(playerTwoPage);

    const firstCoordinate = await clickMap(playerOnePage);
    await screenshot(playerOnePage, testInfo, 'player-q1-map-selected', false);
    await submitFirstAnswer(playerOnePage);

    await playerOnePage.reload();
    await expect(
      playerOnePage.locator('img[alt="第 1 题图片"]').first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(playerOnePage.getByText(firstDescription)).toHaveCount(0);
    await expect(playerOnePage.getByTestId('player-selected-coordinate')).toHaveText(
      firstCoordinate,
    );

    const secondCoordinate = await clickMap(playerOnePage, { x: 36, y: 22 });
    expect(secondCoordinate).not.toBe(firstCoordinate);
    await submitUpdatedAnswer(playerOnePage);
    await playerOnePage.reload();
    await expect(
      playerOnePage.locator('img[alt="第 1 题图片"]').first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(playerOnePage.getByText(firstDescription)).toHaveCount(0);
    await expect(playerOnePage.getByTestId('player-selected-coordinate')).toHaveText(
      secondCoordinate,
    );
    await expect(playerOnePage.getByText(firstNote)).toHaveCount(0);

    // 第 2 位手机玩家也提交第 1 题；第 3 位玩家全程零作答。
    await clickMap(playerTwoPage);
    await submitFirstAnswer(playerTwoPage);

    // 手动结束第 1 题；结果页不自动推进。
    await endQuestionFromHost(hostPage);
    await hostPage.waitForTimeout(1_500);
    await expect(hostPage.getByText('本题已结算')).toBeVisible();
    await expect(hostPage.getByRole('button', { name: '下一题' })).toBeVisible();
    await expect(playerOnePage.getByText(firstQuestion, { exact: true })).toBeVisible();
    await expect(playerOnePage.getByText(firstDescription)).toBeVisible();
    await expect(playerOnePage.getByText('我的本题得分')).toBeVisible();
    await expect(playerTwoPage.getByText(/未提交：黑岩/)).toBeVisible();
    await screenshot(playerOnePage, testInfo, 'player-q1-result');

    // 玩家 1 断网，主持人推进到第 2 题；恢复后 SSE 重连/轮询补齐。
    await playerOneContext.setOffline(true);
    await hostPage.getByRole('button', { name: '下一题' }).click();
    await expect(
      hostPage.locator('img[alt="第 2 题图片"]').first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(hostPage.getByText(secondDescription)).toHaveCount(0);
    await playerOneContext.setOffline(false);
    await expect(
      playerOnePage.locator('img[alt="第 2 题图片"]').first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(playerOnePage.getByText(secondDescription)).toHaveCount(0);
    await expect(
      playerTwoPage.locator('img[alt="第 2 题图片"]').first(),
    ).toBeVisible();
    await expect(playerTwoPage.getByText(secondDescription)).toHaveCount(0);
    await expect(
      playerThreePage.locator('img[alt="第 2 题图片"]').first(),
    ).toBeVisible();
    await expect(playerThreePage.getByText(secondDescription)).toHaveCount(0);
    await expect(
      playerOnePage.getByLabel(/已同步|正在重连/).first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(playerOnePage.getByText(/00:\d{2}/).first()).toBeVisible();

    const q2Coordinate = await clickMap(playerOnePage);
    await submitFirstAnswer(playerOnePage);
    await expect(playerOnePage.getByText(secondNote)).toHaveCount(0);

    // 不点击任何推进按钮：等待服务端 deadline 自动结算第 2 题。
    await expect(hostPage.getByText('本题已结算')).toBeVisible({
      timeout: 40_000,
    });
    await expect(
      hostPage.getByRole('button', { name: '查看总成绩并结束' }),
    ).toBeVisible();
    await expect(playerOnePage.getByText(secondQuestion, { exact: true })).toBeVisible();
    await expect(playerOnePage.getByText(secondDescription)).toBeVisible();
    await screenshot(playerOnePage, testInfo, 'player-q2-result');

    await hostPage.getByRole('button', { name: '查看总成绩并结束' }).click();
    await expect(
      hostPage.getByText(/本场总成绩/),
    ).toBeVisible();
    const rankingRowOne = hostPage
      .getByRole('listitem')
      .filter({ hasText: PLAYER_ONE })
      .first();
    const rankingRowTwo = hostPage
      .getByRole('listitem')
      .filter({ hasText: PLAYER_TWO })
      .first();
    const rankingRowThree = hostPage
      .getByRole('listitem')
      .filter({ hasText: PLAYER_THREE })
      .first();
    await expect(rankingRowOne).toContainText('作答 2 题');
    await expect(rankingRowTwo).toContainText('作答 1 题');
    await expect(rankingRowThree).toContainText('作答 0 题');
    await expect(rankingRowThree).toContainText('0 分');
    await screenshot(hostPage, testInfo, 'host-ranking-zero-player');

    await expect(hostPage.getByText(/第 1 场/).first()).toBeVisible();
    await hostPage.getByRole('button', { name: '查看详情' }).first().click();
    const historyDialog = hostPage.locator('[data-slot="dialog-content"]');
    await expect(
      historyDialog.getByText('第 1 场历史详情'),
    ).toBeVisible();
    await expect(historyDialog.getByText('分数已固化')).toBeVisible();
    await screenshot(hostPage, testInfo, 'host-history-detail');
    await closeTopDialog(hostPage);

    // 再开一赛：新赛次为空场；快速手动结算后历史仍保留第 1 场。
    await hostPage.getByRole('button', { name: '再开一赛' }).click();
    await expect(
      hostPage.getByText('等待玩家加入', { exact: true }),
    ).toBeVisible();
    await expect(hostPage.getByText('第 2 场', { exact: true })).toBeVisible();
    await hostPage.getByRole('button', { name: '开始本场' }).click();
    await expect(
      hostPage.locator('img[alt="第 1 题图片"]').first(),
    ).toBeVisible({ timeout: 20_000 });
    // 零提交：准备期视图里 canEndQuestion=false，揭题后必须自动恢复可结束
    // （无提交时没有其他事件推动刷新，仍不能停在不可操作状态）。
    await expect(hostPage.getByText(/已提交/)).toBeVisible();
    await expect(
      hostPage.getByRole('button', { name: '结束本题' }),
    ).toBeEnabled({ timeout: 15_000 });
    await endQuestionFromHost(hostPage);
    await hostPage.getByRole('button', { name: '下一题' }).click();
    await expect(
      hostPage.locator('img[alt="第 2 题图片"]').first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(hostPage.getByText(secondDescription)).toHaveCount(0);
    await endQuestionFromHost(hostPage);
    await hostPage.getByRole('button', { name: '查看总成绩并结束' }).click();
    await expect(
      hostPage.getByText(/本场总成绩/),
    ).toBeVisible();
    await expect(hostPage.getByText(/第 1 场/).first()).toBeVisible();
    await expect(hostPage.getByText(/第 2 场/).first()).toBeVisible();
    await screenshot(hostPage, testInfo, 'host-history-isolation');

    expect(externalMapRequests, '浏览器不得直接访问 MapTiler 3650').toEqual([]);
    expect(pageErrors, '页面不应有未处理异常').toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
