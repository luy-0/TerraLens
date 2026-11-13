import { useEffect, useRef, useState } from "react";
import type { MapMouseEvent } from "maplibre-gl";
import { Check, Copy, Crosshair, Locate, Minus, Plus, Trash2 } from "lucide-react";

import {
  Map,
  MapControls,
  MapMarker,
  MarkerContent,
  MapPopup,
  useMap,
} from "@/components/ui/map";
import { cn } from "@/lib/utils";
import { formatLngLat } from "@/lib/geocode";
import type { FocusTarget, MapStatus, PickedPoint } from "@/types";

const INITIAL_CENTER: [number, number] = [104.6, 35.4];
const INITIAL_ZOOM = 3.6;

type MapEventsProps = {
  clickToAdd: boolean;
  onPick: (coordinates: [number, number]) => void;
  onCursor: (coordinates: [number, number] | null) => void;
  onViewChange: (status: MapStatus) => void;
};

function MapEvents({
  clickToAdd,
  onPick,
  onCursor,
  onViewChange,
}: MapEventsProps) {
  const { map, isLoaded } = useMap();
  const handlers = useRef({ onPick, onCursor, onViewChange, clickToAdd });
  handlers.current = { onPick, onCursor, onViewChange, clickToAdd };

  useEffect(() => {
    if (!map || !isLoaded) return;

    const handleClick = (event: MapMouseEvent) => {
      if (!handlers.current.clickToAdd) return;
      handlers.current.onPick([
        Number(event.lngLat.lng.toFixed(6)),
        Number(event.lngLat.lat.toFixed(6)),
      ]);
    };
    const handleMove = (event: MapMouseEvent) => {
      handlers.current.onCursor([
        Number(event.lngLat.lng.toFixed(5)),
        Number(event.lngLat.lat.toFixed(5)),
      ]);
    };
    const handleLeave = () => handlers.current.onCursor(null);
    const handleView = () => {
      const center = map.getCenter();
      handlers.current.onViewChange({
        center: [
          Number(center.lng.toFixed(5)),
          Number(center.lat.toFixed(5)),
        ],
        zoom: Number(map.getZoom().toFixed(2)),
      });
    };

    map.on("click", handleClick);
    map.on("mousemove", handleMove);
    map.on("mouseout", handleLeave);
    map.on("move", handleView);
    map.on("zoom", handleView);
    handleView();

    return () => {
      map.off("click", handleClick);
      map.off("mousemove", handleMove);
      map.off("mouseout", handleLeave);
      map.off("move", handleView);
      map.off("zoom", handleView);
    };
  }, [map, isLoaded]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    map.getCanvas().style.cursor = clickToAdd ? "crosshair" : "";
  }, [map, isLoaded, clickToAdd]);

  return null;
}

function MapController({
  focus,
  fitNonce,
  points,
}: {
  focus: FocusTarget | null;
  fitNonce: number;
  points: PickedPoint[];
}) {
  const { map, isLoaded } = useMap();

  useEffect(() => {
    if (!map || !isLoaded || !focus) return;
    map.flyTo({
      center: [focus.lon, focus.lat],
      zoom: focus.zoom ?? Math.max(map.getZoom(), 12.5),
      duration: 1100,
      essential: true,
    });
  }, [map, isLoaded, focus]);

  useEffect(() => {
    if (!map || !isLoaded || fitNonce === 0 || points.length === 0) return;

    if (points.length === 1) {
      map.flyTo({
        center: points[0].coordinates,
        zoom: Math.max(map.getZoom(), 13),
        duration: 900,
      });
      return;
    }

    const lngs = points.map((point) => point.coordinates[0]);
    const lats = points.map((point) => point.coordinates[1]);
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 90, maxZoom: 13, duration: 900 },
    );
  }, [map, isLoaded, fitNonce, points]);

  return null;
}

export type MapPaneProps = {
  points: PickedPoint[];
  selectedId: string | null;
  clickToAdd: boolean;
  theme: "light" | "dark";
  focus: FocusTarget | null;
  fitNonce: number;
  status: MapStatus;
  onPick: (coordinates: [number, number]) => void;
  onSelect: (id: string | null) => void;
  onDelete: (id: string) => void;
  onMovePoint: (id: string, coordinates: [number, number]) => void;
  onStatusChange: (status: MapStatus) => void;
  onLocate: (coordinates: [number, number]) => void;
  onToggleClickToAdd: () => void;
  onCopy: (text: string) => void;
};

