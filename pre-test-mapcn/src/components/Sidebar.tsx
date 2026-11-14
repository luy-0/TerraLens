import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Crosshair,
  Loader2,
  MapPin,
  Maximize2,
  Moon,
  Search,
  Sun,
  Trash2,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { formatCoordinates, formatLngLat } from "@/lib/geocode";
import type { Place, PickedPoint } from "@/types";

const QUICK_PICKS = ["北京", "上海", "杭州西湖", "秦始皇兵马俑", "香港", "三亚"];

export type SidebarProps = {
  query: string;
  onQueryChange: (value: string) => void;
  results: Place[];
  searching: boolean;
  searchError: string | null;
  usedFallback: boolean;
  coordinateHit: Place | null;
  points: PickedPoint[];
  selectedId: string | null;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onPickResult: (place: Place) => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onFly: (point: PickedPoint) => void;
  onFitAll: () => void;
  onCopy: (text: string) => void;
  onClosePanel?: () => void;
};

export function Sidebar({
  query,
  onQueryChange,
  results,
  searching,
  searchError,
  usedFallback,
  coordinateHit,
  points,
  selectedId,
  theme,
  onToggleTheme,
  onPickResult,
  onSelect,
  onDelete,
  onClearAll,
  onFly,
  onFitAll,
  onCopy,
  onClosePanel,
}: SidebarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const list: Place[] = coordinateHit ? [coordinateHit, ...results] : results;

  useEffect(() => {
    setActiveIndex(0);
  }, [query, results.length]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const copyPoint = (point: PickedPoint) => {
    onCopy(formatLngLat(point.coordinates));
    setCopiedId(point.id);
    window.setTimeout(() => setCopiedId(null), 1400);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, list.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = list[activeIndex] ?? list[0];
      if (target) onPickResult(target);
    } else if (event.key === "Escape") {
      onQueryChange("");
      inputRef.current?.blur();
    }
  };

  return (
    <aside className="bg-card flex h-full w-full flex-col border-r">
      <header className="flex items-center justify-between gap-2 px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="from-primary to-primary/70 text-primary-foreground flex size-9 items-center justify-center rounded-lg bg-gradient-to-br shadow-sm">
            <MapPin className="size-4" strokeWidth={2.2} />
          </div>
          <div className="leading-tight">
            <h1 className="text-[15px] font-semibold tracking-tight">
              MapCN 探索
            </h1>
            <p className="text-muted-foreground text-[11px]">
              地图查看 · 地点搜索 · 地图选点
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="切换主题"
            title="切换明暗主题"
            className="text-muted-foreground hover:bg-accent hover:text-foreground inline-flex size-8 items-center justify-center rounded-md transition-colors"
          >
            {theme === "dark" ? (
              <Sun className="size-4" />
            ) : (
              <Moon className="size-4" />
            )}
          </button>
          {onClosePanel && (
            <button
              type="button"
              onClick={onClosePanel}
              aria-label="关闭面板"
              className="text-muted-foreground hover:bg-accent hover:text-foreground inline-flex size-8 items-center justify-center rounded-md transition-colors md:hidden"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </header>

      <div className="px-4 pb-3">
        <div className="border-input bg-background focus-within:ring-ring/40 flex items-center gap-2 rounded-lg border px-2.5 py-2 shadow-xs transition-shadow focus-within:ring-2">
          <Search className="text-muted-foreground size-4 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="搜索城市、景点或 lng,lat 坐标"
            aria-label="搜索地点"
            className="placeholder:text-muted-foreground/80 w-full bg-transparent text-sm outline-none"
          />
          {searching && (
            <Loader2 className="text-muted-foreground size-4 shrink-0 animate-spin" />
          )}
          {!searching && query && (
            <button
              type="button"
              onClick={() => onQueryChange("")}
              aria-label="清空搜索"
              className="text-muted-foreground hover:text-foreground shrink-0"
            >
              <X className="size-3.5" />
            </button>
          )}
          <kbd className="border-border bg-muted text-muted-foreground hidden shrink-0 rounded border px-1 py-0.5 font-mono text-[10px] sm:block">
            ⌘K
          </kbd>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {QUICK_PICKS.map((pick) => (
            <button
              key={pick}
              type="button"
              onClick={() => onQueryChange(pick)}
              className="border-border text-muted-foreground hover:bg-accent hover:text-foreground rounded-full border px-2 py-0.5 text-[11px] transition-colors"
            >
              {pick}
            </button>
          ))}
        </div>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto border-t">
        <section className="px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-muted-foreground text-[11px] font-semibold tracking-wider uppercase">
              搜索结果
            </h2>
            <span className="text-muted-foreground/70 text-[10px]">
              {query ? `${list.length} 条` : "输入关键词"}
            </span>
          </div>

          {usedFallback && (
            <p className="bg-muted/60 text-muted-foreground mb-2 rounded-md px-2 py-1.5 text-[11px]">
              在线搜索暂不可用，已使用内置示例地点。
            </p>
          )}
          {searchError && !usedFallback && (
            <p className="text-destructive mb-2 text-[11px]">{searchError}</p>
          )}

          {!query && (
            <p className="text-muted-foreground/80 text-xs leading-relaxed">
              输入地点名称即可搜索（数据来自 OpenStreetMap / Photon），也支持
              直接输入坐标，例如{" "}
              <span className="text-foreground font-mono">120.15,30.27</span>。
            </p>
          )}

          {query && !searching && list.length === 0 && !searchError && (
            <p className="text-muted-foreground/80 text-xs">
              没有找到「{query}」，换个关键词或直接点击地图选点。
            </p>
          )}

          <ul className="mt-1 space-y-1">
            {list.map((place, index) => (
              <li key={place.id}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => onPickResult(place)}
                  className={cn(
                    "group flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors",
                    index === activeIndex ? "bg-accent" : "hover:bg-accent/60",
                  )}
                >
                  <span className="bg-secondary text-muted-foreground mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md">
                    {place.source === "coordinate" ? (
                      <Crosshair className="size-3.5" />
                    ) : (
                      <MapPin className="size-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium">
                        {place.name}
                      </span>
                      <span className="bg-muted text-muted-foreground shrink-0 rounded px-1 py-px text-[10px]">
                        {place.kind}
                      </span>
                    </span>
                    {place.detail && (
                      <span className="text-muted-foreground mt-0.5 block truncate text-[11px]">
                        {place.detail}
                      </span>
                    )}
                    <span className="text-muted-foreground/70 mt-0.5 block font-mono text-[10px]">
                      {formatCoordinates(place.coordinates)}
                    </span>
                  </span>
                  <ArrowUpRight className="text-muted-foreground/0 group-hover:text-muted-foreground mt-1 size-3.5 shrink-0 transition-colors" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="border-t px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase">
              选点
              <span className="bg-primary/10 text-primary rounded-full px-1.5 py-px font-mono text-[10px] normal-case">
                {points.length}
              </span>
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onFitAll}
                disabled={points.length === 0}
                className="text-muted-foreground hover:bg-accent hover:text-foreground inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] transition-colors disabled:opacity-40"
              >
                <Maximize2 className="size-3" />
                全部
              </button>
              <button
                type="button"
                onClick={onClearAll}
                disabled={points.length === 0}
                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] transition-colors disabled:opacity-40"
              >
                <Trash2 className="size-3" />
                清空
              </button>
            </div>
          </div>

          {points.length === 0 ? (
            <div className="border-border/80 bg-muted/30 text-muted-foreground rounded-lg border border-dashed px-3 py-4 text-[11px] leading-relaxed">
              还没有选点。点击地图任意位置，或搜索后选择一个地点，即可在此记录坐标；标记可以拖动微调。
            </div>
          ) : (
            <ul className="space-y-1.5">
              {points.map((point, index) => (
                <li
                  key={point.id}
                  onClick={() => onSelect(point.id)}
                  className={cn(
                    "group cursor-pointer rounded-lg border px-2.5 py-2 transition-colors",
                    selectedId === point.id
                      ? "border-primary/40 bg-primary/5"
                      : "border-border/70 hover:bg-accent/50",
                  )}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className={cn(
                        "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                        selectedId === point.id
                          ? "bg-primary text-primary-foreground"
                          : "bg-foreground text-background",
                      )}
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[13px] font-medium">
                          {point.name}
                        </p>
                        {point.resolving && (
                          <Loader2 className="text-muted-foreground size-3 shrink-0 animate-spin" />
                        )}
                      </div>
                      {point.detail && (
                        <p className="text-muted-foreground mt-0.5 truncate text-[11px]">
                          {point.detail}
                        </p>
                      )}
                      <p className="text-muted-foreground/70 mt-0.5 font-mono text-[10px]">
                        {formatLngLat(point.coordinates)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        aria-label="定位"
                        title="定位到此选点"
                        onClick={(event) => {
                          event.stopPropagation();
                          onFly(point);
                        }}
                        className="text-muted-foreground hover:bg-background hover:text-foreground inline-flex size-6 items-center justify-center rounded"
                      >
                        <Crosshair className="size-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="复制坐标"
                        title="复制坐标"
                        onClick={(event) => {
                          event.stopPropagation();
                          copyPoint(point);
                        }}
                        className="text-muted-foreground hover:bg-background hover:text-foreground inline-flex size-6 items-center justify-center rounded"
                      >
                        {copiedId === point.id ? (
                          <Check className="size-3" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label="删除选点"
                        title="删除选点"
                        onClick={(event) => {
                          event.stopPropagation();
                          onDelete(point.id);
                        }}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive inline-flex size-6 items-center justify-center rounded"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <footer className="text-muted-foreground/70 border-t px-4 py-2.5 text-[10px] leading-relaxed">
        本地 MapTiler · OSM 2020 · © OpenStreetMap contributors
        <br />
        搜索 Photon · 组件 mapcn / MapLibre GL
      </footer>
    </aside>
  );
}
