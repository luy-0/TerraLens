import { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  searchCities,
  type CitySearchPlace,
} from "@/lib/city-search";
import { cn } from "@/lib/utils";

/**
 * 地图上的城市搜索入口与面板。组件只产出“选中了哪个城市”，不接收也不
 * 触发选点 / 提交回调；父组件必须只把结果用于地图 `flyTo`。
 */
export function CitySearchControl({
  places,
  onSelect,
}: {
  places: readonly CitySearchPlace[];
  onSelect: (place: CitySearchPlace) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descriptionId = `${baseId}-description`;
  const listboxId = `${baseId}-results`;
  const optionId = (placeId: string) =>
    `${baseId}-option-${placeId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const results = searchCities(places, query);
  const hasQuery = query.trim().length > 0;
  const selectedResult =
    results.length > 0
      ? results[Math.min(activeIndex, results.length - 1)]
      : undefined;

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
    toggleRef.current?.focus();
  };

  const choose = (place: CitySearchPlace) => {
    onSelect(place);
    close();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    // 中文等输入法组词期间：Enter 是“确认候选词”，方向键在候选列表里移动
    // （Safari / 旧版浏览器还会报 keyCode 229）。这些按键属于输入法，不能
    // 被当成面板的选中 / 列表导航，否则会误选城市并挡住组词确认。
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (results.length === 0) return;
      event.preventDefault();
      setActiveIndex((current) => {
        const next = event.key === "ArrowDown" ? current + 1 : current - 1;
        return (next + results.length) % results.length;
      });
      return;
    }
    if (event.key === "Enter" && selectedResult) {
      event.preventDefault();
      choose(selectedResult.place);
    }
  };

  return (
    <div
      className="relative flex flex-col items-end"
      onKeyDown={handleKeyDown}
    >
      <button
        ref={toggleRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        onPointerDown={(event) => event.stopPropagation()}
        aria-label="搜索城市定位地图视野"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="city-search-toggle"
        title="搜索城市（只移动地图视野）"
        className="border-border bg-background text-foreground hover:bg-accent focus-visible:ring-ring flex size-8 items-center justify-center rounded-md border shadow-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <Search className="size-4" />
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="关闭城市搜索"
            data-testid="city-search-backdrop"
            onClick={close}
            onPointerDown={(event) => event.stopPropagation()}
            className="fixed inset-0 z-[100] cursor-default bg-black/40 backdrop-blur-[1px]"
          />
          <div
            role="dialog"
            aria-modal="false"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            data-testid="city-search-panel"
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            className="bg-background fixed top-1/2 left-1/2 z-[101] flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-y-auto rounded-xl border p-3 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id={titleId} className="text-sm font-semibold">
                  搜索城市
                </h2>
                <p
                  id={descriptionId}
                  className="text-muted-foreground mt-0.5 text-[11px] leading-relaxed"
                >
                  选中只移动地图视野，不会选择或提交答案。
                </p>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="关闭城市搜索"
                className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring -mt-1 -mr-1 flex size-7 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none"
              >
                <X className="size-4" />
              </button>
            </div>

            <Input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="城市名或省份"
              aria-label="搜索城市"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={results.length > 0}
              aria-controls={results.length > 0 ? listboxId : undefined}
              aria-activedescendant={
                selectedResult ? optionId(selectedResult.place.id) : undefined
              }
              autoComplete="off"
              spellCheck={false}
              data-testid="city-search-input"
              className="h-9"
            />

            {!hasQuery && (
              <p
                role="status"
                className="text-muted-foreground px-1 py-2 text-xs"
              >
                输入城市名称，如“杭州”“盐城”；也可以输入所属省份（如“浙江”）。
              </p>
            )}

            {hasQuery && results.length === 0 && (
              <p
                role="status"
                data-testid="city-search-empty"
                className="text-muted-foreground px-1 py-2 text-xs leading-relaxed"
              >
                没有找到匹配的城市，请换个城市名或省份再试。
              </p>
            )}

            {results.length > 0 && (
              <ul
                id={listboxId}
                role="listbox"
                aria-label="城市搜索结果"
                className="max-h-64 overflow-y-auto pr-0.5"
              >
                {results.map((result, index) => (
                  <li
                    key={result.place.id}
                    id={optionId(result.place.id)}
                    role="option"
                    aria-selected={index === activeIndex}
                    data-testid={`city-search-option-${result.place.id}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(result.place)}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                      index === activeIndex
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/60",
                    )}
                  >
                    <span className="truncate font-medium">{result.place.name}</span>
                    <span className="text-muted-foreground shrink-0 text-[11px]">
                      {result.place.province}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={close}
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-md px-2 py-1 text-xs focus-visible:ring-2 focus-visible:outline-none"
              >
                取消
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
