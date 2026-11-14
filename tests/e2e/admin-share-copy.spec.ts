import { expect, test, type BrowserContext } from '@playwright/test';
import {
  addQuestionViaUI,
  closeTopDialog,
  createRoomViaUI,
  GPS_ANSWER,
  GPS_IMAGE,
  openShareDialog,
  screenshot,
} from './utils';

test('管理 Key 换浏览器恢复、二维码链接一致且不含 Key、复制房间保留题目', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const hostContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
  });
  const secondHostContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: 'zh-CN',
  });
  const contexts: BrowserContext[] = [hostContext, secondHostContext];
  const hostPage = await hostContext.newPage();
  const secondHostPage = await secondHostContext.newPage();

  try {
    const { code, key } = await createRoomViaUI(hostPage);
    await expect(
      hostPage.getByRole('heading', { name: /题目顺序/ }),
    ).toBeVisible();

    await addQuestionViaUI(hostPage, {
      name: '复制源题目',
      description: '复制源公开说明',
      note: 'COPY_HOST_ONLY_NOTE_DO_NOT_LEAK',
      filePath: GPS_IMAGE,
      hasGps: true,
      lat: GPS_ANSWER.lat,
      lng: GPS_ANSWER.lng,
    });

    const share = await openShareDialog(hostPage, code);
    expect(new URL(share.shareUrl).pathname).toBe(`/join/${code}`);
    expect(share.shareUrl.includes(code)).toBe(true);
    expect(share.shareUrl.includes(key)).toBe(false);
    await screenshot(hostPage, testInfo, 'admin-share-qr');
    await closeTopDialog(hostPage);

    // 换浏览器，仅凭房间号与 Key 恢复管理权限。
    await secondHostPage.goto(`/manage/${code}`);
    await expect(secondHostPage.getByText('需要管理权限')).toBeVisible();
    await secondHostPage.getByLabel('管理 Key').fill(key);
    await secondHostPage.getByRole('button', { name: '验证并进入' }).click();
    await expect(
      secondHostPage.getByRole('heading', { name: /题目顺序/ }),
    ).toBeVisible();
    expect(secondHostPage.url().includes(key)).toBe(false);
    await expect(
      secondHostPage.getByText('复制源题目', { exact: true }),
    ).toBeVisible();

    // 复制房间：新号码 / 新 Key，题目内容复制，不覆盖源房间。
    await hostPage.getByRole('button', { name: /复制房间/ }).click();
    const copyDialog = hostPage.locator('[data-slot="dialog-content"]');
    await expect(copyDialog.getByText('房间已复制')).toBeVisible();
    await copyDialog.getByRole('button', { name: '进入新房间' }).click();
    await hostPage.waitForURL(
      (url) =>
        /\/manage\/\d{6}$/.test(url.pathname) &&
        !url.pathname.endsWith(`/manage/${code}`),
    );
    const newCode = new URL(hostPage.url()).pathname.split('/').pop() ?? '';
    expect(newCode).toMatch(/^\d{6}$/);
    expect(newCode).not.toBe(code);
    expect(hostPage.url().includes(key)).toBe(false);
    const newRoomLabel = `房间号 ${newCode.split('').join(' ')}`;
    await expect(hostPage.getByLabel(newRoomLabel).first()).toBeVisible();
    await expect(
      hostPage.getByText('复制源题目', { exact: true }),
    ).toBeVisible();

    // 目标行为：进入新房间后复制弹窗必须关闭。此前在旧版本上可复现缺陷；
    // 前端修复已落盘，但用户停止测试，因此本轮未回归。关闭断言保留。
    const copyDialogStillOpen = await copyDialog.isVisible();
    if (copyDialogStillOpen) {
      // 失败快照/错误上下文不得包含 Key：先离开含 Key 的页面，再断言失败。
      await hostPage.goto('about:blank').catch(() => undefined);
      expect(
        copyDialogStillOpen,
        '进入新房间后复制弹窗未关闭（修复已落盘但本轮未回归）',
      ).toBe(false);
    }

    const copiedShare = await openShareDialog(hostPage, newCode);
    expect(new URL(copiedShare.shareUrl).pathname).toBe(`/join/${newCode}`);
    expect(copiedShare.shareUrl.includes(newCode)).toBe(true);
    expect(copiedShare.shareUrl.includes(code)).toBe(false);
    expect(copiedShare.shareUrl.includes(key)).toBe(false);
    await screenshot(hostPage, testInfo, 'copied-room-share');
    await closeTopDialog(hostPage);
    await screenshot(hostPage, testInfo, 'copied-room-manage');

    // 原房间仍存在，旧管理会话未被复制操作破坏。
    await secondHostPage.reload();
    await expect(
      secondHostPage.getByText('复制源题目', { exact: true }),
    ).toBeVisible();
    expect(secondHostPage.url()).toContain(`/manage/${code}`);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
