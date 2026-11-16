import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { MapMouseEvent } from "maplibre-gl";
import { AlertTriangle, Check } from "lucide-react";

import { CitySearchControl } from "@/components/map/city-search-control";
import {
  CitySearchFlyTo,
  type CitySearchFlyTarget,
} from "@/components/map/city-search-fly-to";
import {
  Map,
  MapControls,
  MapMarker,
  MarkerContent,
  useMap,
} from "@/components/ui/map";
import { localMapStyles } from "@/lib/map-styles";
import {
  citySearchPlaces as defaultCitySearchPlaces,
} from "@/lib/city-search-data";
import type { CitySearchPlace } from "@/lib/city-search";
import { formatCoordinates } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Coordinates } from "@/lib/api/types";

export type MapPoint = {
  id: string;
  coordinates: Coordinates;
  label: string;
  sublabel?: string;
  number?: number;
  tone?: "pick" | "answer" | "player" | "correct";
};

type LocationPickerProps = {
  value: Coordinates | null;
  onChange?: (coordinates: Coordinates) => void;
  markers?: MapPoint[];
  focus?: Coordinates | null;
  fitMarkers?: boolean;
  disabled?: boolean;
  className?: string;
  initialZoom?: number;
  hint?: string;
  /** 仅开启且处于允许作答状态时由父组件传入 true。 */
  citySearchEnabled?: boolean;
  /** 精确搜索（联网）是否可用；开启时必定同时启用城市搜索。 */
  citySearchPreciseEnabled?: boolean;
  /** 切题等外部重置信号；变化时取消进行中的精确搜索。 */
  citySearchResetKey?: string;
  /** 测试 / 嵌入时可注入清单；默认使用构建期打包的本地城市清单。 */
  citySearchPlaces?: readonly CitySearchPlace[];
};

const CHINA_CENTER: [number, number] = [104.6, 35.4];

function MapClickHandler({
  enabled,
  onPick,
}: {
  enabled: boolean;
  onPick: (coordinates: Coordinates) => void;
}) {
  const { map, isLoaded } = useMap();
  const handlerRef = useRef(onPick);
  handlerRef.current = onPick;

  useEffect(() => {
    if (!map || !isLoaded) return;
    const canvas = map.getCanvas();
    canvas.style.cursor = enabled ? "crosshair" : "";
    if (!enabled) return;
    const handleClick = (event: MapMouseEvent) => {
      handlerRef.current({
        lon: Number(event.lngLat.lng.toFixed(6)),
        lat: Number(event.lngLat.lat.toFixed(6)),
      });
    };
    map.on("click", handleClick);
    return () => {
      map.off("click", handleClick);
      canvas.style.cursor = "";
    };
  }, [enabled, isLoaded, map]);

  return null;
}

