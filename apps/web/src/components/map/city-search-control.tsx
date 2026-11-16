import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  CITY_SEARCH_ZOOM,
  PRECISE_SEARCH_ZOOM,
  searchCities,
  type CitySearchPlace,
  type CitySearchSelection,
} from "@/lib/city-search";
import {
  searchPhoton,
  type PreciseSearchPlace,
} from "@/lib/photon-search";
import { cn } from "@/lib/utils";

/** 输入防抖；精确搜索只为视野辅助，不需要逐键请求。 */
export const PRECISE_SEARCH_DEBOUNCE_MS = 400;
/** 单次 Photon 请求超时；失败或超时都降级为本地城市候选。 */
export const PRECISE_SEARCH_TIMEOUT_MS = 6000;

type SearchEntry = {
  key: string;
  kind: "city" | "precise";
  name: string;
  detail: string;
  lon: number;
  lat: number;
  zoom: number;
};

type RemoteState =
  | { status: "idle"; places: PreciseSearchPlace[] }
  | { status: "loading"; places: PreciseSearchPlace[] }
  | { status: "ready"; places: PreciseSearchPlace[] }
  | { status: "error"; places: PreciseSearchPlace[] };

function coordinateKey(lon: number, lat: number): string {
  return `${lon.toFixed(4)},${lat.toFixed(4)}`;
}

/**
 * 地图上的搜索入口与面板。组件只产出“选中了哪个定位目标”，不接收也不
 * 触发选点 / 提交回调；父组件必须只把结果用于地图 `flyTo`。
 *
 * - `preciseEnabled=false`：只查本地 297 条城市清单，绝不发起网络请求。
 * - `preciseEnabled=true`：本地城市候选 + 浏览器直连 Photon 的精确地点。
 *   输入防抖 400ms，旧请求与关闭 / 切题 / 开关变化都会取消；迟到结果忽略。
 */
