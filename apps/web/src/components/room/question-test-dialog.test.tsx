// @vitest-environment jsdom
/**
 * 题目测试弹窗的真实行为断言：
 * - 提交前不泄露答案名称 / 简介 / 坐标，也不存在“正确答案”标记；
 * - 地图选点后提交，距离、得分与公式（含本次数值）与评分纯函数一致；
 * - 提交后同时出现正确答案与测试选点两个地图标记；
 * - “重新测试”、关闭重开、换题都会清空结果；
 * - 城市搜索入口跟随房间开关，精确搜索标志透传。
 *
 * MapLibre 用最小地图 mock 代替（仓库既有做法）；评分、格式化、弹窗与
 * LocationPicker 组合逻辑都是真实代码。
 */
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockMap, mapState, mapMounts } = vi.hoisted(() => {
  const state: {
    clickHandler: ((event: { lngLat: { lng: number; lat: number } }) => void) | null;
  } = { clickHandler: null };
  // 每次 <Map> 挂载都记录初始 center / zoom，用于验证 key 变化会重建地图。
  const mounts: { center: [number, number]; zoom: number }[] = [];
  return {
    mapState: state,
    mapMounts: mounts,
    mockMap: {
      getCanvas: () => ({ style: { cursor: "" } }),
      on: vi.fn((event: string, handler: typeof state.clickHandler) => {
        if (event === "click") state.clickHandler = handler;
      }),
      off: vi.fn((event: string) => {
        if (event === "click") state.clickHandler = null;
      }),
      flyTo: vi.fn(),
      fitBounds: vi.fn(),
      getZoom: () => 4,
      resize: vi.fn(),
    },
  };
});

