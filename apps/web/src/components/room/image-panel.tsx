import { useCallback, useEffect, useRef, useState } from "react";
import { ImageOff, Image as ImageIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type ImageStatus = "loading" | "loaded" | "error";

/** 加载状态始终和“哪一张图片”绑在一起，避免旧 src 的事件污染新图片。 */
type LoadState = {
  src: string | null;
  status: ImageStatus;
  size: { width: number; height: number } | null;
};

/**
 * 图片可能早于 React 绑定 `onLoad` 就已经从缓存完成（`complete` 已为 true，
 * `load` 事件不再补发）。只探测一次不够稳，因此在挂载后做有限次兜底探测，
 * 任何一次发现 `complete` 就落定状态，绝不停留在 loading / opacity-0。
 */
const PROBE_DELAYS_MS = [0, 60, 200, 600, 1500];

const DEFAULT_RATIO = 16 / 9;

export function ImagePanel({
  src,
  alt,
  className,
  imageClassName,
  emptyLabel = "还没有图片",
  fit = "contain",
  adaptive = false,
  maxHeight = "52vh",
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  imageClassName?: string;
  emptyLabel?: string;
  fit?: "contain" | "cover";
  /**
   * 让面板盒子跟随图片真实宽高比（宽度撑满容器、高度不超过 `maxHeight`），
   * 从而不产生信箱黑边。默认关闭，保持既有固定框布局。
   */
  adaptive?: boolean;
  /** `adaptive` 模式下的高度上限（CSS 长度）。 */
  maxHeight?: string;
}) {
  const currentSrc = src ?? null;
  const [state, setState] = useState<LoadState>(() => ({
    src: currentSrc,
    status: currentSrc ? "loading" : "error",
    size: null,
  }));
  const imageRef = useRef<HTMLImageElement | null>(null);

  // 当前渲染的 src：`settle` 只接受它的结果，旧 src 迟到的 load/error 一律丢弃。
  const latestSrc = useRef(currentSrc);
  latestSrc.current = currentSrc;

  const settle = useCallback(
    (target: string | null, status: ImageStatus, image?: HTMLImageElement | null) => {
      if (latestSrc.current !== target) return;
      const size =
        status === "loaded" && image && image.naturalWidth > 0
          ? { width: image.naturalWidth, height: image.naturalHeight }
          : null;
      setState((current) =>
        current.src === target &&
        current.status === status &&
        current.size?.width === size?.width &&
        current.size?.height === size?.height
          ? current
          : { src: target, status, size },
      );
    },
    [],
  );

  // 元素挂载 / 换 src 后同步探测：缓存命中时 load 事件可能已经错过。
  const attachImage = useCallback(
    (element: HTMLImageElement | null) => {
      imageRef.current = element;
      if (!element || !currentSrc) return;
      if (element.complete) {
        settle(
          currentSrc,
          element.naturalWidth > 0 ? "loaded" : "error",
          element,
        );
      }
    },
    [currentSrc, settle],
  );

  useEffect(() => {
    if (!currentSrc) return;
    const timers = PROBE_DELAYS_MS.map((delay) =>
      window.setTimeout(() => {
        const image = imageRef.current;
        if (!image || image.getAttribute("src") !== currentSrc) return;
        if (!image.complete) return;
        settle(
          currentSrc,
          image.naturalWidth > 0 ? "loaded" : "error",
          image,
        );
      }, delay),
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [currentSrc, settle]);

  // src 变化后、新图片落定前，状态按 loading 处理，不沿用上一张图片的结论。
  const isCurrent = state.src === currentSrc;
  const status: ImageStatus = currentSrc
    ? isCurrent
      ? state.status
      : "loading"
    : "error";
  const size = isCurrent ? state.size : null;

  // `adaptive` 盒子尺寸：宽度取容器宽度与 `maxHeight × 比例` 的较小值，
  // 配合 aspect-ratio 得到与图片完全一致的盒子，object-contain 不再留黑边。
  const ratio = size && size.height > 0 ? size.width / size.height : DEFAULT_RATIO;
  const boxStyle = adaptive
    ? {
        width: `min(100%, calc(${maxHeight} * ${ratio}))`,
        maxHeight,
        aspectRatio: size
          ? `${size.width} / ${size.height}`
          : `${DEFAULT_RATIO}`,
      }
    : undefined;

  return (
    <div
      style={boxStyle}
      className={cn(
        "relative overflow-hidden rounded-lg border bg-neutral-950/90 dark:bg-black/60",
        adaptive && "mx-auto bg-transparent",
        className,
      )}
    >
      {currentSrc ? (
        <>
          {status === "loading" && (
            <div className="image-placeholder absolute inset-0" aria-hidden />
          )}
          <img
            key={currentSrc}
            ref={attachImage}
            src={currentSrc}
            alt={alt}
            loading="eager"
            decoding="async"
            onLoad={(event) => {
              const image = event.currentTarget;
              if (image.getAttribute("src") !== currentSrc) return;
              settle(currentSrc, image.naturalWidth > 0 ? "loaded" : "error", image);
            }}
            onError={(event) => {
              const image = event.currentTarget;
              if (image.getAttribute("src") !== currentSrc) return;
              settle(currentSrc, "error", image);
            }}
            className={cn(
              "transition-opacity duration-300",
              adaptive ? "absolute inset-0 h-full w-full" : "h-full w-full",
              fit === "contain" ? "object-contain" : "object-cover",
              status === "loaded" ? "opacity-100" : "opacity-0",
              imageClassName,
            )}
          />
          {status === "error" && (
            <div className="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/90 p-6 text-center text-sm">
              <ImageOff className="size-5" />
              图片加载失败
            </div>
          )}
        </>
      ) : (
        <div className="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm">
          <ImageIcon className="size-5" />
          {emptyLabel}
        </div>
      )}
    </div>
  );
}
