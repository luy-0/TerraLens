// @vitest-environment jsdom
/**
 * 房间设置卡的开关行为：未锁定时可切换并随保存请求传出；锁定后只读。
 * 断言真实 DOM 状态与 onSave 参数，不用空跑或只快照。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RoomSettings } from "@/lib/api/types";

import { RoomSettingsCard } from "./room-settings-card";

const BASE: RoomSettings = {
  answerSeconds: 60,
  displayName: "",
  enableCitySearch: false,
  enablePreciseSearch: false,
  scoreDecayMeters: 10_000_000,
  questionIds: [],
};

function renderCard(overrides: {
  settings?: RoomSettings;
  locked?: boolean;
  onSave?: (settings: RoomSettings) => void;
}) {
  const onSave = overrides.onSave ?? vi.fn();
  const result = render(
    <RoomSettingsCard
      settings={overrides.settings ?? BASE}
      locked={overrides.locked ?? false}
      saving={false}
      readyCount={0}
      onSave={onSave}
    />,
  );
  return { ...result, onSave };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RoomSettingsCard 城市搜索开关", () => {
  it("默认关闭，切换后保存请求带 enableCitySearch=true 且保留作答时长", () => {
    const onSave = vi.fn();
    renderCard({ onSave });

    const toggle = screen.getByRole("switch", { name: /城市搜索/ });
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    const save = screen.getByRole("button", { name: /保存设置/ });
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      answerSeconds: 60,
      displayName: "",
      enableCitySearch: true,
      enablePreciseSearch: false,
  scoreDecayMeters: 10_000_000,
      questionIds: [],
    });
  });

  it("已开启时保存关闭状态", () => {
    const onSave = vi.fn();
    renderCard({
      onSave,
      settings: { ...BASE, answerSeconds: 90, enableCitySearch: true },
    });

    const toggle = screen.getByRole("switch", { name: /城市搜索/ });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: /保存设置/ }));

    expect(onSave).toHaveBeenCalledWith({
      answerSeconds: 90,
      displayName: "",
      enableCitySearch: false,
      enablePreciseSearch: false,
  scoreDecayMeters: 10_000_000,
      questionIds: [],
    });
  });

  it("锁定 / 进行中时不提供保存且开关不可改", () => {
    const onSave = vi.fn();
    renderCard({ onSave, locked: true });

    const toggle = screen.getByRole("switch", { name: /城市搜索/ });
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("button", { name: /保存设置/ })).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("外部设置同步后开关跟随服务端值", () => {
    const { rerender, onSave } = renderCard({});
    expect(
      screen.getByRole("switch", { name: /城市搜索/ }).getAttribute("aria-checked"),
    ).toBe("false");

    rerender(
      <RoomSettingsCard
        settings={{ ...BASE, enableCitySearch: true }}
        locked={false}
        saving={false}
        readyCount={0}
        onSave={onSave}
      />,
    );
    expect(
      screen.getByRole("switch", { name: /城市搜索/ }).getAttribute("aria-checked"),
    ).toBe("true");
    // 服务端值同步后不应被误判为未保存。
    expect(
      (screen.getByRole("button", { name: /设置已保存/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("RoomSettingsCard 精确搜索开关联动", () => {
  it("开启精确搜索会自动开启城市搜索并随保存请求传出", () => {
    const onSave = vi.fn();
    renderCard({ onSave });

    const city = screen.getByRole("switch", { name: /城市搜索/ });
    const precise = screen.getByRole("switch", { name: /精确搜索/ });
    expect(city.getAttribute("aria-checked")).toBe("false");
    expect(precise.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(precise);
    expect(precise.getAttribute("aria-checked")).toBe("true");
    expect(city.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /保存设置/ }));
    expect(onSave).toHaveBeenCalledWith({
      answerSeconds: 60,
      displayName: "",
      enableCitySearch: true,
      enablePreciseSearch: true,
      scoreDecayMeters: 10_000_000,
      questionIds: [],
    });
  });

  it("关闭城市搜索会同时关闭精确搜索", () => {
    const onSave = vi.fn();
    renderCard({
      onSave,
      settings: {
        ...BASE,
        enableCitySearch: true,
        enablePreciseSearch: true,
      scoreDecayMeters: 10_000_000,
      },
    });

    fireEvent.click(screen.getByRole("switch", { name: /城市搜索/ }));
    expect(
      screen.getByRole("switch", { name: /城市搜索/ }).getAttribute("aria-checked"),
    ).toBe("false");
    expect(
      screen.getByRole("switch", { name: /精确搜索/ }).getAttribute("aria-checked"),
    ).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: /保存设置/ }));
    expect(onSave).toHaveBeenCalledWith({
      answerSeconds: 60,
      displayName: "",
      enableCitySearch: false,
      enablePreciseSearch: false,
  scoreDecayMeters: 10_000_000,
      questionIds: [],
    });
  });

  it("只关闭精确搜索时保留城市搜索", () => {
    const onSave = vi.fn();
    renderCard({
      onSave,
      settings: {
        ...BASE,
        enableCitySearch: true,
        enablePreciseSearch: true,
      scoreDecayMeters: 10_000_000,
      },
    });

    fireEvent.click(screen.getByRole("switch", { name: /精确搜索/ }));
    expect(
      screen.getByRole("switch", { name: /城市搜索/ }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /保存设置/ }));
    expect(onSave).toHaveBeenCalledWith({
      answerSeconds: 60,
      displayName: "",
      enableCitySearch: true,
      enablePreciseSearch: false,
  scoreDecayMeters: 10_000_000,
      questionIds: [],
    });
  });

  it("锁定 / 进行中时两个开关都不可改", () => {
    const onSave = vi.fn();
    renderCard({ onSave, locked: true });
    for (const name of [/城市搜索/, /精确搜索/]) {
      const toggle = screen.getByRole("switch", { name });
      expect((toggle as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-checked")).toBe("false");
    }
    expect(screen.queryByRole("button", { name: /保存设置/ })).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("RoomSettingsCard 房间展示名称", () => {
  it("保存时 trim 首尾空白并随请求传出", () => {
    const onSave = vi.fn();
    renderCard({ onSave });

    const input = screen.getByLabelText("房间展示名称") as HTMLInputElement;
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { value: "  山河测试房  " } });
    fireEvent.click(screen.getByRole("button", { name: /保存设置/ }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      answerSeconds: 60,
      displayName: "山河测试房",
      enableCitySearch: false,
      enablePreciseSearch: false,
  scoreDecayMeters: 10_000_000,
      questionIds: [],
    });
  });

  it("超过 60 个 Unicode 码点时提示并禁止保存", () => {
    const onSave = vi.fn();
    renderCard({ onSave });

    const input = screen.getByLabelText("房间展示名称") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "🌏".repeat(61) } });
    expect(screen.getByText("房间展示名称最多 60 个字符。")).toBeTruthy();
    const save = screen.getByRole("button", { name: /保存设置/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();

    // 60 个码点（120 个 UTF-16 单元）应允许保存，证明按码点而非长度计数。
    fireEvent.change(input, { target: { value: "🌏".repeat(60) } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: "🌏".repeat(60) }),
    );
  });

  it("锁定态输入框只读且不提供保存", () => {
    renderCard({ locked: true, settings: { ...BASE, displayName: "锁定房间" } });
    const input = screen.getByLabelText("房间展示名称") as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.value).toBe("锁定房间");
    expect(screen.queryByRole("button", { name: /保存设置/ })).toBeNull();
  });
});
