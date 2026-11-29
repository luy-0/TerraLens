// @vitest-environment jsdom
/**
 * 图片浮层的真实行为断言：揭题后可进入、放大 / 缩小 / 重置、双指缩放、
 * 拖动平移与边界约束、Escape 与关闭按钮、换图后不残留上一题的缩放。
 *
 * 不 mock 组件内部状态：所有断言都读取渲染结果（缩放百分比、`transform`、
 * 图片 `src`）与 DOM 是否存在，避免“空跑通过”。
 */
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ImageLightbox } from "./image-lightbox";

type HarnessProps = {
  src?: string;
  alt?: string;
  title?: string;
  initiallyOpen?: boolean;
};

function Harness({
  src = "/api/images/first",
  alt = "第 1 题图片",
  title = "第 1 / 3 题图片",
  initiallyOpen = true,
}: HarnessProps) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <ImageLightbox
      open={open}
      onOpenChange={setOpen}
      src={src}
      alt={alt}
      title={title}
    />
  );
}

function stage() {
  return screen.getByTestId("image-lightbox-stage");
}

function image() {
  return screen.getByTestId("image-lightbox-image") as HTMLImageElement;
}

function transform() {
  return image().style.transform;
}

function zoomLabel() {
  return screen.getByTestId("image-lightbox-zoom").textContent;
}

