// @vitest-environment jsdom
/**
 * 管理 Key 弹窗的行为验证：新房间打开即显示并可复制；旧房间无原值时要求
 * 在当前房间验证一次；错误 Key 原地提示并可重试，成功后显示补录的原值。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ManagementKeyDialog } from "./management-key-dialog";
import { ApiError } from "@/lib/api/errors";

const writeText = vi.fn();

describe("ManagementKeyDialog", () => {
  beforeEach(() => {
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    Object.defineProperty(window, "isSecureContext", {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("打开即显示新房间原值，并可直接复制和隐藏", async () => {
    const key = "management-key-abcdefghijklmnop";
    const loadKey = vi.fn().mockResolvedValue(key);
    const { rerender } = render(
      <ManagementKeyDialog
        open={false}
        code="123456"
        onOpenChange={() => undefined}
        loadKey={loadKey}
        verifyKey={vi.fn()}
      />,
    );
    expect(loadKey).not.toHaveBeenCalled();

    rerender(
      <ManagementKeyDialog
        open
        code="123456"
        onOpenChange={() => undefined}
        loadKey={loadKey}
        verifyKey={vi.fn()}
      />,
    );

    await waitFor(() => expect(loadKey).toHaveBeenCalledWith("123456"));
    const input = (await screen.findByLabelText("管理 Key")) as HTMLInputElement;
    expect(input.value).toBe(key);
    expect(input.type).toBe("text");

    fireEvent.click(screen.getByRole("button", { name: "复制管理 Key" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(key));

    fireEvent.click(screen.getByRole("button", { name: "隐藏管理 Key" }));
    expect(
      (screen.getByLabelText("管理 Key") as HTMLInputElement).type,
    ).toBe("password");

    rerender(
      <ManagementKeyDialog
        open={false}
        code="123456"
        onOpenChange={() => undefined}
        loadKey={loadKey}
        verifyKey={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText("管理 Key")).toBeNull();
  });

  it("旧房间显示补录说明，验证成功后展示补录的原值", async () => {
    const key = "legacy-key-abcdefghijklmnop";
    const loadKey = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(key);
    const verifyKey = vi.fn().mockResolvedValue(undefined);
    render(
      <ManagementKeyDialog
        open
        code="654321"
        onOpenChange={() => undefined}
        loadKey={loadKey}
        verifyKey={verifyKey}
      />,
    );

    expect(
      await screen.findByText(
        "此房间创建较早，请输入已保存的管理 Key 验证一次，之后可在这里查看。",
      ),
    ).toBeTruthy();
    const input = screen.getByLabelText("管理 Key") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "  saved-legacy-key  " } });
    fireEvent.click(screen.getByRole("button", { name: "验证并查看" }));

    await waitFor(() =>
      expect(verifyKey).toHaveBeenCalledWith("654321", "saved-legacy-key"),
    );
    await waitFor(() =>
      expect(
        (screen.getByLabelText("管理 Key") as HTMLInputElement).value,
      ).toBe(key),
    );
    expect(loadKey).toHaveBeenCalledTimes(2);
  });

  it("错误 Key 原地提示并可重试，不进入其他房间", async () => {
    const key = "verified-key-abcdefghijklmnop";
    const loadKey = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(key);
    const verifyKey = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError("房间号或管理 Key 不正确。", 401, "invalid_credentials"),
      )
      .mockResolvedValueOnce(undefined);
    render(
      <ManagementKeyDialog
        open
        code="777777"
        onOpenChange={() => undefined}
        loadKey={loadKey}
        verifyKey={verifyKey}
      />,
    );

    await screen.findByText(
      "此房间创建较早，请输入已保存的管理 Key 验证一次，之后可在这里查看。",
    );
    const input = screen.getByLabelText("管理 Key") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "wrong-key-value" } });
    fireEvent.click(screen.getByRole("button", { name: "验证并查看" }));

    expect(
      await screen.findByText("房间号或管理 Key 不正确。"),
    ).toBeTruthy();
    expect(screen.getByLabelText("管理 Key")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("管理 Key"), {
      target: { value: "right-key-value" },
    });
    fireEvent.click(screen.getByRole("button", { name: "验证并查看" }));

    await waitFor(() => expect(verifyKey).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        (screen.getByLabelText("管理 Key") as HTMLInputElement).value,
      ).toBe(key),
    );
  });

  it("切换房间后旧验证的延迟回包不得污染当前房间", async () => {
    const oldKey = "old-room-key-abcdefghijklmnop";
    let resolveVerify: (() => void) | null = null;
    let loadsForOldRoom = 0;
    const verifyKey = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveVerify = resolve;
        }),
    );
    const loadKey = vi.fn(async (code: string) => {
      if (code !== "111111") return null;
      loadsForOldRoom += 1;
      // 首次读取为旧房间（无原值）；验证后的再次读取会拿到旧 Key。
      return loadsForOldRoom === 1 ? null : oldKey;
    });
    const renderDialog = (code: string) => (
      <ManagementKeyDialog
        open
        code={code}
        onOpenChange={() => undefined}
        loadKey={loadKey}
        verifyKey={verifyKey}
      />
    );

    const { rerender } = render(renderDialog("111111"));
    await screen.findByText(
      "此房间创建较早，请输入已保存的管理 Key 验证一次，之后可在这里查看。",
    );
    fireEvent.change(screen.getByLabelText("管理 Key"), {
      target: { value: "old-room-input-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "验证并查看" }));
    await waitFor(() =>
      expect(verifyKey).toHaveBeenCalledWith("111111", "old-room-input-key"),
    );

    // 验证仍挂起时切换到另一个房间，并等待新房间加载完成。
    rerender(renderDialog("222222"));
    await waitFor(() => {
      expect(loadKey).toHaveBeenCalledWith("222222");
      expect(screen.queryByText("正在读取管理 Key…")).toBeNull();
    });

    // 旧房间此刻才验证成功；其后续读取会返回旧 Key，但不能写进新房间界面。
    await act(async () => {
      resolveVerify?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(loadsForOldRoom).toBe(1);
    expect(screen.queryByDisplayValue(oldKey)).toBeNull();
    expect(
      screen.getByText(
        "此房间创建较早，请输入已保存的管理 Key 验证一次，之后可在这里查看。",
      ),
    ).toBeTruthy();
  });
});