vi.mock("@/components/ui/map", async () => {
  const React = await import("react");
  const Map = React.forwardRef(function MapMock(
    {
      children,
      center,
      zoom,
    }: {
      children?: ReactNode;
      center?: [number, number];
      zoom?: number;
    },
    _ref,
  ) {
    const mounted = React.useRef(false);
    if (!mounted.current) {
      mounted.current = true;
      mapMounts.push({ center: center ?? [0, 0], zoom: zoom ?? 0 });
    }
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

import type { Question } from "@/lib/api/types";
import { formatDistance, formatScore } from "@/lib/format";
import { evaluateGuess, formatScoreFormula } from "@/lib/scoring";

import { QuestionTestDialog } from "./question-test-dialog";

const ANSWER = { lon: 120.1551, lat: 30.2741 }; // 杭州西湖
const GUESS = { lon: 116.4074, lat: 39.9042 }; // 北京
// LocationPicker 的初始中国视野，与组件内 CHINA_CENTER / initialZoom 一致。
const CHINA_CENTER: [number, number] = [104.6, 35.4];
const INITIAL_VIEW = { center: CHINA_CENTER, zoom: 4 };

/** 最后一次地图挂载的初始视野。 */
function lastMapMount() {
  const mount = mapMounts.at(-1);
  if (!mount) throw new Error("地图尚未挂载");
  return mount;
}

function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1",
    status: "draft",
    imageId: "img1",
    imageUrl: "/api/rooms/123456/questions/q1/image",
    locationName: "西湖断桥",
    answer: ANSWER,
    description: "位于**白堤**东端",
    note: "内部备注不应出现",
    tags: ["西湖"],
    readinessMissing: [],
    ...overrides,
  };
}

function renderDialog(options: {
  question?: Question | null;
  open?: boolean;
  enableCitySearch?: boolean;
  enablePreciseSearch?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const props = {
    question: options.question === undefined ? makeQuestion() : options.question,
    open: options.open ?? true,
    enableCitySearch: options.enableCitySearch ?? false,
    enablePreciseSearch: options.enablePreciseSearch ?? false,
    onOpenChange: options.onOpenChange ?? vi.fn(),
  };
  const result = render(<QuestionTestDialog {...props} />);
  return { ...result, props };
}

function clickMap(lon: number, lat: number) {
  const handler = mapState.clickHandler;
  if (!handler) throw new Error("地图点击监听尚未注册");
  act(() => {
    handler({ lngLat: { lng: lon, lat } });
  });
}

const submitButton = () =>
  screen.getByRole("button", { name: /提交测试选点/ }) as HTMLButtonElement;

beforeEach(() => {
  mapState.clickHandler = null;
  mapMounts.length = 0;
  mockMap.on.mockClear();
  mockMap.off.mockClear();
  mockMap.fitBounds.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("QuestionTestDialog 提交前不泄露答案", () => {
  it("只显示图片与地图，不显示答案名称、简介、坐标或正确答案标记", () => {
    renderDialog();

    expect(screen.getByAltText("题目图片")).toBeTruthy();
    expect(screen.queryByText("西湖断桥")).toBeNull();
    expect(screen.queryByText("白堤")).toBeNull();
    expect(screen.queryByText("内部备注不应出现")).toBeNull();
    // 答案坐标（lon/lat 以 5 位小数展示）不出现。
    expect(screen.queryByText("30.27410, 120.15510")).toBeNull();
    expect(screen.queryByTestId("question-test-result")).toBeNull();
    expect(screen.queryByTitle("正确答案")).toBeNull();
    expect(submitButton().disabled).toBe(true);
  });

  it("图片或答案缺失时在弹窗内说明原因（按钮本身已被禁用）", () => {
    renderDialog({
      question: makeQuestion({ imageId: null, imageUrl: null }),
    });
    expect(screen.getByText("需要先上传题目图片才能测试")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /提交测试选点/ })).toBeNull();
  });
});

describe("QuestionTestDialog 本地评分", () => {
  it("提交后显示距离、得分、代入数值的公式与正确答案，并放置两个标记", () => {
    renderDialog();

    clickMap(GUESS.lon, GUESS.lat);
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());

    const expected = evaluateGuess(ANSWER, GUESS);
    expect(screen.getByTestId("question-test-result")).toBeTruthy();
    expect(screen.getByText(formatScore(expected.score))).toBeTruthy();
    expect(
      screen.getByText(`距正确答案 ${formatDistance(expected.distanceKm)}`),
    ).toBeTruthy();
    expect(
      screen.getByTestId("question-test-formula").textContent,
    ).toBe(formatScoreFormula(expected.distanceMeters, expected.score));
    // 公式文本必须真的代入了本次距离与分数，而不是模板占位。
    expect(screen.getByTestId("question-test-formula").textContent).toContain(
      `${expected.score} 分`,
    );
    expect(screen.getByTestId("question-test-formula").textContent).toContain(
      "5,650,000",
    );

    // 提交后才展示答案信息。
    expect(screen.getByText("西湖断桥")).toBeTruthy();
    expect(screen.getByText("白堤")).toBeTruthy();
    expect(screen.getByText("30.27410, 120.15510")).toBeTruthy();
    // 内部备注始终不出现。
    expect(screen.queryByText("内部备注不应出现")).toBeNull();

    // 正确答案 + 测试选点两个标记，且地图按两点适配。
    expect(screen.getByTitle("正确答案")).toBeTruthy();
    expect(screen.getByTitle("测试选点")).toBeTruthy();
    expect(mockMap.fitBounds).toHaveBeenCalled();
  });

  it("提交后锁定地图：点击监听注销、搜索入口消失，重新测试后恢复", () => {
    renderDialog({ enableCitySearch: true, enablePreciseSearch: true });
    const searchToggle = () =>
      screen.queryByRole("button", { name: "搜索城市定位地图视野" });

    expect(searchToggle()).toBeTruthy();
    fireEvent.click(searchToggle()!);
    expect(
      screen.getByText(/精确搜索会联网查询公共 Photon 服务/),
    ).toBeTruthy();
    expect(mapState.clickHandler).not.toBeNull();

    clickMap(GUESS.lon, GUESS.lat);
    fireEvent.click(submitButton());
    expect(screen.getByTestId("question-test-result")).toBeTruthy();

    // 结果态：地图不再注册点击监听，城市 / 精确搜索入口也同时消失。
    expect(mapState.clickHandler).toBeNull();
    expect(searchToggle()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /重新测试/ }));

    expect(screen.queryByTestId("question-test-result")).toBeNull();
    expect(mapState.clickHandler).not.toBeNull();
    expect(searchToggle()).toBeTruthy();
  });

  it("满分附近与远距离都使用同一公式（0–100 整数）", () => {
    renderDialog();
    // 与答案几乎重合：满分。
    clickMap(ANSWER.lon + 0.0001, ANSWER.lat + 0.0001);
    fireEvent.click(submitButton());
    expect(screen.getByText("100 分")).toBeTruthy();

    cleanup();
    mapState.clickHandler = null;
    renderDialog();
    clickMap(100, 20); // 远距离
    fireEvent.click(submitButton());
    const expected = evaluateGuess(ANSWER, { lon: 100, lat: 20 });
    expect(expected.score).toBeLessThan(50);
    expect(screen.getByText(formatScore(expected.score))).toBeTruthy();
  });

  it("“重新测试”清空结果与选点，并重建地图回到初始中国视野", () => {
    renderDialog();
    expect(lastMapMount()).toEqual(INITIAL_VIEW);
    const mountsBefore = mapMounts.length;

    clickMap(GUESS.lon, GUESS.lat);
    fireEvent.click(submitButton());
    expect(screen.getByTestId("question-test-result")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /重新测试/ }));

    expect(screen.queryByTestId("question-test-result")).toBeNull();
    expect(screen.queryByText("西湖断桥")).toBeNull();
    expect(screen.queryByTitle("正确答案")).toBeNull();
    expect(screen.getByText("尚未选择测试位置")).toBeTruthy();
    expect(submitButton().disabled).toBe(true);

    // 地图被卸载重建（新挂载）并回到初始中国视野，不停留在答案附近。
    expect(mapMounts.length).toBeGreaterThan(mountsBefore);
    expect(lastMapMount()).toEqual(INITIAL_VIEW);
    // 重建后的地图重新接入选点。
    clickMap(GUESS.lon, GUESS.lat);
    expect(submitButton().disabled).toBe(false);
  });

  it("关闭后重新打开回到初始态并重建地图", () => {
    const { rerender, props } = renderDialog();
    clickMap(GUESS.lon, GUESS.lat);
    fireEvent.click(submitButton());
    expect(screen.getByTestId("question-test-result")).toBeTruthy();
    const mountsBefore = mapMounts.length;

    rerender(<QuestionTestDialog {...props} open={false} />);
    rerender(<QuestionTestDialog {...props} open />);

    expect(screen.queryByTestId("question-test-result")).toBeNull();
    expect(screen.queryByText("西湖断桥")).toBeNull();
    expect(submitButton().disabled).toBe(true);
    expect(mapMounts.length).toBeGreaterThan(mountsBefore);
    expect(lastMapMount()).toEqual(INITIAL_VIEW);
  });

  it("换题后结果清空，只显示新题图片", () => {
    const { rerender, props } = renderDialog();
    clickMap(GUESS.lon, GUESS.lat);
    fireEvent.click(submitButton());
    expect(screen.getByTestId("question-test-result")).toBeTruthy();

    rerender(
      <QuestionTestDialog
        {...props}
        question={makeQuestion({
          id: "q2",
          imageUrl: "/api/rooms/123456/questions/q2/image",
          locationName: "布达拉宫",
        })}
      />,
    );

    expect(screen.queryByTestId("question-test-result")).toBeNull();
    expect(screen.queryByText("西湖断桥")).toBeNull();
    expect(screen.queryByText("布达拉宫")).toBeNull();
    expect(
      (screen.getByAltText("题目图片") as HTMLImageElement).src,
    ).toContain("q2");
  });
});