function button(name: string) {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

/** 让舞台有真实尺寸，平移边界才可观察。 */
function mockStageRect(width = 800, height = 600) {
  vi.spyOn(stage(), "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect);
}

function pinch(from: number, to: number) {
  fireEvent.pointerDown(stage(), {
    pointerId: 1,
    pointerType: "touch",
    clientX: 100,
    clientY: 100,
  });
  fireEvent.pointerDown(stage(), {
    pointerId: 2,
    pointerType: "touch",
    clientX: 100 + from,
    clientY: 100,
  });
  fireEvent.pointerMove(stage(), {
    pointerId: 2,
    pointerType: "touch",
    clientX: 100 + to,
    clientY: 100,
  });
  fireEvent.pointerUp(stage(), { pointerId: 2, pointerType: "touch" });
  fireEvent.pointerUp(stage(), { pointerId: 1, pointerType: "touch" });
}

describe("ImageLightbox", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("浮层铺满视口并自带 safe-area 与可换行工具栏（小屏不溢出）", () => {
    render(<Harness />);

    const content = screen.getByTestId("image-lightbox");
    const classes = content.className.split(/\s+/);
    // 基础 DialogContent 带 p-5 / sm:p-6；cn() 的 tailwind-merge 必须把这两个
    // 冲突类真的去掉（CSS 源码里 p-5 / sm:p-6 排在 p-0 / sm:p-0 之后，
    // 只靠 class 名共存会被覆盖），且在桌面断点也显式归零。
    expect(classes).toContain("p-0");
    expect(classes).toContain("sm:p-0");
    expect(classes).not.toContain("p-5");
    expect(classes).not.toContain("sm:p-6");
    expect(classes).toContain("h-[100dvh]");
    expect(classes).toContain("w-screen");

    const toolbar = content.firstElementChild as HTMLElement;
    // 工具栏自己叠加 safe-area（顶部刘海 + 左右）并允许换行。
    expect(toolbar.className).toContain("flex-wrap");
    expect(toolbar.className).toContain("env(safe-area-inset-top)");
    expect(toolbar.className).toContain("env(safe-area-inset-left)");
    expect(toolbar.className).toContain("env(safe-area-inset-right)");
    // 舞台补底部 / 左右安全区，图片不会被 Home 指示条遮住。
    const stageClasses = stage().className;
    expect(stageClasses).toContain("env(safe-area-inset-bottom)");
    expect(stageClasses).toContain("env(safe-area-inset-left)");
    expect(stageClasses).toContain("env(safe-area-inset-right)");
  });

  it("打开后展示题目图片且初始缩放为 100%", () => {
    render(<Harness />);

    expect(image().getAttribute("src")).toBe("/api/images/first");
    expect(image().getAttribute("alt")).toBe("第 1 题图片");
    expect(screen.getByText("第 1 / 3 题图片")).toBeTruthy();
    expect(zoomLabel()).toBe("100%");
    expect(transform()).toContain("translate3d(0px, 0px, 0px) scale(1)");
    // 打开后焦点落在缩放舞台上，键盘快捷键立即可用。
    expect(document.activeElement).toBe(stage());
    // 1 倍时没有可缩小的空间，也没有可重置的内容。
    expect(button("缩小图片").disabled).toBe(true);
    expect(button("重置缩放").disabled).toBe(true);
  });

  it("放大 / 缩小 / 重置按钮改变缩放比例，并在边界处禁用", () => {
    render(<Harness />);

    fireEvent.click(button("放大图片"));
    expect(zoomLabel()).toBe("160%");
    expect(transform()).toContain("scale(1.6)");
    expect(button("缩小图片").disabled).toBe(false);
    expect(button("重置缩放").disabled).toBe(false);

    fireEvent.click(button("放大图片"));
    expect(zoomLabel()).toBe("256%");

    fireEvent.click(button("缩小图片"));
    expect(zoomLabel()).toBe("160%");

    fireEvent.click(button("重置缩放"));
    expect(zoomLabel()).toBe("100%");
    expect(transform()).toContain("translate3d(0px, 0px, 0px) scale(1)");
    expect(button("重置缩放").disabled).toBe(true);
  });

  it("键盘 + / - / 0 与方向键可用，Escape 关闭浮层", () => {
    render(<Harness />);
    mockStageRect();

    fireEvent.keyDown(stage(), { key: "+" });
    expect(zoomLabel()).toBe("160%");

    fireEvent.keyDown(stage(), { key: "-" });
    expect(zoomLabel()).toBe("100%");

    // 放大后方向键平移；放大 1.6 倍时水平可移动上限为 (800×1.6−800)/2 = 240。
    fireEvent.keyDown(stage(), { key: "=" });
    fireEvent.keyDown(stage(), { key: "ArrowRight" });
    expect(transform()).toContain("translate3d(-48px, 0px, 0px)");
    fireEvent.keyDown(stage(), { key: "0" });
    expect(zoomLabel()).toBe("100%");
    expect(transform()).toContain("translate3d(0px, 0px, 0px) scale(1)");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("image-lightbox-stage")).toBeNull();
  });

  it("关闭按钮关闭浮层，且不残留图片节点", () => {
    render(<Harness />);

    fireEvent.click(button("关闭图片预览"));

    expect(screen.queryByTestId("image-lightbox-stage")).toBeNull();
    expect(screen.queryByTestId("image-lightbox-image")).toBeNull();
  });

  it("换图后重置缩放，不残留上一题的放大状态", () => {
    const { rerender } = render(<Harness src="/api/images/first" />);

    fireEvent.click(button("放大图片"));
    expect(zoomLabel()).toBe("160%");
    expect(image().getAttribute("src")).toBe("/api/images/first");

    rerender(<Harness src="/api/images/second" />);

    expect(image().getAttribute("src")).toBe("/api/images/second");
    expect(zoomLabel()).toBe("100%");
    expect(transform()).toContain("translate3d(0px, 0px, 0px) scale(1)");
  });

  it("双指捏合放大，单指拖动平移并受可见区域边界约束", () => {
    render(<Harness />);
    mockStageRect(800, 600);

    pinch(200, 400);
    expect(zoomLabel()).toBe("200%");

    // 2 倍时水平可移动上限为 (800×2−800)/2 = 400，垂直上限为 (600×2−600)/2 = 300。
    fireEvent.pointerDown(stage(), {
      pointerId: 3,
      pointerType: "touch",
      clientX: 400,
      clientY: 300,
    });
    fireEvent.pointerMove(stage(), {
      pointerId: 3,
      pointerType: "touch",
      clientX: 500,
      clientY: 350,
    });
    // 捏合时双指中点右移了 100px，拖动再叠加 100px。
    expect(transform()).toContain("translate3d(200px, 50px, 0px)");

    // 超出边界时被 clamp 到上限，不会把图片拖出屏幕。
    fireEvent.pointerMove(stage(), {
      pointerId: 3,
      pointerType: "touch",
      clientX: 5000,
      clientY: 5000,
    });
    expect(transform()).toContain("translate3d(400px, 300px, 0px)");
    fireEvent.pointerUp(stage(), { pointerId: 3, pointerType: "touch" });

    // 缩回 1 倍时强制回中。
    fireEvent.click(button("重置缩放"));
    expect(transform()).toContain("translate3d(0px, 0px, 0px) scale(1)");
  });
});
