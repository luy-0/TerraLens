import type { Question } from "@/lib/api/types";
import { isValidCoordinates } from "@/lib/scoring";

/**
 * 准备页“测试”按钮的禁用原因。只要有图片与合法答案坐标就能测试，
 * **不要求 ready**：草稿题也可能只想先看看分数分布。
 * 返回 `null` 表示可以测试。
 */
export function questionTestBlocker(question: Question | null): string | null {
  if (!question) return "请先选择题目";
  if (!question.imageUrl) return "需要先上传题目图片才能测试";
  const answer = question.answer;
  if (!answer || !isValidCoordinates(answer)) {
    return "需要先设置合法的答案位置才能测试";
  }
  return null;
}
