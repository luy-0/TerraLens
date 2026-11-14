import { useEffect, useState } from "react";
import { ImageOff, Image as ImageIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export function ImagePanel({
  src,
  alt,
  className,
  imageClassName,
  emptyLabel = "还没有图片",
  fit = "contain",
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  imageClassName?: string;
  emptyLabel?: string;
  fit?: "contain" | "cover";
}) {
  const [state, setState] = useState<"loading" | "loaded" | "error">("loading");

  useEffect(() => {
    setState(src ? "loading" : "error");
  }, [src]);

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border bg-neutral-950/90 dark:bg-black/60",
        className,
      )}
    >
      {src ? (
        <>
          {state === "loading" && (
            <div className="image-placeholder absolute inset-0" aria-hidden />
          )}
          <img
            key={src}
            src={src}
            alt={alt}
            loading="eager"
            decoding="async"
            onLoad={() => setState("loaded")}
            onError={() => setState("error")}
            className={cn(
              "h-full w-full transition-opacity duration-300",
              fit === "contain" ? "object-contain" : "object-cover",
              state === "loaded" ? "opacity-100" : "opacity-0",
              imageClassName,
            )}
          />
          {state === "error" && (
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
