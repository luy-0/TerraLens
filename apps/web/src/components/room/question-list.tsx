import {
  ArrowDown,
  ArrowUp,
  FlaskConical,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";

import { ImagePanel } from "@/components/room/image-panel";
import { EmptyState } from "@/components/room/empty-state";
import { questionTestBlocker } from "@/lib/question-test";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Question } from "@/lib/api/types";
import { statusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

export function QuestionList({
  questions,
  locked,
  onAdd,
  onEdit,
  onTest,
  onDelete,
  onMove,
}: {
  questions: Question[];
  locked: boolean;
  onAdd: () => void;
  onEdit: (question: Question) => void;
  onTest: (question: Question) => void;
  onDelete: (question: Question) => void;
  onMove: (questionId: string, direction: -1 | 1) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">
            题目顺序
            <span className="text-muted-foreground ml-2 text-xs font-normal">
              {questions.length} 题
            </span>
          </h2>
          <p className="text-muted-foreground mt-0.5 text-[11px]">
            开赛时按此顺序出题，选几道就是几题；未加入列表的题目不会出现。
          </p>
        </div>
        <Button size="sm" onClick={onAdd} disabled={locked}>
          <Plus />
          新增题目
        </Button>
      </div>

      {locked && (
        <div className="text-muted-foreground flex items-center gap-1.5 rounded-md border border-dashed px-3 py-2 text-xs">
          <Lock className="size-3.5" />
          本场已开始，题目顺序与内容已锁定。结束后可再次编辑。
        </div>
      )}

      {questions.length === 0 ? (
        <EmptyState
          icon={Plus}
          title="还没有题目"
          description="每道题上传一张景区图片，并确认标准地点。建议先完成图片和坐标，再设为就绪。"
          action={
            <Button onClick={onAdd} disabled={locked}>
              <Plus />
              添加第一道题
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2">
          {questions.map((question, index) => (
            <li
              key={question.id}
              className={cn(
                "group bg-card flex items-center gap-3 rounded-lg border p-2.5 transition-colors sm:p-3",
                question.status === "ready" && "border-primary/15",
              )}
            >
              <span className="text-muted-foreground w-5 shrink-0 text-center font-mono text-xs tabular-nums">
                {index + 1}
              </span>
              <div className="h-14 w-20 shrink-0 overflow-hidden rounded-md border">
                <ImagePanel
                  src={question.imageUrl}
                  alt={question.locationName ?? `题目 ${index + 1}`}
                  className="h-full w-full rounded-none border-0"
                  imageClassName="object-cover"
                  emptyLabel=""
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-sm font-medium">
                    {question.locationName || "未命名题目"}
                  </p>
                  <Badge
                    variant={
                      question.status === "ready"
                        ? "success"
                        : question.status === "draft"
                          ? "warning"
                          : "muted"
                    }
                  >
                    {statusLabel(question.status)}
                  </Badge>
                </div>
                <p className="text-muted-foreground mt-0.5 truncate text-[11px]">
                  {question.note ||
                    (question.answer
                      ? "已设置答案位置"
                      : question.imageUrl
                        ? "尚未设置答案位置"
                        : "尚未上传图片")}
                </p>
                {question.tags.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {question.tags.slice(0, 4).map((tag) => (
                      <span
                        key={tag}
                        className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[10px]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <TestQuestionButton
                  question={question}
                  index={index}
                  onTest={onTest}
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onMove(question.id, -1)}
                  disabled={locked || index === 0}
                  aria-label="上移题目"
                  title="上移"
                >
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onMove(question.id, 1)}
                  disabled={locked || index === questions.length - 1}
                  aria-label="下移题目"
                  title="下移"
                >
                  <ArrowDown className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onEdit(question)}
                  aria-label="编辑题目"
                  title="编辑"
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onDelete(question)}
                  disabled={locked}
                  aria-label="删除题目"
                  title="删除"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * 准备页单题「测试」按钮。测试是纯本地演练：不要求 ready，也不受本场锁定
 * 影响，只要求图片与合法答案坐标；缺失时禁用，并用带 title 的 span 说明原因
 * （部分浏览器不在 disabled 元素上显示 tooltip）。
 */
function TestQuestionButton({
  question,
  index,
  onTest,
}: {
  question: Question;
  index: number;
  onTest: (question: Question) => void;
}) {
  const blocker = questionTestBlocker(question);
  return (
    <span
      title={blocker ?? "测试这道题（本地计算距离与得分，不提交正式答案）"}
    >
      <Button
        variant="ghost"
        size="sm"
        className="h-7 gap-1 px-1.5 text-xs"
        onClick={() => onTest(question)}
        disabled={Boolean(blocker)}
        aria-label={`测试题目 ${index + 1}`}
        data-testid={`question-test-${question.id}`}
      >
        <FlaskConical className="size-3.5" />
        测试
      </Button>
    </span>
  );
}
