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

  it("不再渲染四个 FeatureChip，并保留主要说明", () => {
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
    expect(
      screen.getByText(/每题按距离评分，房主手动推进/),
    ).toBeTruthy();
    expect(screen.getByText("恢复主持人")).toBeTruthy();
    expect(screen.getByText("创建房间")).toBeTruthy();
  });
});
