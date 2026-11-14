import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { ARTIFACT_DIR } from './env';

export const PLAYER_ONE = '山风';
export const PLAYER_TWO = '海雾';
export const PLAYER_THREE = '黑岩';

export const GPS_IMAGE = path.join(process.cwd(), 'tests/e2e/fixtures/gps.jpg');
export const NO_GPS_IMAGE = path.join(
  process.cwd(),
  'tests/e2e/fixtures/no-gps.jpg',
);

export const GPS_ANSWER = { lat: 35.4, lng: 104.6 };

export async function createRoomViaUI(
  page: Page,
): Promise<{ code: string; key: string }> {
  await page.goto('/');
  await page.getByRole('button', { name: '创建新房间' }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  try {
    await expect(
      dialog.getByText('房间已创建，请保存管理 Key'),
    ).toBeVisible();
    const key = await dialog.locator('input[readonly]').inputValue();
    expect(key.length).toBeGreaterThanOrEqual(20);
    await dialog.getByRole('button', { name: '我已保存，进入准备' }).click();
    await page.waitForURL(/\/manage\/\d{6}$/);
    const code = new URL(page.url()).pathname.split('/').pop() ?? '';
    expect(code).toMatch(/^\d{6}$/);
    // Deliberately avoid printing the management key; only assert it is not in URL.
    expect(page.url().includes(key)).toBe(false);
    return { code, key };
  } catch (error) {
    // 失败快照不得包含 Key：先离开含有 Key 的页面，再抛出原错误。
    if (await dialog.isVisible().catch(() => false)) {
      await page.goto('about:blank').catch(() => undefined);
    }
    throw error;
  }
}

export async function addQuestionViaUI(
  page: Page,
  options: {
    name: string;
    description: string;
    note: string;
    filePath: string;
    hasGps: boolean;
    lat: number;
    lng: number;
  },
): Promise<void> {
  await page.getByRole('button', { name: '新增题目' }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await expect(
    dialog.getByRole('heading', { name: /编辑题目/ }),
  ).toBeVisible();

  await dialog.locator('input[type="file"]').setInputFiles(options.filePath);
  if (options.hasGps) {
    await expect(
      dialog.getByText('已从 EXIF 读取坐标，请核对后确认地点名称'),
    ).toBeVisible({ timeout: 20_000 });
  } else {
    await expect(
      dialog.getByText('未检测到 EXIF GPS，请在地图上手动选点'),
    ).toBeVisible({ timeout: 20_000 });
  }

  await dialog.getByLabel('地点名称').fill(options.name);
  await dialog.getByLabel('题目说明').fill(options.description);
  await dialog.getByLabel('内部备注').fill(options.note);
  if (!options.hasGps) {
    await dialog.getByLabel('纬度').fill(String(options.lat));
    await dialog.getByLabel('经度').fill(String(options.lng));
  }

  const save = dialog.getByRole('button', { name: '保存并设为就绪' });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText(options.name, { exact: true })).toBeVisible();
}

export async function openShareDialog(
  page: Page,
  code: string,
): Promise<{ dialog: ReturnType<Page['locator']>; shareUrl: string }> {
  await page.getByRole('button', { name: '分享' }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await expect(dialog.getByText('分享房间', { exact: true })).toBeVisible();
  const shareUrl =
    (await dialog.locator('p[title]').getAttribute('title'))?.trim() ?? '';
  expect(shareUrl).toContain(`/join/${code}`);
  await expect(
    dialog.locator(`svg[aria-label="加入房间 ${code} 的二维码"]`),
  ).toBeVisible();
  return { dialog, shareUrl };
}

export async function closeTopDialog(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-slot="dialog-content"]')).toBeHidden();
}

export async function joinAsPlayer(
  page: Page,
  code: string,
  nickname: string,
): Promise<void> {
  await page.goto(`/join/${code}`);
  await expect(page.getByLabel('昵称')).toBeVisible();
  await page.getByLabel('昵称').fill(nickname);
  await page.getByRole('button', { name: '加入房间' }).click();
  await page.waitForURL(new RegExp(`/room/${code}$`));
  await expect(page.getByText('已加入，等待主持人开始')).toBeVisible();
}

export async function waitForMap(page: Page): Promise<void> {
  const canvas = page.locator('.maplibregl-canvas').first();
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('地图无法加载')).toHaveCount(0);
  await expect
    .poll(
      async () => {
        const box = await canvas.boundingBox();
        return box ? Math.round(box.width * box.height) : 0;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(20_000);
}

export async function clickMap(
  page: Page,
  offset: { x: number; y: number } = { x: 0, y: 0 },
): Promise<string> {
  await waitForMap(page);
  const canvas = page.locator('.maplibregl-canvas').first();
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('地图 canvas 没有可点击区域');
  await page.mouse.click(
    box.x + box.width / 2 + offset.x,
    box.y + box.height / 2 + offset.y,
  );
  const coordinate = page.getByTestId('player-selected-coordinate');
  await expect(coordinate).toBeVisible({ timeout: 10_000 });
  const text = (await coordinate.textContent())?.trim() ?? '';
  expect(text).toMatch(/^-?\d+\.\d+, -?\d+\.\d+$/);
  return text;
}

export async function submitFirstAnswer(page: Page): Promise<void> {
  await page.getByRole('button', { name: '确认提交' }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await expect(dialog.getByText('确认提交这个位置？')).toBeVisible();
  await dialog.getByRole('button', { name: '确认提交' }).click();
  await expect(page.getByRole('button', { name: '已提交' })).toBeVisible({
    timeout: 15_000,
  });
}

export async function submitUpdatedAnswer(page: Page): Promise<void> {
  await page.getByRole('button', { name: '更新答案' }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await expect(dialog.getByText('更新答案位置？')).toBeVisible();
  await dialog.getByRole('button', { name: '确认更新' }).click();
  await expect(page.getByRole('button', { name: '已提交' })).toBeVisible({
    timeout: 15_000,
  });
}

export async function selectedCoordinate(page: Page): Promise<string> {
  const coordinate = page.getByTestId('player-selected-coordinate');
  await expect(coordinate).toBeVisible();
  return (await coordinate.textContent())?.trim() ?? '';
}

export async function expectNoText(page: Page, text: string): Promise<void> {
  await expect(page.getByText(text)).toHaveCount(0);
}

export async function screenshot(
  page: Page,
  testInfo: TestInfo,
  name: string,
  fullPage = true,
): Promise<string> {
  await mkdir(ARTIFACT_DIR, { recursive: true });
  const file = path.join(ARTIFACT_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  await testInfo.attach(name, { path: file, contentType: 'image/png' });
  return file;
}
