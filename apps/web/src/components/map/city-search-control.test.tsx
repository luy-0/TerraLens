// @vitest-environment jsdom
/**
 * 城市搜索面板的真实交互：打开 / 输入 / 键盘选择 / 点击选择 / 空结果 / 取消。
 * 组件本身没有选点或提交回调，选中只通过 `onSelect(place)` 交给地图定位。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CitySearchPlace } from "@/lib/city-search";

import { CitySearchControl } from "./city-search-control";

const PLACES: CitySearchPlace[] = [
  {
    id: "hz",
    code: "330100",
    name: "杭州市",
    province: "浙江",
    provinceCode: "330000",
    kind: "prefecture-city",
    lon: 120.15,
    lat: 30.28,
    aliases: ["杭州", "浙江杭州"],
  },
  {
    id: "hu",
    code: "330500",
    name: "湖州市",
    province: "浙江",
    provinceCode: "330000",
    kind: "prefecture-city",
    lon: 120.09,
    lat: 30.89,
    aliases: ["湖州"],
  },
  {
    id: "cd",
    code: "510100",
    name: "成都市",
    province: "四川",
    provinceCode: "510000",
    kind: "prefecture-city",
    lon: 104.07,
    lat: 30.67,
    aliases: ["成都", "四川成都"],
  },
];

function renderControl(onSelect = vi.fn()) {
  render(
    <div style={{ position: "relative" }}>
      <CitySearchControl places={PLACES} onSelect={onSelect} />
    </div>,
  );
  return { onSelect };
}

function openPanel() {
  fireEvent.click(screen.getByRole("button", { name: "搜索城市定位地图视野" }));
  return screen.getByRole("combobox", { name: "搜索城市" });
}

afterEach(() => {
  cleanup();
});

describe("CitySearchControl", () => {
  it("打开后展示输入提示；输入城市名点击候选只回传城市", () => {
    const { onSelect } = renderControl();
    const input = openPanel();

    expect(screen.getByRole("dialog", { name: "搜索城市" })).toBeTruthy();
    // 输入提示只能给清单里真实存在的示例城市名，不暗示泛地点搜索。
    const hint = screen.getByRole("status").textContent ?? "";
    expect(hint).toContain("输入城市名称");
    expect(hint).toContain("杭州");
    expect(hint).toContain("盐城");
    expect(hint).not.toContain("蓉城");
    // 手机 / 页面内全屏：固定视口居中，宽度与动态视口高度都受限，带遮罩。
    const panel = screen.getByTestId("city-search-panel");
    expect(panel.className).toContain("fixed");
    expect(panel.className).toContain("max-h-[calc(100dvh-2rem)]");
    expect(panel.className).toContain("w-[calc(100vw-1.5rem)]");
    expect(panel.className).toContain("max-w-md");
    expect(screen.getByTestId("city-search-backdrop")).toBeTruthy();

    fireEvent.change(input, { target: { value: "杭州" } });
    const option = screen.getByRole("option", { name: /杭州市/ });
    expect(option.textContent).toContain("浙江");
    fireEvent.click(option);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(PLACES[0]);
    expect(screen.queryByTestId("city-search-panel")).toBeNull();
  });

  it("键盘上下选择 + Enter 确认，Escape 关闭并回到入口", () => {
    const { onSelect } = renderControl();
    const input = openPanel();
    fireEvent.change(input, { target: { value: "州" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);

    fireEvent.keyDown(input, { key: "ArrowDown" });
    const options = screen.getAllByRole("option");
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(PLACES[1]);

    const inputAgain = openPanel();
    fireEvent.change(inputAgain, { target: { value: "浙江" } });
    fireEvent.keyDown(inputAgain, { key: "Escape" });
    expect(screen.queryByTestId("city-search-panel")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "搜索城市定位地图视野" }),
    );
  });

  it("空结果显示明确提示，取消不触发选择", () => {
    const { onSelect } = renderControl();
    const input = openPanel();

    fireEvent.change(input, { target: { value: "不存在的地名" } });
    expect(screen.getByTestId("city-search-empty").textContent).toContain(
      "没有找到匹配的城市",
    );
    expect(screen.queryAllByRole("option")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByTestId("city-search-panel")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("中文输入法组词期间 Enter 不选中候选，方向键不抢输入法候选列表", () => {
    const { onSelect } = renderControl();
    const input = openPanel();
    fireEvent.change(input, { target: { value: "州" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);

    // 组词中（isComposing）与旧版浏览器 / Safari 的 keyCode 229 两条路径：
    // ArrowDown 不应移动高亮，Enter 不应回传选择，面板保持打开继续组词。
    fireEvent.keyDown(input, { key: "ArrowDown", isComposing: true });
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe(
      "true",
    );
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByTestId("city-search-panel")).toBeTruthy();
    expect(screen.getByTestId("city-search-input")).toBeTruthy();

    // 仅报 keyCode 229（旧 Safari / Android 输入法）同样不应被当成选择。
    fireEvent.keyDown(input, { key: "ArrowDown", keyCode: 229 });
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe(
      "true",
    );
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByTestId("city-search-panel")).toBeTruthy();

    // 组词结束后同一个 Enter 才是真正的确认。
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(PLACES[0]);
  });

  it("按省份 / 别名匹配时展示城市名与省份", () => {
    const { onSelect } = renderControl();
    fireEvent.change(openPanel(), { target: { value: "四川成都" } });
    const option = screen.getByRole("option", { name: /成都市/ });
    expect(option.textContent).toContain("四川");
    fireEvent.click(option);
    expect(onSelect).toHaveBeenCalledWith(PLACES[2]);
  });
});