export function MapPane({
  points,
  selectedId,
  clickToAdd,
  theme,
  focus,
  fitNonce,
  status,
  onPick,
  onSelect,
  onDelete,
  onMovePoint,
  onStatusChange,
  onLocate,
  onToggleClickToAdd,
  onCopy,
}: MapPaneProps) {
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const selected = points.find((point) => point.id === selectedId) ?? null;

  const copy = (point: PickedPoint) => {
    onCopy(formatLngLat(point.coordinates));
    setCopiedId(point.id);
    window.setTimeout(() => setCopiedId(null), 1400);
  };

  return (
    <div className="relative h-full w-full">
      <Map
        center={INITIAL_CENTER}
        zoom={INITIAL_ZOOM}
        minZoom={2}
        maxZoom={18}
        maxPitch={60}
        theme={theme}
        styles={{ light: "/maps/carto-light-zh.json", dark: "/maps/carto-dark-zh.json" }}
        className="h-full w-full"
      >
        <MapEvents
          clickToAdd={clickToAdd}
          onPick={onPick}
          onCursor={setCursor}
          onViewChange={onStatusChange}
        />
        <MapController focus={focus} fitNonce={fitNonce} points={points} />

        {points.map((point, index) => (
          <MapMarker
            key={point.id}
            longitude={point.coordinates[0]}
            latitude={point.coordinates[1]}
            draggable
            onClick={(event) => {
              event.stopPropagation();
              onSelect(point.id);
            }}
            onDragEnd={(lngLat) =>
              onMovePoint(point.id, [
                Number(lngLat.lng.toFixed(6)),
                Number(lngLat.lat.toFixed(6)),
              ])
            }
          >
            <MarkerContent>
              <div
                className={cn(
                  "relative flex size-7 items-center justify-center rounded-full border-2 shadow-lg transition-transform duration-200",
                  selectedId === point.id
                    ? "border-primary bg-primary text-primary-foreground scale-110"
                    : "border-background bg-foreground text-background",
                )}
              >
                {selectedId === point.id && (
                  <span className="pin-pulse pointer-events-none absolute inset-0 rounded-full" />
                )}
                <span className="relative text-[11px] font-semibold">
                  {index + 1}
                </span>
              </div>
            </MarkerContent>
          </MapMarker>
        ))}

        {selected && (
          <MapPopup
            key={selected.id}
            longitude={selected.coordinates[0]}
            latitude={selected.coordinates[1]}
            closeButton
            offset={20}
            onClose={() => onSelect(null)}
            className="w-64"
          >
            <div className="space-y-3 pr-4">
              <div>
                <p className="text-muted-foreground text-[10px] font-medium tracking-wider uppercase">
                  选点 {points.indexOf(selected) + 1}
                </p>
                <p className="mt-0.5 text-sm font-semibold">{selected.name}</p>
                {selected.detail && (
                  <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs">
                    {selected.detail}
                  </p>
                )}
              </div>
              <div className="bg-muted/60 rounded-md px-2 py-1.5 font-mono text-[11px]">
                {formatLngLat(selected.coordinates)}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => copy(selected)}
                  className="bg-secondary text-secondary-foreground hover:bg-accent inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors"
                >
                  {copiedId === selected.id ? (
                    <Check className="size-3.5" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {copiedId === selected.id ? "已复制" : "复制坐标"}
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(selected.id)}
                  className="text-destructive hover:bg-destructive/10 inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors"
                >
                  <Trash2 className="size-3.5" />
                  删除
                </button>
              </div>
            </div>
          </MapPopup>
        )}

        <MapControls
          position="bottom-right"
          showZoom
          showCompass
          showLocate
          showFullscreen
          onLocate={({ longitude, latitude }) =>
            onLocate([
              Number(longitude.toFixed(6)),
              Number(latitude.toFixed(6)),
            ])
          }
        />
      </Map>

      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-2">
        <div className="border-border/70 bg-background/85 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] shadow-sm backdrop-blur">
          <span className="bg-primary size-1.5 rounded-full" />
          <span className="font-medium">mapcn</span>
          <span className="text-muted-foreground">· MapLibre GL</span>
        </div>
        <button
          type="button"
          onClick={onToggleClickToAdd}
          className={cn(
            "pointer-events-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-sm backdrop-blur transition-colors",
            clickToAdd
              ? "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15"
              : "border-border/70 bg-background/85 text-muted-foreground hover:text-foreground",
          )}
        >
          <Crosshair className="size-3" />
          {clickToAdd ? "点击地图选点：开" : "点击地图选点：关"}
        </button>
      </div>

      <div className="border-border/70 bg-background/85 pointer-events-none absolute bottom-3 left-3 hidden items-center gap-3 rounded-md border px-2.5 py-1.5 font-mono text-[11px] shadow-sm backdrop-blur sm:flex">
        <span className="text-muted-foreground flex items-center gap-1">
          <Locate className="size-3" />
          {formatLngLat(cursor ?? status.center)}
        </span>
        <span className="bg-border h-3 w-px" />
        <span className="text-muted-foreground flex items-center gap-1">
          {status.zoom >= 10 ? (
            <Plus className="size-3" />
          ) : (
            <Minus className="size-3" />
          )}
          z{status.zoom.toFixed(1)}
        </span>
        <span className="bg-border h-3 w-px" />
        <span className="text-muted-foreground">{points.length} 个选点</span>
      </div>
    </div>
  );
}
