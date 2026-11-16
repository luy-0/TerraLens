// @vitest-environment jsdom
/**
 * `ImagePanel` 加载状态的窄测试。
 *
 * 真实浏览器里图片可能早于 React 绑定 `onLoad` 就已经从缓存完成（`complete`
 * 已为 true，`load` 事件不再补发）；换题时旧 `src` 迟到的 `load` / `error`
 * 也可能落在新图片上。这两点都会导致“图片永远透明”或“错误串图”，
 * 所以这里用 jsdom + 可控的 `HTMLImageElement` 指标覆盖，不 mock 网络请求层。
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ImagePanel } from "./image-panel";

type ImageMetrics = {
  complete: boolean;
  naturalWidth: number;
  naturalHeight: number;
};

const metrics: ImageMetrics = { complete: false, naturalWidth: 0, naturalHeight: 0 };

const IMAGE_PROPS = ["complete", "naturalWidth", "naturalHeight"] as const;

describe("ImagePanel", () => {
  let originals: Partial<Record<(typeof IMAGE_PROPS)[number], PropertyDescriptor>>;

  beforeEach(() => {
    originals = {};
    for (const name of IMAGE_PROPS) {
      originals[name] = Object.getOwnPropertyDescriptor(
        HTMLImageElement.prototype,
        name,
      );
      Object.defineProperty(HTMLImageElement.prototype, name, {
        configurable: true,
        get: () => metrics[name],
      });
    }
    metrics.complete = false;
    metrics.naturalWidth = 0;
    metrics.naturalHeight = 0;
  });

  afterEach(() => {
    cleanup();
    for (const name of IMAGE_PROPS) {
      const descriptor = originals[name];
      if (descriptor) {
        Object.defineProperty(HTMLImageElement.prototype, name, descriptor);
      } else {
        delete (HTMLImageElement.prototype as unknown as Record<string, unknown>)[
          name
        ];
      }
    }
  });

  function isLoaded(element: HTMLElement): boolean {
    return element.className.includes("opacity-100");
  }

  it("缓存已 complete 时挂载即视为已加载，不依赖迟到的 load 事件", () => {
    metrics.complete = true;
    metrics.naturalWidth = 1600;
    metrics.naturalHeight = 900;

    render(<ImagePanel src="/api/images/cached" alt="缓存题目图片" />);

    const image = screen.getByRole("img") as HTMLImageElement;
    expect(image.getAttribute("src")).toBe("/api/images/cached");
    expect(isLoaded(image)).toBe(true);
    expect(document.querySelector(".image-placeholder")).toBeNull();
    // 不派发任何 load 事件也已完成，避免“缓存命中后永远透明”。
  });

  it("快速切换 src 时立即回到 loading，不沿用上一张的 loaded", () => {
    metrics.complete = true;
    metrics.naturalWidth = 1200;
    metrics.naturalHeight = 800;

    const { rerender } = render(
      <ImagePanel src="/api/images/first" alt="第一题图片" />,
    );
    expect(isLoaded(screen.getByRole("img"))).toBe(true);

    // 第二张图片尚未就绪：新 src 必须马上显示占位，而不是沿用旧结论。
    metrics.complete = false;
    metrics.naturalWidth = 0;
    metrics.naturalHeight = 0;
    rerender(<ImagePanel src="/api/images/second" alt="第二题图片" />);

    const second = screen.getByRole("img") as HTMLImageElement;
    expect(second.getAttribute("src")).toBe("/api/images/second");
    expect(isLoaded(second)).toBe(false);
    expect(document.querySelector(".image-placeholder")).not.toBeNull();

    // 新图片真实完成后再变为 loaded。
    metrics.complete = true;
    metrics.naturalWidth = 1000;
    metrics.naturalHeight = 1000;
    act(() => {
      second.dispatchEvent(new Event("load"));
    });
    expect(isLoaded(screen.getByRole("img"))).toBe(true);
    expect(document.querySelector(".image-placeholder")).toBeNull();
  });

  it("旧 src 迟到的 load / error 事件不会污染当前图片", () => {
    const { rerender } = render(
      <ImagePanel src="/api/images/stale" alt="旧图片" />,
    );
    const staleImage = screen.getByRole("img") as HTMLImageElement;

    metrics.complete = false;
    rerender(<ImagePanel src="/api/images/current" alt="当前图片" />);
    const current = screen.getByRole("img") as HTMLImageElement;
    expect(current).not.toBe(staleImage);
    expect(isLoaded(current)).toBe(false);

    // 旧图片迟到的成功事件：不得把当前图片标记为已加载。
    metrics.complete = true;
    metrics.naturalWidth = 1600;
    metrics.naturalHeight = 900;
    act(() => {
      staleImage.dispatchEvent(new Event("load"));
    });
    expect(isLoaded(screen.getByRole("img"))).toBe(false);

    // 旧图片迟到的失败事件：不得让当前图片显示“加载失败”。
    metrics.complete = false;
    metrics.naturalWidth = 0;
    metrics.naturalHeight = 0;
    act(() => {
      staleImage.dispatchEvent(new Event("error"));
    });
    expect(screen.queryByText("图片加载失败")).toBeNull();
    expect(isLoaded(screen.getByRole("img"))).toBe(false);

    // 当前图片自己的事件仍然生效。
    metrics.complete = true;
    metrics.naturalWidth = 800;
    metrics.naturalHeight = 600;
    act(() => {
      screen.getByRole("img").dispatchEvent(new Event("load"));
    });
    expect(isLoaded(screen.getByRole("img"))).toBe(true);
  });
});
