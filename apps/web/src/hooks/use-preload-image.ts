import { useEffect } from "react";

/**
 * 预加载图片，避免揭题瞬间出现黑屏 / 闪烁。
 * 完整视图在准备期就下发图片 URL；这里只提前下载，是否展示由揭题时刻决定。
 */
export function usePreloadImage(url: string | null | undefined): void {
  useEffect(() => {
    if (!url || typeof Image === "undefined") return;
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    return () => {
      // 取消尚未完成的下载；已缓存的部分浏览器会保留。
      image.src = "";
    };
  }, [url]);
}
