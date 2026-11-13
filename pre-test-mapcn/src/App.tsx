import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanelLeftOpen } from "lucide-react";

import { MapPane } from "@/components/MapPane";
import { Sidebar, type SidebarProps } from "@/components/Sidebar";
import {
  formatLngLat,
  parseCoordinates,
  reverseGeocode,
  searchPlaces,
} from "@/lib/geocode";
import { searchLocal } from "@/data/places";
import type { FocusTarget, MapStatus, PickedPoint, Place } from "@/types";

const STORAGE = {
  points: "mapcn.points",
  theme: "mapcn.theme",
  clickToAdd: "mapcn.clickToAdd",
};

function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `p-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadPoints(): PickedPoint[] {
  try {
    const raw = localStorage.getItem(STORAGE.points);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is PickedPoint => {
      if (!entry || typeof entry !== "object") return false;
      const point = entry as PickedPoint;
      return (
        typeof point.id === "string" &&
        typeof point.name === "string" &&
        Array.isArray(point.coordinates) &&
        point.coordinates.length === 2 &&
        point.coordinates.every((value) => typeof value === "number") &&
        typeof point.createdAt === "number"
      );
    });
  } catch {
    return [];
  }
}

function loadTheme(): "light" | "dark" {
  const stored = localStorage.getItem(STORAGE.theme);
  if (stored === "light" || stored === "dark") return stored;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function loadClickToAdd() {
  return localStorage.getItem(STORAGE.clickToAdd) !== "false";
}

function mergePlaces(primary: Place[], secondary: Place[]) {
  const merged = [...primary];
  for (const candidate of secondary) {
    const duplicate = merged.some(
      (place) =>
        place.name === candidate.name &&
        Math.abs(place.coordinates[0] - candidate.coordinates[0]) < 0.05 &&
        Math.abs(place.coordinates[1] - candidate.coordinates[1]) < 0.05,
    );
    if (!duplicate) merged.push(candidate);
  }
  return merged;
}

function fallbackCopy(text: string) {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(area);
  return ok;
}

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">(loadTheme);
  const [points, setPoints] = useState<PickedPoint[]>(loadPoints);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clickToAdd, setClickToAdd] = useState(loadClickToAdd);
  const [panelOpen, setPanelOpen] = useState(false);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);

  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const [fitNonce, setFitNonce] = useState(0);
  const [status, setStatus] = useState<MapStatus>({
    center: [104.6, 35.4],
    zoom: 3.6,
  });
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const toastTimer = useRef<number | null>(null);
  const nonce = useRef(0);

  const notify = useCallback((text: string) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text });
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem(STORAGE.theme, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(STORAGE.points, JSON.stringify(points));
  }, [points]);

  useEffect(() => {
    localStorage.setItem(STORAGE.clickToAdd, String(clickToAdd));
  }, [clickToAdd]);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const coordinateHit = useMemo<Place | null>(() => {
    const coordinates = parseCoordinates(query);
    if (!coordinates) return null;
    return {
      id: "coordinate-input",
      name: "按坐标定位",
      detail: formatLngLat(coordinates),
      coordinates,
      kind: "坐标",
      source: "coordinate",
    };
  }, [query]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearching(false);
      setSearchError(null);
      setUsedFallback(false);
      return;
    }
    if (parseCoordinates(trimmed)) {
      setResults([]);
      setSearching(false);
      setSearchError(null);
      setUsedFallback(false);
      return;
    }

    const controller = new AbortController();
    const local = searchLocal(trimmed);
    // Show built-in places right away; the online results replace them once
    // Photon responds (it can take a few seconds on some networks).
    setResults(local);
    setUsedFallback(false);
    setSearchError(null);
    setSearching(true);

    const timer = window.setTimeout(async () => {
      try {
        const places = await searchPlaces(trimmed, controller.signal);
        if (controller.signal.aborted) return;
        setResults(mergePlaces(places, local));
        setUsedFallback(false);
        setSearchError(null);
      } catch (error) {
        if (controller.signal.aborted) return;
        setResults(local);
        setUsedFallback(local.length > 0);
        setSearchError(
          local.length > 0
            ? null
            : error instanceof Error
              ? error.message
              : "搜索服务暂不可用",
        );
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 420);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const flyTo = useCallback((coordinates: [number, number], zoom?: number) => {
    nonce.current += 1;
    setFocus({
      lon: coordinates[0],
      lat: coordinates[1],
      zoom,
      nonce: nonce.current,
    });
  }, []);

  const addPoint = useCallback(
    (place: {
      name: string;
      detail?: string;
      coordinates: [number, number];
      resolve?: boolean;
    }) => {
      const [lon, lat] = place.coordinates;
      const existing = points.find(
        (point) =>
          Math.abs(point.coordinates[0] - lon) < 0.00002 &&
          Math.abs(point.coordinates[1] - lat) < 0.00002,
      );

      if (existing) {
        setSelectedId(existing.id);
        flyTo(existing.coordinates);
        notify(`该位置已在选点列表中（${formatLngLat(existing.coordinates)}）`);
        return;
      }

      const point: PickedPoint = {
        id: createId(),
        name: place.name,
        detail: place.detail ?? "",
        coordinates: [lon, lat],
        createdAt: Date.now(),
        resolving: place.resolve,
      };

      setPoints((current) => [...current, point]);
      setSelectedId(point.id);
      setPanelOpen(false);

      if (place.resolve) {
        void reverseGeocode(lon, lat).then((result) => {
          setPoints((current) =>
            current.map((entry) =>
              entry.id === point.id
                ? {
                    ...entry,
                    name: result?.name ?? entry.name,
                    detail: result?.detail ?? entry.detail,
                    resolving: false,
                  }
                : entry,
            ),
          );
        });
      }

      notify(`已添加选点：${point.name}`);
    },
    [points, flyTo, notify],
  );

  const handlePickPlace = useCallback(
    (place: Place) => {
      const zoom = place.kind === "城市" ? 11 : 14;
      flyTo(place.coordinates, zoom);
      addPoint({
        name: place.name,
        detail: place.detail,
        coordinates: place.coordinates,
      });
      setQuery("");
    },
    [addPoint, flyTo],
  );

  const handleMapPick = useCallback(
    (coordinates: [number, number]) => {
      addPoint({
        name: `地图选点 ${points.length + 1}`,
        detail: "正在解析地址…",
        coordinates,
        resolve: true,
      });
    },
    [addPoint, points.length],
  );

  const handleLocate = useCallback(
    (coordinates: [number, number]) => {
      flyTo(coordinates, 14);
      addPoint({
        name: "我的位置",
        detail: "浏览器定位",
        coordinates,
        resolve: true,
      });
    },
    [addPoint, flyTo],
  );

  const handleMovePoint = useCallback(
    (id: string, coordinates: [number, number]) => {
      setPoints((current) =>
        current.map((point) =>
          point.id === id
            ? { ...point, coordinates, resolving: true }
            : point,
        ),
      );
      setSelectedId(id);
      void reverseGeocode(coordinates[0], coordinates[1]).then((result) => {
        setPoints((current) =>
          current.map((point) =>
            point.id === id
              ? {
                  ...point,
                  name: result?.name ?? point.name,
                  detail: result?.detail ?? point.detail,
                  resolving: false,
                }
              : point,
          ),
        );
      });
    },
    [],
  );

  const handleDelete = useCallback((id: string) => {
    setPoints((current) => current.filter((point) => point.id !== id));
    setSelectedId((current) => (current === id ? null : current));
  }, []);

  const handleClearAll = useCallback(() => {
    setPoints([]);
    setSelectedId(null);
    notify("已清空所有选点");
  }, [notify]);

  const handleCopy = useCallback(
    async (text: string) => {
      let copied = false;
      if (window.isSecureContext && navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(text);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied) copied = fallbackCopy(text);
      notify(copied ? `已复制坐标：${text}` : `坐标：${text}`);
    },
    [notify],
  );

  const sidebarProps: SidebarProps = {
    query,
    onQueryChange: setQuery,
    results,
    searching,
    searchError,
    usedFallback,
    coordinateHit,
    points,
    selectedId,
    theme,
    onToggleTheme: () =>
      setTheme((current) => (current === "dark" ? "light" : "dark")),
    onPickResult: handlePickPlace,
    onSelect: setSelectedId,
    onDelete: handleDelete,
    onClearAll: handleClearAll,
    onFly: (point) => {
      setSelectedId(point.id);
      flyTo(point.coordinates, 15);
    },
    onFitAll: () => {
      setFitNonce((value) => value + 1);
      setPanelOpen(false);
    },
    onCopy: (text) => void handleCopy(text),
  };

  return (
    <div className="bg-background flex h-dvh w-full overflow-hidden">
      <div className="hidden w-[368px] shrink-0 md:block">
        <Sidebar {...sidebarProps} />
      </div>

      {panelOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="关闭面板"
            onClick={() => setPanelOpen(false)}
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
          />
          <div className="panel-in absolute inset-y-0 left-0 w-[88%] max-w-sm shadow-2xl">
            <Sidebar
              {...sidebarProps}
              onClosePanel={() => setPanelOpen(false)}
            />
          </div>
        </div>
      )}

      <main className="relative min-w-0 flex-1">
        <MapPane
          points={points}
          selectedId={selectedId}
          clickToAdd={clickToAdd}
          theme={theme}
          focus={focus}
          fitNonce={fitNonce}
          status={status}
          onPick={handleMapPick}
          onSelect={setSelectedId}
          onDelete={handleDelete}
          onMovePoint={handleMovePoint}
          onStatusChange={setStatus}
          onLocate={handleLocate}
          onToggleClickToAdd={() => {
            const next = !clickToAdd;
            setClickToAdd(next);
            notify(next ? "已开启点击选点" : "已关闭点击选点");
          }}
          onCopy={(text) => void handleCopy(text)}
        />

        <button
          type="button"
          onClick={() => setPanelOpen(true)}
          className="border-border bg-background/90 text-foreground hover:bg-accent absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium shadow-sm backdrop-blur md:hidden"
        >
          <PanelLeftOpen className="size-3.5" />
          搜索 / 选点
        </button>

        {toast && (
          <div
            key={toast.id}
            className="toast-in border-border bg-popover text-popover-foreground pointer-events-none absolute bottom-16 left-1/2 z-50 -translate-x-1/2 rounded-lg border px-3 py-2 text-xs shadow-lg"
          >
            {toast.text}
          </div>
        )}
      </main>
    </div>
  );
}
