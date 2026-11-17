// @vitest-environment jsdom
/**
 * 准备页“测试”文字按钮：满足图片 + 合法答案即可点击（不要求 ready），
 * 缺失时禁用并通过 title 说明原因；本场锁定只锁编辑/删除，不锁本地测试。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Question } from "@/lib/api/types";

import { QuestionList } from "./question-list";

function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1",
    status: "draft",
    imageId: "img1",
    imageUrl: "/api/rooms/123456/questions/q1/image",
    locationName: null,
    answer: { lon: 120.1551, lat: 30.2741 },
    description: "",
    note: "",
    tags: [],
    readinessMissing: [],
    ...overrides,
  };
}

function renderList(options: {
  questions?: Question[];
  locked?: boolean;
} = {}) {
  const onTest = vi.fn();
  render(
    <QuestionList
      questions={options.questions ?? [makeQuestion()]}
      locked={options.locked ?? false}
      onAdd={vi.fn()}
      onEdit={vi.fn()}
      onTest={onTest}
      onDelete={vi.fn()}
      onMove={vi.fn()}
    />,
  );
  return { onTest };
}

afterEach(cleanup);

describe("QuestionList 测试按钮", () => {
  it("草稿题只要图片与答案齐全就可测试，并回传该题", () => {
    const question = makeQuestion();
    const { onTest } = renderList({ questions: [question] });

    const button = screen.getByRole("button", {
      name: "测试题目 1",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain("测试");

    fireEvent.click(button);
    expect(onTest).toHaveBeenCalledTimes(1);
    expect(onTest).toHaveBeenCalledWith(question);
  });

  it("缺图片或缺答案时禁用并给出原因，不触发回调", () => {
    const { onTest } = renderList({
      questions: [
        makeQuestion({ id: "a", imageId: null, imageUrl: null }),
        makeQuestion({ id: "b", answer: null }),
      ],
    });

    const noImage = screen.getByRole("button", {
      name: "测试题目 1",
    }) as HTMLButtonElement;
    const noAnswer = screen.getByRole("button", {
      name: "测试题目 2",
    }) as HTMLButtonElement;
    expect(noImage.disabled).toBe(true);
    expect(noAnswer.disabled).toBe(true);
    expect(noImage.closest("span")?.getAttribute("title")).toBe(
      "需要先上传题目图片才能测试",
    );
    expect(noAnswer.closest("span")?.getAttribute("title")).toBe(
      "需要先设置合法的答案位置才能测试",
    );

    fireEvent.click(noImage);
    fireEvent.click(noAnswer);
    expect(onTest).not.toHaveBeenCalled();
  });

  it("本场锁定只锁编辑与删除，本地测试仍可打开", () => {
    renderList({ locked: true });

    expect(
      (screen.getByRole("button", { name: "测试题目 1" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (screen.getByRole("button", { name: "编辑题目" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (screen.getByRole("button", { name: "删除题目" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