function MapFocus({ focus }: { focus: Coordinates | null }) {
  const { map, isLoaded } = useMap();
  const key = focus ? `${focus.lon},${focus.lat}` : null;

  useEffect(() => {
    if (!map || !isLoaded || !focus) return;
    map.flyTo({
      center: [focus.lon, focus.lat],
      zoom: Math.max(map.getZoom(), 11.5),
      duration: 900,
      essential: true,
    });
    // Only fly when the external focus actually changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, map, key]);

  return null;
}

function FitMapMarkers({ markers }: { markers: MapPoint[] }) {
  const { map, isLoaded } = useMap();
  const key = useMemo(
    () =>
      markers
        .map((marker) => `${marker.id}:${marker.coordinates.lon},${marker.coordinates.lat}`)
        .join("|"),
    [markers],
  );

  useEffect(() => {
    if (!map || !isLoaded || markers.length === 0) return;
    if (markers.length === 1) {
      map.flyTo({
        center: [markers[0].coordinates.lon, markers[0].coordinates.lat],
        zoom: 10,
        duration: 700,
      });
      return;
    }
    const lons = markers.map((marker) => marker.coordinates.lon);
    const lats = markers.map((marker) => marker.coordinates.lat);
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 56, maxZoom: 11, duration: 700 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, key, map]);

  return null;
}

class MapErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="bg-muted/50 text-muted-foreground flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm">
          <AlertTriangle className="size-5" />
          <p className="font-medium text-foreground">地图无法加载</p>
          <p className="max-w-sm text-xs leading-relaxed">
            请刷新页面重试；如果仍然打不开，可以换一个浏览器或稍后再试。
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

const markerTone: Record<NonNullable<MapPoint["tone"]>, string> = {
  pick: "border-background bg-primary text-primary-foreground",
  answer: "border-background bg-primary text-primary-foreground",
  player: "border-background bg-foreground text-background",
  correct: "border-background bg-emerald-600 text-white dark:bg-emerald-500",
};

export function LocationPicker({
  value,
  onChange,
  markers = [],
  focus = null,
  fitMarkers = false,
  disabled = false,
  className,
  initialZoom = 4,
  hint,
  citySearchEnabled = false,
  citySearchPreciseEnabled = false,
  citySearchResetKey,
  citySearchPlaces = defaultCitySearchPlaces,
}: LocationPickerProps) {
  const [citySearchTarget, setCitySearchTarget] =
    useState<CitySearchFlyTarget | null>(null);

  const points = useMemo(() => {
    if (markers.length > 0) return markers;
    if (!value) return [];
    return [
      {
        id: "selection",
        coordinates: value,
        label: "所选位置",
        tone: "pick" as const,
      },
    ];
  }, [markers, value]);

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border bg-muted",
        className,
      )}
    >
      <MapErrorBoundary>
        <Map
          center={value ? [value.lon, value.lat] : CHINA_CENTER}
          zoom={initialZoom}
          minZoom={2}
          maxZoom={18}
          styles={localMapStyles}
          className="h-full w-full"
        >
          <MapClickHandler
            enabled={!disabled && Boolean(onChange)}
            onPick={(coordinates) => onChange?.(coordinates)}
          />
          <MapFocus focus={focus} />
          {/* 城市搜索只移动视野；绝不经过 onChange / marker / 提交。 */}
          <CitySearchFlyTo target={citySearchTarget} />
          {fitMarkers && <FitMapMarkers markers={points} />}

          {points.map((point, index) => (
            <MapMarker
              key={point.id}
              longitude={point.coordinates.lon}
              latitude={point.coordinates.lat}
              draggable={!disabled && point.id === "selection" && Boolean(onChange)}
              onDragEnd={(lngLat) =>
                onChange?.({
                  lon: Number(lngLat.lng.toFixed(6)),
                  lat: Number(lngLat.lat.toFixed(6)),
                })
              }
            >
              <MarkerContent>
                <div
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full border-2 text-[11px] font-semibold shadow-lg",
                    markerTone[point.tone ?? "player"],
                  )}
                  title={point.label}
                >
                  {point.tone === "correct" ? (
                    <Check className="size-3.5" strokeWidth={3} />
                  ) : (
                    (point.number ?? index + 1)
                  )}
                </div>
              </MarkerContent>
            </MapMarker>
          ))}

          <MapControls
            position="bottom-right"
            showZoom
            showCompass
            showLocate
            showFullscreen
            onLocate={({ longitude, latitude }) =>
              onChange?.({
                lon: Number(longitude.toFixed(6)),
                lat: Number(latitude.toFixed(6)),
              })
            }
          />
        </Map>
      </MapErrorBoundary>

      {/*
        城市搜索叠层是独立的绝对定位兄弟层：不嵌进任何工具栏，因此在普通
        地图与页面内全屏下都随容器显示，也不依赖其他叠层的实现。
      */}
      {citySearchEnabled && !disabled && (
        <div className="absolute top-2.5 right-2.5 z-10">
          <CitySearchControl
            places={citySearchPlaces}
            preciseEnabled={citySearchPreciseEnabled}
            resetKey={citySearchResetKey}
            onSelect={(target) =>
              setCitySearchTarget((current) => ({
                id: target.id,
                lon: target.lon,
                lat: target.lat,
                zoom: target.zoom,
                nonce: (current?.nonce ?? 0) + 1,
              }))
            }
          />
        </div>
      )}

      {hint && (
        <div className="pointer-events-none absolute top-2.5 left-2.5 max-w-[calc(100%-1.25rem)] rounded-md border border-border/70 bg-background/90 px-2.5 py-1.5 text-[11px] leading-relaxed shadow-sm backdrop-blur">
          {hint}
        </div>
      )}

      {value && (
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-md border border-border/70 bg-background/90 px-2.5 py-1.5 font-mono text-[11px] shadow-sm backdrop-blur">
          {formatCoordinates(value.lon, value.lat)}
        </div>
      )}
    </div>
  );
}
