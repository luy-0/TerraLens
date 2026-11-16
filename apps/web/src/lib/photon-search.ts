/**
 * 精确搜索的联网查询：浏览器直接请求公共 Photon 服务，不经过本项目服务器。
 *
 * 结果只用于移动地图视野，与选点、marker、提交答案无关。公共服务的可用性
 * 不作保证（https://github.com/komoot/photon）；失败由 UI 降级为本地城市候选。
 * 参考 `pre-test-mapcn/src/lib/geocode.ts` 的结果映射思路，但不修改原型。
 */

export const PHOTON_ENDPOINT = "https://photon.komoot.io/api/";
export const PHOTON_RESULT_LIMIT = 8;

export interface PreciseSearchPlace {
  id: string;
  name: string;
  /** 简短行政区 / 街道地址，用于候选副标题。 */
  detail: string;
  lon: number;
  lat: number;
}

interface PhotonFeature {
  geometry?: { coordinates?: unknown };
  properties?: Record<string, unknown>;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function detailOf(props: Record<string, unknown>): string {
  const street = [asNonEmptyString(props.street), asNonEmptyString(props.housenumber)]
    .filter((part): part is string => part !== null)
    .join(" ");
  const parts = [
    street.length > 0 ? street : null,
    asNonEmptyString(props.district),
    asNonEmptyString(props.city),
    asNonEmptyString(props.county),
    asNonEmptyString(props.state),
    asNonEmptyString(props.country),
  ].filter((part): part is string => part !== null);

  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.includes(part)) unique.push(part);
  }
  return unique.join(" · ");
}

/**
 * 校验并映射 Photon 的 GeoJSON FeatureCollection。
 * 丢弃坐标非法 / 越界的记录，按 id 与坐标去重，最多保留 `PHOTON_RESULT_LIMIT` 条。
 */
export function normalizePhotonPlaces(raw: unknown): PreciseSearchPlace[] {
  if (raw === null || typeof raw !== "object") return [];
  const features = (raw as { features?: unknown }).features;
  if (!Array.isArray(features)) return [];

  const seen = new Set<string>();
  const places: PreciseSearchPlace[] = [];
  features.forEach((entry, index) => {
    if (entry === null || typeof entry !== "object") return;
    const feature = entry as PhotonFeature;
    const coordinates = feature.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) return;
    const lon = coordinates[0];
    const lat = coordinates[1];
    // WGS84：Photon 返回 [lon, lat]，必须严格校验范围。
    if (
      typeof lon !== "number" ||
      typeof lat !== "number" ||
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      lon < -180 ||
      lon > 180 ||
      lat < -90 ||
      lat > 90
    ) {
      return;
    }

    const props = feature.properties ?? {};
    const street = [
      asNonEmptyString(props.street),
      asNonEmptyString(props.housenumber),
    ]
      .filter((part): part is string => part !== null)
      .join(" ");
    const name =
      asNonEmptyString(props.name) ??
      (street.length > 0 ? street : null) ??
      asNonEmptyString(props.city) ??
      asNonEmptyString(props.county) ??
      "未命名地点";
    const osmType = asNonEmptyString(props.osm_type) ?? "osm";
    const osmId = asNonEmptyString(String(props.osm_id ?? "")) ?? String(index);
    const id = `${osmType}-${osmId}-${lon.toFixed(5)},${lat.toFixed(5)}`;
    const coordinateKey = `${lon.toFixed(4)},${lat.toFixed(4)}`;
    if (seen.has(id) || seen.has(coordinateKey)) return;
    seen.add(id);
    seen.add(coordinateKey);

    places.push({
      id,
      name,
      detail: detailOf(props),
      lon,
      lat,
    });
  });
  return places.slice(0, PHOTON_RESULT_LIMIT);
}

/** 浏览器直接请求 Photon；调用方负责取消（AbortSignal）与失败降级。 */
export async function searchPhoton(
  query: string,
  signal?: AbortSignal,
): Promise<PreciseSearchPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) return [];

  const url = new URL(PHOTON_ENDPOINT);
  url.searchParams.set("q", trimmed);
  url.searchParams.set("limit", String(PHOTON_RESULT_LIMIT));
  url.searchParams.set("lang", "default");

  const response = await fetch(url.toString(), {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`精确搜索服务返回 ${response.status}`);
  }
  return normalizePhotonPlaces(await response.json());
}
