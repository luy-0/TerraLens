import { expect, test, type BrowserContext } from '@playwright/test';
import {
  addQuestionViaUI,
  createRoomViaUI,
  GPS_ANSWER,
  GPS_IMAGE,
} from './utils';

interface SessionAdminView {
  id: string;
  phase: string;
  phaseVersion: number;
  questionCount: number;
  settings: { answerDurationSeconds: number };
}

interface RoomAdminView {
  questionIds: string[];
}

test('等待赛次仍可改时长与题序，开始后控件禁用且服务端拒绝修改', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);

  const context: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
  });
  const page = await context.newPage();

  try {
    const { code } = await createRoomViaUI(page);
    await addQuestionViaUI(page, {
      name: '等待可改 A',
      description: '等待阶段编辑窗口 A',
      note: 'E2E_ONLY_NOTE_A',
      filePath: GPS_IMAGE,
      hasGps: true,
      lat: GPS_ANSWER.lat,
      lng: GPS_ANSWER.lng,
    });
    await addQuestionViaUI(page, {
      name: '等待可改 B',
      description: '等待阶段编辑窗口 B',
      note: 'E2E_ONLY_NOTE_B',
      filePath: GPS_IMAGE,
      hasGps: true,
      lat: GPS_ANSWER.lat,
      lng: GPS_ANSWER.lng,
    });

    // 创建等待赛次；此时尚未开赛。
    await page.getByRole('button', { name: '创建本场并等待玩家' }).click();
    await expect(page.getByText('等待玩家加入', { exact: true })).toBeVisible();

    const waitingBefore = (await (
      await page.request.get(`/api/rooms/${code}/session`)
    ).json()) as SessionAdminView;
    expect(waitingBefore.phase).toBe('waiting');
    expect(waitingBefore.settings.answerDurationSeconds).toBe(60);

    // 回到题目准备页，等待阶段作答时长仍可编辑并同步到等待赛次。
    await page.getByRole('tab', { name: '题目准备' }).click();
    const secondsInput = page.getByLabel('自定义每题秒数');
    await expect(secondsInput).toBeEnabled();
    await secondsInput.fill('45');
    const settingsResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/rooms/${code}/settings`) &&
        response.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: '保存设置' }).click();
    expect((await settingsResponsePromise).status()).toBe(200);
    await expect(page.getByText('每题 45 秒')).toBeVisible();

    const waitingAfterSettings = (await (
      await page.request.get(`/api/rooms/${code}/session`)
    ).json()) as SessionAdminView;
    expect(waitingAfterSettings.phase).toBe('waiting');
    expect(waitingAfterSettings.settings.answerDurationSeconds).toBe(45);
    expect(waitingAfterSettings.phaseVersion).toBeGreaterThan(
      waitingBefore.phaseVersion,
    );

    // 等待阶段题序仍可调整，并同步到等待赛次。
    const adminBefore = (await (
      await page.request.get(`/api/rooms/${code}/admin`)
    ).json()) as RoomAdminView;
    expect(adminBefore.questionIds).toHaveLength(2);
    const [firstId, secondId] = adminBefore.questionIds;
    const questionB = page
      .getByRole('listitem')
      .filter({ hasText: '等待可改 B' });
    await expect(questionB).toBeVisible();
    const orderResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/rooms/${code}/questions/order`) &&
        response.request().method() === 'PUT',
    );
    await questionB.getByRole('button', { name: '上移题目' }).click();
    expect((await orderResponsePromise).status()).toBe(200);

    const adminAfter = (await (
      await page.request.get(`/api/rooms/${code}/admin`)
    ).json()) as RoomAdminView;
    expect(adminAfter.questionIds).toEqual([secondId, firstId]);
    const waitingAfterReorder = (await (
      await page.request.get(`/api/rooms/${code}/session`)
    ).json()) as SessionAdminView;
    expect(waitingAfterReorder.phase).toBe('waiting');
    expect(waitingAfterReorder.questionCount).toBe(2);
    expect(waitingAfterReorder.phaseVersion).toBeGreaterThan(
      waitingAfterSettings.phaseVersion,
    );

    // 开赛后进入锁定窗口。
    await page.getByRole('tab', { name: '主持控场' }).click();
    const startResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/rooms/${code}/sessions/${waitingBefore.id}/start`) &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: '开始本场' }).click();
    expect((await startResponsePromise).status()).toBe(200);

    await page.getByRole('tab', { name: '题目准备' }).click();
    await expect(
      page.getByText('本场进行中，准备内容已锁定'),
    ).toBeVisible();
    await expect(secondsInput).toBeDisabled();
    await expect(
      page.getByRole('button', { name: '保存设置' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: '新增题目' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('listitem').last().getByRole('button', {
        name: '上移题目',
      }),
    ).toBeDisabled();

    // 绕过 UI 直接请求，服务端仍必须拒绝。
    const lockedSettings = await page.request.patch(
      `/api/rooms/${code}/settings`,
      { data: { answerDurationSeconds: 90 } },
    );
    expect(lockedSettings.status()).toBe(409);
    expect((await lockedSettings.json()).error.code).toBe('room_locked');

    const lockedOrder = await page.request.put(
      `/api/rooms/${code}/questions/order`,
      { data: { questionIds: [firstId] } },
    );
    expect(lockedOrder.status()).toBe(409);
    expect((await lockedOrder.json()).error.code).toBe('room_locked');

    // ---------- 无人提交：揭题后“结束本题”必须可用 ----------
    // 本 spec 没有任何玩家加入/提交。准备期视图里服务端返回的
    // `canEndQuestion=false`；揭题时刻一到，大屏必须重新解禁按钮，
    // 不能因为“没有任何提交事件推动刷新”而永久停在不可操作状态。
    await page.getByRole('tab', { name: '主持控场' }).click();
    const endButton = page.getByRole('button', { name: '结束本题' });
    await expect(endButton).toBeEnabled({ timeout: 20_000 });

    const endResponsePromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .endsWith(`/api/rooms/${code}/sessions/${waitingBefore.id}/end-question`) &&
        response.request().method() === 'POST',
    );
    await endButton.click();
    const confirmDialog = page.locator('[data-slot="dialog-content"]');
    await expect(confirmDialog.getByText('提前结束本题？')).toBeVisible();
    await confirmDialog.getByRole('button', { name: '结束本题' }).click();
    const endResponse = await endResponsePromise;
    expect(endResponse.status()).toBe(200);
    // 真实点击后进入本题结果页，证明零提交时 UI 不会冻住。
    await expect(page.getByText('本题已结算')).toBeVisible({ timeout: 15_000 });

    // 服务端同样已是 question_result（不是客户端伪造的阶段）。
    const settled = (await (
      await page.request.get(`/api/rooms/${code}/session`)
    ).json()) as SessionAdminView & { currentIndex: number };
    expect(settled.phase).toBe('question_result');
    expect(settled.currentIndex).toBe(0);

    await page.screenshot({
      path: testInfo.outputPath('session-lock-edit-window.png'),
      fullPage: true,
    });
  } finally {
    await context.close();
  }
});
