/**
 * 准备页“测试”按钮的禁用规则（纯函数）。
 * 测试不要求题目 ready，但必须有图片与合法答案坐标。
 */
import { describe, expect, it } from "vitest";

import type { Question } from "@/lib/api/types";

import { questionTestBlocker } from "./question-test";

function question(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1",
    status: "draft",
    imageId: "img1",
    imageUrl: "/api/rooms/123456/questions/q1/image",
    locationName: "西湖断桥",
    answer: { lon: 120.1551, lat: 30.2741 },
    description: "",
    note: "",
    tags: [],
    readinessMissing: [],
    ...overrides,
  };
}

describe("questionTestBlocker", () => {
  it("有图片与合法答案即可测试，不要求 ready", () => {
    expect(questionTestBlocker(question({ status: "draft" }))).toBeNull();
    expect(questionTestBlocker(question({ status: "ready" }))).toBeNull();
  });

  it("缺少图片时说明需要上传图片", () => {
    expect(
      questionTestBlocker(question({ imageId: null, imageUrl: null })),
    ).toBe("需要先上传题目图片才能测试");
  });

  it("缺少答案坐标时说明需要设置答案", () => {
    expect(questionTestBlocker(question({ answer: null }))).toBe(
      "需要先设置合法的答案位置才能测试",
    );
  });

  it("答案坐标非法时同样拒绝", () => {
    for (const answer of [
      { lon: Number.NaN, lat: 30 },
      { lon: 120, lat: 91 },
      { lon: 181, lat: 30 },
    ]) {
      expect(questionTestBlocker(question({ answer }))).toBe(
        "需要先设置合法的答案位置才能测试",
      );
    }
  });

  it("没有题目时给出提示", () => {
    expect(questionTestBlocker(null)).toBe("请先选择题目");
  });
});