export function CitySearchControl({
  places,
  preciseEnabled = false,
  resetKey,
  onSelect,
}: {
  places: readonly CitySearchPlace[];
  preciseEnabled?: boolean;
  /** 切题等外部重置信号；变化时取消进行中的精确搜索。 */
  resetKey?: string;
  onSelect: (selection: CitySearchSelection) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [remote, setRemote] = useState<RemoteState>({ status: "idle", places: [] });
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descriptionId = `${baseId}-description`;
  const listboxId = `${baseId}-results`;
  const optionId = (key: string) =>
    `${baseId}-option-${key.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  // 精确搜索：防抖 + 取消旧请求 + 超时；关闭 / 切题 / 开关变化都取消。
  useEffect(() => {
    if (!preciseEnabled || !open) {
      setRemote({ status: "idle", places: [] });
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setRemote({ status: "idle", places: [] });
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    setRemote({ status: "loading", places: [] });

    const debounceId = setTimeout(() => {
      timeoutId = setTimeout(
        () => controller.abort(),
        PRECISE_SEARCH_TIMEOUT_MS,
      );
      searchPhoton(trimmed, controller.signal)
        .then((found) => {
          // 旧请求（换词 / 关闭 / 切题 / 关开关）完成后一律丢弃。
          if (cancelled) return;
          setRemote({ status: "ready", places: found });
        })
        .catch(() => {
          if (cancelled) return;
          setRemote({ status: "error", places: [] });
        })
        .finally(() => {
          if (timeoutId !== undefined) clearTimeout(timeoutId);
        });
    }, PRECISE_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(debounceId);
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      controller.abort();
    };
  }, [open, preciseEnabled, query, resetKey]);

  const cityResults = useMemo(
    () => searchCities(places, query),
    [places, query],
  );

  const entries = useMemo<SearchEntry[]>(() => {
    const merged: SearchEntry[] = cityResults.map((result) => ({
      key: `city:${result.place.id}`,
      kind: "city",
      name: result.place.name,
      detail: result.place.province,
      lon: result.place.lon,
      lat: result.place.lat,
      zoom: CITY_SEARCH_ZOOM,
    }));
    if (preciseEnabled) {
      const seen = new Set(merged.map((entry) => coordinateKey(entry.lon, entry.lat)));
      for (const place of remote.places) {
        const key = coordinateKey(place.lon, place.lat);
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push({
          key: `precise:${place.id}`,
          kind: "precise",
          name: place.name,
          detail: place.detail,
          lon: place.lon,
          lat: place.lat,
          zoom: PRECISE_SEARCH_ZOOM,
        });
      }
    }
    return merged;
  }, [cityResults, preciseEnabled, remote.places]);

  const hasQuery = query.trim().length > 0;
  const selectedEntry =
    entries.length > 0
      ? entries[Math.min(activeIndex, entries.length - 1)]
      : undefined;

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // 远端结果到达或减少后，避免高亮停在越界位置。
  useEffect(() => {
    setActiveIndex((current) =>
      entries.length === 0 ? 0 : Math.min(current, entries.length - 1),
    );
  }, [entries.length]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
    toggleRef.current?.focus();
  };

  const choose = (entry: SearchEntry) => {
    onSelect({
      id: entry.key,
      lon: entry.lon,
      lat: entry.lat,
      zoom: entry.zoom,
    });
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
      if (entries.length === 0) return;
      event.preventDefault();
      setActiveIndex((current) => {
        const next = event.key === "ArrowDown" ? current + 1 : current - 1;
        return (next + entries.length) % entries.length;
      });
      return;
    }
    if (event.key === "Enter" && selectedEntry) {
      event.preventDefault();
      choose(selectedEntry);
    }
  };

  const loading = preciseEnabled && hasQuery && remote.status === "loading";
  const failed = preciseEnabled && hasQuery && remote.status === "error";
  const noPreciseMatch =
    preciseEnabled &&
    hasQuery &&
    remote.status === "ready" &&
    remote.places.length === 0;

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
                  {preciseEnabled
                    ? "精确搜索会联网查询公共 Photon 服务；选中只移动地图视野，不会选择或提交答案。"
                    : "选中只移动地图视野，不会选择或提交答案。"}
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
              placeholder={preciseEnabled ? "城市、地点或地址" : "城市名或省份"}
              aria-label="搜索城市"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={entries.length > 0}
              aria-controls={entries.length > 0 ? listboxId : undefined}
              aria-activedescendant={
                selectedEntry ? optionId(selectedEntry.key) : undefined
              }
              autoComplete="off"
              spellCheck={false}
              data-testid="city-search-input"
              className="h-9"
            />

            {!hasQuery && (
              <p
                role="status"
                className="text-muted-foreground px-1 py-2 text-xs leading-relaxed"
              >
                {preciseEnabled
                  ? "输入城市名称，如“杭州”；也可以联网搜索精确地点、地址，如“西湖”。"
                  : "输入城市名称，如“杭州”“盐城”；也可以输入所属省份（如“浙江”）。"}
              </p>
            )}

            {loading && (
              <p
                role="status"
                data-testid="city-search-precise-loading"
                className="text-muted-foreground flex items-center gap-1.5 px-1 py-1 text-xs"
              >
                <Loader2 className="size-3.5 animate-spin" />
                正在联网搜索精确地点…
              </p>
            )}

            {failed && (
              <p
                role="status"
                data-testid="city-search-precise-error"
                className="text-muted-foreground px-1 py-1 text-xs leading-relaxed"
              >
                联网精确搜索暂不可用，已保留本地城市候选；请稍后重试或改用城市搜索。
              </p>
            )}

            {hasQuery && entries.length === 0 && !loading && !failed && (
              <p
                role="status"
                data-testid="city-search-empty"
                className="text-muted-foreground px-1 py-2 text-xs leading-relaxed"
              >
                {preciseEnabled
                  ? "没有找到匹配的城市或地点，请换个关键词再试。"
                  : "没有找到匹配的城市，请换个城市名或省份再试。"}
              </p>
            )}

            {noPreciseMatch && cityResults.length > 0 && (
              <p
                data-testid="city-search-precise-empty"
                className="text-muted-foreground px-1 text-[11px] leading-relaxed"
              >
                未找到匹配的精确地点，可继续使用本地城市候选。
              </p>
            )}

            {entries.length > 0 && (
              <ul
                id={listboxId}
                role="listbox"
                aria-label="城市搜索结果"
                className="max-h-64 overflow-y-auto pr-0.5"
              >
                {entries.map((entry, index) => (
                  <li
                    key={entry.key}
                    id={optionId(entry.key)}
                    role="option"
                    aria-selected={index === activeIndex}
                    data-testid={`city-search-option-${entry.key}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(entry)}
                    className={cn(
                      "flex cursor-pointer items-start justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                      index === activeIndex
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/60",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{entry.name}</span>
                        {entry.kind === "precise" && (
                          <span className="border-border text-muted-foreground shrink-0 rounded border px-1 text-[10px] leading-4">
                            联网
                          </span>
                        )}
                      </span>
                      {entry.kind === "precise" && entry.detail.length > 0 && (
                        <span className="text-muted-foreground mt-0.5 block truncate text-[11px]">
                          {entry.detail}
                        </span>
                      )}
                    </span>
                    <span className="text-muted-foreground mt-0.5 shrink-0 text-[11px]">
                      {entry.kind === "city"
                        ? entry.detail
                        : entry.detail.length > 0
                          ? ""
                          : "地点"}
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
