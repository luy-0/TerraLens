// @vitest-environment jsdom
/**
 * 页面内全屏的布局与生命周期断言：进入后容器进入全屏类、页面滚动被锁定、
 * 祖先的 transform / translate / rotate / scale 与 overflow 被解除（Radix 弹窗里
 * 的地图全屏依赖这一步），Escape 只退出全屏、退出后样式与滚动位置还原，
 * 并通知地图 resize。
 */
import { useRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMapFullscreen } from "./use-map-fullscreen";

function Harness({ onResize }: { onResize?: () => void }) {
  const fullscreen = useMapFullscreen(onResize);
  const innerRef = useRef<HTMLDivElement>(null);
  return (
    <div
      data-testid="dialog-like"
      style={{
        transform: "translate(-50%, -50%)",
        // Tailwind 4 的居中工具类写的是独立 translate 属性，而不是 transform。
        translate: "-50% -50%",
        rotate: "1deg",
        scale: "1.02",
        overflow: "hidden",
      }}
    >
      <div
        ref={(node) => {
          fullscreen.rootRef.current = node;
          innerRef.current = node;
        }}
        data-testid="map-root"
        data-active={fullscreen.active ? "true" : "false"}
        className={fullscreen.active ? "map-fullscreen" : undefined}
      >
        <div data-testid="map-canvas" />
      </div>
      <button
        type="button"
        onClick={fullscreen.toggle}
        data-testid="fullscreen-toggle"
      >
        全屏
      </button>
      <button type="button" onClick={fullscreen.exit} data-testid="fullscreen-exit">
        退出
      </button>
    </div>
  );
}

function mapRoot() {
  return screen.getByTestId("map-root");
}

function dialogLike() {
  return screen.getByTestId("dialog-like");
}

function isActive() {
  return mapRoot().getAttribute("data-active") === "true";
}

describe("useMapFullscreen", () => {
  beforeEach(() => {
    document.body.style.removeProperty("position");
    document.body.style.removeProperty("top");
    document.body.style.removeProperty("overflow");
    document.documentElement.style.removeProperty("overflow");
    document.body.classList.remove("map-fullscreen-active");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("进入全屏：加全屏类、锁定页面滚动、解除祖先裁切并通知 resize", () => {
    const onResize = vi.fn();
    render(<Harness onResize={onResize} />);
    expect(isActive()).toBe(false);
    expect(mapRoot().className).toBe("");
    expect(onResize).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("fullscreen-toggle"));

    expect(isActive()).toBe(true);
    expect(mapRoot().className).toContain("map-fullscreen");
    // 页面滚动锁定：iOS 用固定 body，桌面用 overflow hidden。
    expect(document.body.style.position).toBe("fixed");
    expect(document.body.style.top).toBe("0px");
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.classList.contains("map-fullscreen-active")).toBe(true);
    // 祖先的 transform / 独立变换属性会成为 fixed 包含块、overflow 会裁切，
    // 必须临时解除（Tailwind 4 的 -translate-x-1/2 走的是独立 translate 属性）。
    expect(dialogLike().style.transform).toBe("none");
    expect(dialogLike().style.translate).toBe("none");
    expect(dialogLike().style.rotate).toBe("none");
    expect(dialogLike().style.scale).toBe("none");
    expect(dialogLike().style.overflow).toBe("visible");
    // 进入即触发一次地图 resize，并在布局稳定后补算。
    expect(onResize).toHaveBeenCalled();
  });

  it("Escape 退出全屏并还原祖先样式与滚动锁定", () => {
    const onResize = vi.fn();
    render(<Harness onResize={onResize} />);
    fireEvent.click(screen.getByTestId("fullscreen-toggle"));
    expect(isActive()).toBe(true);

    const resizeCallsBeforeExit = onResize.mock.calls.length;
    fireEvent.keyDown(window, { key: "Escape" });

    expect(isActive()).toBe(false);
    expect(mapRoot().className).not.toContain("map-fullscreen");
    expect(document.body.style.position).toBe("");
    expect(document.body.style.top).toBe("");
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.classList.contains("map-fullscreen-active")).toBe(false);
    expect(dialogLike().style.transform).toBe("translate(-50%, -50%)");
    expect(dialogLike().style.translate).toBe("-50% -50%");
    expect(dialogLike().style.rotate).toBe("1deg");
    expect(dialogLike().style.scale).toBe("1.02");
    expect(dialogLike().style.overflow).toBe("hidden");
    // 退出后布局还原，再次通知地图按原尺寸重排。
    expect(onResize.mock.calls.length).toBeGreaterThan(resizeCallsBeforeExit);
  });

  it("Escape 被捕获阶段吞掉，不会继续冒泡关闭外层弹窗", () => {
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    try {
      render(<Harness />);
      fireEvent.click(screen.getByTestId("fullscreen-toggle"));
      fireEvent.keyDown(document.body, { key: "Escape" });

      expect(isActive()).toBe(false);
      expect(outer).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", outer);
    }
  });

  it("窗口尺寸变化时再次通知地图 resize", async () => {
    const onResize = vi.fn();
    render(<Harness onResize={onResize} />);
    fireEvent.click(screen.getByTestId("fullscreen-toggle"));
    // 清掉进入全屏的立即通知与延迟补算，便于只观察 resize 事件的效果。
    onResize.mockClear();

    fireEvent(window, new Event("resize"));
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(onResize).toHaveBeenCalled();
  });

  it("退出按钮同样生效，且地图实例容器始终是同一个节点", () => {
    render(<Harness />);
    const canvas = screen.getByTestId("map-canvas");
    const root = mapRoot();

    fireEvent.click(screen.getByTestId("fullscreen-toggle"));
    expect(isActive()).toBe(true);
    fireEvent.click(screen.getByTestId("fullscreen-exit"));

    expect(isActive()).toBe(false);
    // 同一 DOM 节点（不卸载地图）是全屏后保留选点与缩放的前提。
    expect(mapRoot()).toBe(root);
    expect(screen.getByTestId("map-canvas")).toBe(canvas);
  });
});
