// @vitest-environment jsdom
/**
 * 地图接入层的真实断言：选择城市只触发 MapLibre `flyTo`，不经过 onChange
 * （因此不会改选点、marker 或提交），入口只在启用且允许作答时渲染。
 *
 * MapLibre 本身用最小地图 mock 代替；检索、面板、入口条件与选中路径都是
 * 真实组件代码，不是对实现内部状态的空跑断言。
 */
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CitySearchPlace } from "@/lib/city-search";
import { PRECISE_SEARCH_DEBOUNCE_MS } from "./city-search-control";

const { mockMap } = vi.hoisted(() => ({
  mockMap: {
    getCanvas: () => ({ style: { cursor: "" } }),
    on: vi.fn(),
    off: vi.fn(),
    flyTo: vi.fn(),
    fitBounds: vi.fn(),
    getZoom: () => 4,
    resize: vi.fn(),
  },
}));

vi.mock("@/components/ui/map", async () => {
  const React = await import("react");
  const Map = React.forwardRef(function MapMock(
    { children }: { children?: ReactNode },
    _ref,
  ) {
    return <div data-testid="map-mock">{children}</div>;
  });
  return {
    Map,
    MapControls: () => null,
    MapMarker: ({ children }: { children?: ReactNode }) => (
      <div>{children}</div>
    ),
    MarkerContent: ({ children }: { children?: ReactNode }) => (
      <div>{children}</div>
    ),
    useMap: () => ({ map: mockMap, isLoaded: true }),
  };
});

import { LocationPicker, type MapPoint } from "./location-picker";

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
];

beforeEach(() => {
  mockMap.flyTo.mockClear();
  mockMap.on.mockClear();
  mockMap.off.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LocationPicker 城市搜索", () => {
  it("选中城市只 flyTo 移动视野，不调用 onChange / 不产生选点", () => {
    const onChange = vi.fn();
    render(
      <LocationPicker
        value={null}
        onChange={onChange}
        citySearchEnabled
        citySearchPlaces={PLACES}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "搜索城市定位地图视野" }),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "搜索城市" }), {
      target: { value: "杭州" },
    });
    fireEvent.click(screen.getByRole("option", { name: /杭州市/ }));

    expect(onChange).not.toHaveBeenCalled();
    expect(mockMap.flyTo).toHaveBeenCalledTimes(1);
    expect(mockMap.flyTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [120.15, 30.28],
        zoom: 9.6,
        essential: true,
      }),
    );
    expect(screen.queryByTestId("city-search-panel")).toBeNull();
    expect(screen.queryByText("所选位置")).toBeNull();
  });

  it("已有选点与标记时搜索只移动视野，坐标显示与标记保持不变", () => {
    const onChange = vi.fn();
    const value = { lon: 116.4, lat: 39.9 };
    const markers: MapPoint[] = [
      {
        id: "answer-1",
        coordinates: { lon: 121.47, lat: 31.23 },
        label: "第 1 题",
        number: 1,
        tone: "answer",
      },
    ];
    render(
      <LocationPicker
        value={value}
        onChange={onChange}
        markers={markers}
        citySearchEnabled
        citySearchPlaces={PLACES}
      />,
    );

    // 搜索前就存在坐标显示与 1 个标记。
    expect(screen.getByText("39.90000, 116.40000")).toBeTruthy();
    expect(screen.getByTitle("第 1 题")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "搜索城市定位地图视野" }),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "搜索城市" }), {
      target: { value: "杭州" },
    });
    fireEvent.click(screen.getByRole("option", { name: /杭州市/ }));

    // 只有 flyTo 生效：没有 onChange / 新选点，坐标与标记原样保留。
    expect(onChange).not.toHaveBeenCalled();
    expect(mockMap.flyTo).toHaveBeenCalledTimes(1);
    expect(screen.getByText("39.90000, 116.40000")).toBeTruthy();
    expect(screen.getByText("39.90000, 116.40000").textContent).toBe(
      "39.90000, 116.40000",
    );
    expect(screen.getByTitle("第 1 题")).toBeTruthy();
    expect(screen.getAllByTitle("第 1 题")).toHaveLength(1);
    expect(screen.queryByTitle("所选位置")).toBeNull();
  });

  it("未开启或不允许作答（准备 / 已结束）时不渲染放大镜入口", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <LocationPicker
        value={null}
        onChange={onChange}
        citySearchEnabled={false}
        citySearchPlaces={PLACES}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "搜索城市定位地图视野" }),
    ).toBeNull();

    rerender(
      <LocationPicker
        value={null}
        onChange={onChange}
        disabled
        citySearchEnabled
        citySearchPlaces={PLACES}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "搜索城市定位地图视野" }),
    ).toBeNull();
  });

  it("精确地点只 flyTo 到约 14 级，已有坐标与标记保持不变且不触发 onChange", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          features: [
            {
              geometry: { coordinates: [120.14, 30.24] },
              properties: {
                name: "西湖",
                osm_type: "N",
                osm_id: "west-lake",
                city: "杭州市",
                state: "浙江省",
              },
            },
          ],
        }),
      }),
    );
    const onChange = vi.fn();
    const value = { lon: 116.4, lat: 39.9 };
    render(
      <LocationPicker
        value={value}
        onChange={onChange}
        citySearchEnabled
        citySearchPreciseEnabled
        citySearchResetKey="question-1"
        citySearchPlaces={PLACES}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "搜索城市定位地图视野" }),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "搜索城市" }), {
      target: { value: "西湖" },
    });
    await act(async () => {
      vi.advanceTimersByTime(PRECISE_SEARCH_DEBOUNCE_MS);
      await Promise.resolve();
      await Promise.resolve();
    });

    fireEvent.click(screen.getByRole("option", { name: /西湖/ }));
    expect(onChange).not.toHaveBeenCalled();
    expect(mockMap.flyTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [120.14, 30.24], zoom: 14 }),
    );
    // 选点与坐标显示原样保留，搜索只移动视野。
    expect(screen.getByText("39.90000, 116.40000")).toBeTruthy();
    expect(screen.queryByTitle("所选位置")).toBeTruthy();
  });
});
