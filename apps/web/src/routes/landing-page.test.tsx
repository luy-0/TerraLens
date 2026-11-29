// @vitest-environment jsdom
/**
 * 首页精简验证：移除四个 FeatureChip 后不残留旧卖点文本，同时保留页面主说明。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { LandingPage } from "./landing-page";
import { ToastProvider } from "@/components/ui/toast";

const REMOVED_CHIPS = [
  "默认 60 秒 / 题",
  "六位房间号",
  "Key 不进链接与二维码",
  "同分并列",
];

describe("LandingPage", () => {
  afterEach(() => {
    cleanup();
  });

  it("不再渲染四个 FeatureChip，并保留改版后的主说明", () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <LandingPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    for (const text of REMOVED_CHIPS) {
      expect(screen.queryByText(text)).toBeNull();
    }
    expect(screen.getByText(/猜测这张照片摄于/)).toBeTruthy();
    expect(
      screen.getByText(/猜测照片的拍摄位置。根据猜测位置与正确答案之间的距离进行评分/),
    ).toBeTruthy();
    expect(screen.getByText(/无需注册，打开浏览器即可加入游戏/)).toBeTruthy();
    expect(screen.getByText("恢复主持人")).toBeTruthy();
    expect(screen.getByText("创建房间")).toBeTruthy();
  });
});
