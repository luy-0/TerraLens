// @vitest-environment jsdom
/**
 * 城市搜索面板的真实交互：打开 / 输入 / 键盘选择 / 点击选择 / 空结果 / 取消。
 * 组件本身没有选点或提交回调，选中只通过 `onSelect(place)` 交给地图定位。
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CITY_SEARCH_ZOOM,
  PRECISE_SEARCH_ZOOM,
  type CitySearchPlace,
} from "@/lib/city-search";
import {
  PRECISE_SEARCH_DEBOUNCE_MS,
  CitySearchControl,
} from "./city-search-control";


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

function renderControl(
  onSelect = vi.fn(),
  props: { preciseEnabled?: boolean; resetKey?: string } = {},
) {
  render(
    <div style={{ position: "relative" }}>
      <CitySearchControl places={PLACES} onSelect={onSelect} {...props} />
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
    expect(onSelect).toHaveBeenCalledWith({
      id: "city:hz",
      lon: 120.15,
      lat: 30.28,
      zoom: CITY_SEARCH_ZOOM,
    });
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
    expect(onSelect).toHaveBeenCalledWith({
      id: "city:hu",
      lon: 120.09,
      lat: 30.89,
      zoom: CITY_SEARCH_ZOOM,
    });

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
    expect(onSelect).toHaveBeenCalledWith({
      id: "city:hz",
      lon: 120.15,
      lat: 30.28,
      zoom: CITY_SEARCH_ZOOM,
    });
  });

  it("按省份 / 别名匹配时展示城市名与省份", () => {
    const { onSelect } = renderControl();
    fireEvent.change(openPanel(), { target: { value: "四川成都" } });
    const option = screen.getByRole("option", { name: /成都市/ });
    expect(option.textContent).toContain("四川");
    fireEvent.click(option);
    expect(onSelect).toHaveBeenCalledWith({
      id: "city:cd",
      lon: 104.07,
      lat: 30.67,
      zoom: CITY_SEARCH_ZOOM,
    });
  });
});

type Feature = {
  geometry: { coordinates: [number, number] };
  properties: Record<string, unknown>;
};

function feature(
  name: string,
  lon: number,
  lat: number,
  properties: Record<string, unknown> = {},
): Feature {
  return {
    geometry: { coordinates: [lon, lat] },
    properties: { name, osm_type: "N", osm_id: name, ...properties },
  };
}

function okResponse(features: Feature[]) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ features }),
  } as unknown as Response;
}

async function settle(ms = PRECISE_SEARCH_DEBOUNCE_MS) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    // 让 debounce 回调内的 fetch promise 与 React 更新落地。
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("CitySearchControl 精确搜索", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("未开启精确搜索时只查本地城市，绝不请求 Photon", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { onSelect } = renderControl();
    const input = openPanel();
    fireEvent.change(input, { target: { value: "杭州" } });
    await settle(PRECISE_SEARCH_DEBOUNCE_MS * 3);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("option", { name: /杭州市/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /杭州市/ }));
    expect(onSelect).toHaveBeenCalledWith({
      id: "city:hz",
      lon: 120.15,
      lat: 30.28,
      zoom: CITY_SEARCH_ZOOM,
    });
  });

  it("开启精确搜索后合并本地城市与联网地点，选地点按精确级别 flyTo", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        okResponse([
          feature("西湖", 120.14, 30.24, {
            district: "西湖区",
            city: "杭州市",
            state: "浙江省",
            country: "中国",
          }),
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { onSelect } = renderControl(vi.fn(), { preciseEnabled: true });
    const input = openPanel();
    fireEvent.change(input, { target: { value: "杭州" } });
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("photon.komoot.io/api/");
    expect(calledUrl).toContain("q=%E6%9D%AD%E5%B7%9E");
    expect(calledUrl).toContain("limit=8");

    // 本地城市候选保留，同时展示联网地点的名称 + 简短行政区地址。
    expect(screen.getByTestId("city-search-option-city:hz")).toBeTruthy();
    const precise = screen.getByRole("option", { name: /西湖/ });
    expect(precise.textContent).toContain("西湖区 · 杭州市 · 浙江省 · 中国");

    fireEvent.click(precise);
    expect(onSelect).toHaveBeenCalledWith({
      id: "precise:N-西湖-120.14000,30.24000",
      lon: 120.14,
      lat: 30.24,
      zoom: PRECISE_SEARCH_ZOOM,
    });
    expect(screen.queryByTestId("city-search-panel")).toBeNull();
  });

  it("联网失败时保留本地城市候选并明确提示", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({}),
      } as unknown as Response),
    );

    const { onSelect } = renderControl(vi.fn(), { preciseEnabled: true });
    const input = openPanel();
    fireEvent.change(input, { target: { value: "杭州" } });
    await settle();

    expect(
      screen.getByTestId("city-search-precise-error").textContent,
    ).toContain("联网精确搜索暂不可用");
    expect(screen.getByRole("option", { name: /杭州市/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /杭州市/ }));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "city:hz", zoom: CITY_SEARCH_ZOOM }),
    );
  });

  it("换词后旧请求迟到不闪回旧结果", async () => {
    vi.useFakeTimers();
    const pending: Array<{
      url: string;
      resolve: (response: Response) => void;
    }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        return new Promise<Response>((resolve) => {
          pending.push({ url: String(url), resolve });
        });
      }),
    );

    renderControl(vi.fn(), { preciseEnabled: true });
    const input = openPanel();
    fireEvent.change(input, { target: { value: "旧词" } });
    await settle();
    expect(pending).toHaveLength(1);

    fireEvent.change(input, { target: { value: "新词" } });
    await settle();
    expect(pending).toHaveLength(2);

    // 新请求先返回，旧请求随后迟到。
    await act(async () => {
      pending[1]?.resolve(okResponse([feature("新地点", 121.5, 31.2)]));
      await Promise.resolve();
    });
    expect(screen.getByRole("option", { name: /新地点/ })).toBeTruthy();

    await act(async () => {
      pending[0]?.resolve(okResponse([feature("旧地点", 100.1, 20.1)]));
      await Promise.resolve();
    });
    expect(screen.queryByRole("option", { name: /旧地点/ })).toBeNull();
    expect(screen.getByRole("option", { name: /新地点/ })).toBeTruthy();
  });

  it("关闭面板会取消请求，重新打开不显示旧结果", async () => {
    vi.useFakeTimers();
    let resolveFetch: ((response: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );

    renderControl(vi.fn(), { preciseEnabled: true });
    const input = openPanel();
    fireEvent.change(input, { target: { value: "西湖" } });
    await settle();
    expect(resolveFetch).toBeTypeOf("function");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("city-search-panel")).toBeNull();

    await act(async () => {
      resolveFetch?.(okResponse([feature("迟到的西湖", 120.14, 30.24)]));
      await Promise.resolve();
    });

    const reopened = openPanel();
    expect(screen.queryByRole("option", { name: /迟到的西湖/ })).toBeNull();
    expect((reopened as HTMLInputElement).value).toBe("");
  });

  it("切题（resetKey 变化）取消旧请求，迟到结果不显示", async () => {
    vi.useFakeTimers();
    const pending: Array<(response: Response) => void> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            pending.push(resolve);
          }),
      ),
    );

    const result = render(
      <div style={{ position: "relative" }}>
        <CitySearchControl
          places={PLACES}
          preciseEnabled
          resetKey="question-1"
          onSelect={vi.fn()}
        />
      </div>,
    );
    const input = openPanel();
    fireEvent.change(input, { target: { value: "西湖" } });
    await settle();
    expect(pending).toHaveLength(1);

    result.rerender(
      <div style={{ position: "relative" }}>
        <CitySearchControl
          places={PLACES}
          preciseEnabled
          resetKey="question-2"
          onSelect={vi.fn()}
        />
      </div>,
    );
    await act(async () => {
      pending[0]?.(okResponse([feature("上一题地点", 110.1, 25.1)]));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByRole("option", { name: /上一题地点/ })).toBeNull();
  });
});
