import { useEffect } from "react";

import { useMap } from "@/components/ui/map";

export interface CitySearchFlyTarget {
  /** 城市 id，仅用于区分连续选择与重复选择。 */
  id: string;
  lon: number;
  lat: number;
  zoom: number;
  /** 每次选择递增，保证再次选同一城市也会重新定位。 */
  nonce: number;
}

/**
 * 城市搜索的唯一地图副作用：移动视野。它不接触选点状态、marker 或提交。
 */
export function CitySearchFlyTo({
  target,
}: {
  target: CitySearchFlyTarget | null;
}) {
  const { map, isLoaded } = useMap();
  const key = target ? `${target.id}:${target.nonce}` : null;

  useEffect(() => {
    if (!map || !isLoaded || !target) return;
    map.flyTo({
      center: [target.lon, target.lat],
      zoom: target.zoom,
      duration: 900,
      essential: true,
    });
    // 只在新选择（id + nonce 变化）时移动视野。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, map, key]);

  return null;
}
