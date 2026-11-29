import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * 题目图片浮层（图片预览 / 放大查看）。
 *
 * 设计约束：
 * - 只有揭题后调用方才会渲染并打开它；组件自身不请求任何图片地址，只渲染传入的 `src`。
 * - 关闭、缩放、重置、拖动平移都提供可见按钮，按钮带可读的 `aria-label`；
 *   Escape 由 Radix Dialog 处理，键盘还可 `+` / `-` / `0` 缩放重置、方向键平移。
 * - 手机双指缩放使用原生 Pointer Events，不引入手势库。
 * - `open`、`src` 任一变化都归零缩放与平移，切题不会残留上一题的放大状态。
 */

type View = {
  /** 1 = 原始适配尺寸。 */
  scale: number;
  /** 相对中心的像素位移。 */
  x: number;
  y: number;
};

const IDENTITY: View = { scale: 1, x: 0, y: 0 };
const MIN_SCALE = 1;
const MAX_SCALE = 4;
const ZOOM_STEP = 1.6;
const DOUBLE_TAP_SCALE = 2.5;
const KEY_PAN_STEP = 48;

function clampValue(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/**
 * 图片在 `object-contain` 下实际渲染的尺寸：容器与图片真实比例取较小缩放。
 * 读不到真实尺寸（例如测试环境）时退化为容器尺寸，保证平移边界不越界。
 */
function renderedImageSize(stage: HTMLElement | null) {
  const rect = stage?.getBoundingClientRect();
  const width = rect?.width ?? 0;
  const height = rect?.height ?? 0;
  const image = stage?.querySelector("img");
  const naturalWidth = image?.naturalWidth ?? 0;
  const naturalHeight = image?.naturalHeight ?? 0;
  if (!naturalWidth || !naturalHeight || !width || !height) {
    return { width, height };
  }
  const fit = Math.min(width / naturalWidth, height / naturalHeight);
  return { width: naturalWidth * fit, height: naturalHeight * fit };
}

/** 把视图收敛到允许范围：缩放到 1 倍时强制回中，放大时按可见区域限制平移。 */
function clampView(view: View, stage: HTMLElement | null): View {
  const scale = clampValue(view.scale, MIN_SCALE, MAX_SCALE);
  if (scale <= MIN_SCALE + 1e-3) return IDENTITY;
  const rect = stage?.getBoundingClientRect();
  const rendered = renderedImageSize(stage);
  const maxX = Math.max(0, (rendered.width * scale - (rect?.width ?? 0)) / 2);
  const maxY = Math.max(0, (rendered.height * scale - (rect?.height ?? 0)) / 2);
  return {
    scale,
    x: clampValue(view.x, -maxX, maxX),
    y: clampValue(view.y, -maxY, maxY),
  };
}

/** 以 `point`（视口坐标）为锚点缩放，省略锚点时按中心缩放。 */
function zoomView(
  current: View,
  nextScale: number,
  stage: HTMLElement | null,
  point?: { x: number; y: number },
): View {
  const scale = clampValue(nextScale, MIN_SCALE, MAX_SCALE);
  if (Math.abs(scale - current.scale) < 1e-6) return current;
  if (!point || !stage) {
    const ratio = scale / current.scale;
    return clampView(
      { scale, x: current.x * ratio, y: current.y * ratio },
      stage,
    );
  }
  const rect = stage.getBoundingClientRect();
  const centerX = point.x - (rect.left + rect.width / 2);
  const centerY = point.y - (rect.top + rect.height / 2);
  const contentX = (centerX - current.x) / current.scale;
  const contentY = (centerY - current.y) / current.scale;
  return clampView(
    { scale, x: centerX - contentX * scale, y: centerY - contentY * scale },
    stage,
  );
}

function LightboxButton({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      disabled={disabled}
      className="focus-visible:ring-ring flex size-9 items-center justify-center rounded-md text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

export function ImageLightbox({
  open,
  onOpenChange,
  src,
  alt,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  src: string | null | undefined;
  alt: string;
  title: string;
}) {
  const [view, setView] = useState<View>(IDENTITY);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  /** 手势状态：多指捏合与单指拖动都从按下瞬间的视图起算。 */
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const dragRef = useRef<{ x: number; y: number; view: View } | null>(null);
  const pinchRef = useRef<{
    distance: number;
    center: { x: number; y: number };
    view: View;
  } | null>(null);

  const reset = useCallback(() => {
    pointersRef.current.clear();
    dragRef.current = null;
    pinchRef.current = null;
    setView(IDENTITY);
  }, []);

  // 打开 / 关闭 / 换图都归零：上一题的放大与平移绝不残留到下一张图片。
  useEffect(() => {
    reset();
  }, [open, src, reset]);

  const zoomBy = useCallback((factor: number) => {
    setView((current) => zoomView(current, current.scale * factor, stageRef.current));
  }, []);

  const zoomIn = useCallback(() => zoomBy(ZOOM_STEP), [zoomBy]);
  const zoomOut = useCallback(() => zoomBy(1 / ZOOM_STEP), [zoomBy]);

  const panBy = useCallback((dx: number, dy: number) => {
    setView((current) =>
      clampView(
        { scale: current.scale, x: current.x + dx, y: current.y + dy },
        stageRef.current,
      ),
    );
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomIn();
      return;
    }
    if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      zoomOut();
      return;
    }
    if (event.key === "0") {
      event.preventDefault();
      reset();
      return;
    }
    const step = event.shiftKey ? KEY_PAN_STEP * 3 : KEY_PAN_STEP;
    const deltas: Record<string, [number, number]> = {
      // 方向键移动“可见区域”：按左键看到图片左侧，等价于内容向右位移。
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    panBy(delta[0], delta[1]);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;
    if (typeof stage.setPointerCapture === "function") {
      try {
        stage.setPointerCapture(event.pointerId);
      } catch {
        // 某些浏览器 / 测试环境不支持指针捕获，手势逻辑不依赖它。
      }
    }
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    const pointers = [...pointersRef.current.values()];
    if (pointers.length === 1) {
      dragRef.current = {
        x: event.clientX,
        y: event.clientY,
        view: viewRef.current,
      };
      pinchRef.current = null;
      return;
    }
    if (pointers.length === 2) {
      const [first, second] = pointers;
      pinchRef.current = {
        distance: Math.max(
          1,
          Math.hypot(second.x - first.x, second.y - first.y),
        ),
        center: {
          x: (first.x + second.x) / 2,
          y: (first.y + second.y) / 2,
        },
        view: viewRef.current,
      };
      dragRef.current = null;
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    const pointers = [...pointersRef.current.values()];
    const pinch = pinchRef.current;
    if (pointers.length >= 2 && pinch) {
      const [first, second] = pointers;
      const distance = Math.max(
        1,
        Math.hypot(second.x - first.x, second.y - first.y),
      );
      const center = {
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2,
      };
      setView(
        clampView(
          {
            scale: pinch.view.scale * (distance / pinch.distance),
            x: pinch.view.x + (center.x - pinch.center.x),
            y: pinch.view.y + (center.y - pinch.center.y),
          },
          stageRef.current,
        ),
      );
      return;
    }
    const drag = dragRef.current;
    if (pointers.length === 1 && drag) {
      setView(
        clampView(
          {
            scale: drag.view.scale,
            x: drag.view.x + (event.clientX - drag.x),
            y: drag.view.y + (event.clientY - drag.y),
          },
          stageRef.current,
        ),
      );
    }
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.delete(event.pointerId)) return;
    const stage = stageRef.current;
    if (stage && typeof stage.releasePointerCapture === "function") {
      try {
        stage.releasePointerCapture(event.pointerId);
      } catch {
        // 同上：忽略不支持指针捕获的环境。
      }
    }
    const pointers = [...pointersRef.current.values()];
    if (pointers.length === 1) {
      dragRef.current = {
        x: pointers[0].x,
        y: pointers[0].y,
        view: viewRef.current,
      };
      pinchRef.current = null;
      return;
    }
    dragRef.current = null;
    pinchRef.current = null;
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setView((current) =>
      zoomView(
        current,
        current.scale > 1 ? MIN_SCALE : DOUBLE_TAP_SCALE,
        stageRef.current,
        { x: event.clientX, y: event.clientY },
      ),
    );
  };

  const zoomPercent = Math.round(view.scale * 100);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        data-testid="image-lightbox"
        // 打开即把焦点放到缩放舞台上：键盘快捷键立即可用，也不会误触按钮。
        onOpenAutoFocus={(event) => {
          const stage = stageRef.current;
          if (!stage) return;
          event.preventDefault();
          stage.focus();
        }}
        className="h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 rounded-none border-0 bg-black p-0 shadow-none sm:p-0"
      >
        {/*
          工具栏与舞台各自叠加 safe-area：底部黑底铺满整屏，但标题、按钮和图片
          不会被刘海 / Home 指示条遮住；小屏（≤320px）时 flex-wrap 让操作栏
          换到第二行，不横向溢出。
        */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-white/10 pt-[calc(env(safe-area-inset-top)_+_0.5rem)] pr-[calc(env(safe-area-inset-right)_+_0.75rem)] pb-2 pl-[calc(env(safe-area-inset-left)_+_0.75rem)] text-white">
          <div className="min-w-0 flex-1 basis-40">
            <DialogTitle className="truncate text-sm font-medium text-white">
              {title}
            </DialogTitle>
            <DialogDescription className="text-[11px] leading-relaxed text-white/60">
              双指缩放 · 拖动平移 · 按 Esc 关闭
            </DialogDescription>
          </div>
          <div
            role="group"
            aria-label="图片缩放控制"
            className="ml-auto flex shrink-0 items-center gap-0.5"
          >
            <LightboxButton
              label="缩小图片"
              onClick={zoomOut}
              disabled={view.scale <= MIN_SCALE + 1e-3}
            >
              <ZoomOut />
            </LightboxButton>
            <span
              aria-live="polite"
              data-testid="image-lightbox-zoom"
              className="w-12 text-center font-mono text-[11px] text-white/70"
            >
              {zoomPercent}%
            </span>
            <LightboxButton
              label="放大图片"
              onClick={zoomIn}
              disabled={view.scale >= MAX_SCALE - 1e-3}
            >
              <ZoomIn />
            </LightboxButton>
            <LightboxButton
              label="重置缩放"
              onClick={reset}
              disabled={
                view.scale <= MIN_SCALE + 1e-3 && view.x === 0 && view.y === 0
              }
            >
              <RotateCcw />
            </LightboxButton>
            <LightboxButton label="关闭图片预览" onClick={() => onOpenChange(false)}>
              <X />
            </LightboxButton>
          </div>
        </div>

        <div
          ref={stageRef}
          role="group"
          aria-label="图片缩放与平移区域"
          tabIndex={0}
          data-testid="image-lightbox-stage"
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onDoubleClick={handleDoubleClick}
          onDragStart={(event) => event.preventDefault()}
          className={cn(
            "relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-inset",
            view.scale > MIN_SCALE + 1e-3
              ? "cursor-grab active:cursor-grabbing"
              : "cursor-zoom-in",
          )}
        >
          {src ? (
            <img
              src={src}
              alt={alt}
              draggable={false}
              data-testid="image-lightbox-image"
              decoding="async"
              style={{
                transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
              }}
              className="max-h-full max-w-full touch-none object-contain transition-transform duration-100 ease-out select-none will-change-transform"
            />
          ) : (
            <p className="text-sm text-white/70">图片暂不可用</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
