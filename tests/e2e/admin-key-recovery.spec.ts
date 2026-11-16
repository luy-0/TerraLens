import { expect, test, type BrowserContext } from '@playwright/test';
import { createRoomViaUI } from './utils';

test.describe('管理 Key 恢复', () => {
  test('首页仅凭 Key 恢复、错误 Key 拒绝、刷新保持、跨管理页导航且 Key 不入 URL/存储', async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);

    const hostContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'zh-CN',
    });
    const otherRoomContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'zh-CN',
    });
    const recoveringContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'zh-CN',
    });
    const contexts = [hostContext, otherRoomContext, recoveringContext];
    const hostPage = await hostContext.newPage();
    const otherRoomPage = await otherRoomContext.newPage();
    const recoveringPage = await recoveringContext.newPage();

    try {
      // 先在各自上下文创建两个真实房间，拿到各自的 Key。
      const { code, key } = await createRoomViaUI(hostPage);
      const { code: otherCode } = await createRoomViaUI(otherRoomPage);
      expect(otherCode).not.toBe(code);

      // 1) 首页只填 Key，不需要房间号即可恢复到所属房间。
      await recoveringPage.goto('/');
      await expect(
        recoveringPage.getByText('恢复主持人', { exact: true }),
      ).toBeVisible();
      // 仅应有一个 Key 输入框，不存在房间号输入。
      const keyInput = recoveringPage.getByLabel('管理 Key');
      await expect(keyInput).toHaveCount(1);
      // 旧首页恢复主持人所需的房间号输入框（#manage-code）已移除。
      await expect(recoveringPage.locator('#manage-code')).toHaveCount(0);
      // 恢复表单内只有管理 Key 一个输入框。
      await expect(
        recoveringPage.locator('form:has(#manage-key) input'),
      ).toHaveCount(1);
      await keyInput.fill(key);
      await recoveringPage.getByRole('button', { name: '恢复管理权限' }).click();
      await recoveringPage.waitForURL(new RegExp(`/manage/${code}$`));
      await expect(
        recoveringPage.getByRole('heading', { name: /题目顺序/ }),
      ).toBeVisible();

      // Key 不进入 URL。
      expect(recoveringPage.url().includes(key)).toBe(false);
      // Key 不进入 localStorage / sessionStorage。
      const stored = await recoveringPage.evaluate(() => ({
        local: JSON.stringify(localStorage),
        session: JSON.stringify(sessionStorage),
      }));
      expect(stored.local.includes(key)).toBe(false);
      expect(stored.session.includes(key)).toBe(false);

      // 2) 刷新后管理权限保持（Cookie 生效）。
      await recoveringPage.reload();
      await expect(
        recoveringPage.getByRole('heading', { name: /题目顺序/ }),
      ).toBeVisible();
      await expect(
        recoveringPage.getByText('需要管理权限'),
      ).toHaveCount(0);

      // 3) 从别的 manage 页面输入 Key，会导航到 Key 所属房间。
      await recoveringPage.goto(`/manage/${otherCode}`);
      await expect(
        recoveringPage.getByText('需要管理权限'),
      ).toBeVisible();
      await recoveringPage.getByLabel('管理 Key').fill(key);
      await recoveringPage.getByRole('button', { name: '验证并进入' }).click();
      await recoveringPage.waitForURL(new RegExp(`/manage/${code}$`));
      await expect(
        recoveringPage.getByRole('heading', { name: /题目顺序/ }),
      ).toBeVisible();
      expect(recoveringPage.url().includes(otherCode)).toBe(false);
      expect(recoveringPage.url().includes(key)).toBe(false);

      // 4) 错误 Key：401 且停留在恢复页并提示，不签发管理权限。
      const wrongContext: BrowserContext = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        locale: 'zh-CN',
      });
      contexts.push(wrongContext);
      const wrongPage = await wrongContext.newPage();
      await wrongPage.goto('/');
      await wrongPage.getByLabel('管理 Key').fill('x'.repeat(43));
      await wrongPage.getByRole('button', { name: '恢复管理权限' }).click();
      await expect(
        wrongPage.getByText('管理 Key 不正确。'),
      ).toBeVisible();
      expect(new URL(wrongPage.url()).pathname).toBe('/');
      expect(wrongPage.url().includes('/manage/')).toBe(false);

      // 错误 Key 之后访问该房间管理页仍需授权。
      await wrongPage.goto(`/manage/${code}`);
      await expect(
        wrongPage.getByText('需要管理权限'),
      ).toBeVisible();

      await recoveringPage.screenshot({
        path: testInfo.outputPath('admin-key-recovery.png'),
        fullPage: true,
      });
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
});