describe("QuestionTestDialog 移动端布局", () => {
  it("内容区边距归零且可滚动，头部与操作栏吸附", () => {
    renderDialog();

    const content = document.querySelector(
      '[data-slot="dialog-content"]',
    ) as HTMLElement | null;
    expect(content).toBeTruthy();
    // 基础 DialogContent 自带 p-5 / sm:p-6，这里必须两档都归零。
    expect(content?.className).toContain("p-0");
    expect(content?.className).toContain("sm:p-0");
    expect(content?.className).toContain("overflow-y-auto");
    expect(content?.className).toContain("max-h-[95dvh]");
    // 头部标题栏与底部操作栏都吸附，长内容滚动时操作按钮仍可见。
    expect(content?.querySelectorAll(".sticky").length).toBe(2);
  });
});

describe("QuestionTestDialog 搜索开关跟随房间设置", () => {
  it("房间关闭城市搜索时没有搜索入口", () => {
    renderDialog({ enableCitySearch: false });
    expect(
      screen.queryByRole("button", { name: "搜索城市定位地图视野" }),
    ).toBeNull();
  });

  it("房间开启城市搜索时出现入口；精确搜索标志也透传", () => {
    renderDialog({ enableCitySearch: true, enablePreciseSearch: false });
    const toggle = screen.getByRole("button", {
      name: "搜索城市定位地图视野",
    });
    fireEvent.click(toggle);
    expect(
      screen.queryByText(/精确搜索会联网查询公共 Photon 服务/),
    ).toBeNull();

    cleanup();
    renderDialog({ enableCitySearch: true, enablePreciseSearch: true });
    fireEvent.click(
      screen.getByRole("button", { name: "搜索城市定位地图视野" }),
    );
    expect(
      screen.getByText(/精确搜索会联网查询公共 Photon 服务/),
    ).toBeTruthy();
  });
});
