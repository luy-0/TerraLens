import type { Place } from "@/types";

const PHOTON = "https://photon.komoot.io";

type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_id?: number;
    osm_type?: string;
    osm_key?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
};

const KIND_LABELS: Record<string, string> = {
  place: "地点",
  city: "城市",
  town: "城镇",
  village: "村庄",
  water: "水系",
  natural: "自然",
  tourism: "景点",
  amenity: "设施",
  highway: "道路",
  railway: "车站",
  building: "建筑",
  shop: "商店",
  leisure: "休闲",
  landuse: "区域",
  boundary: "边界",
};

function kindOf(props: PhotonFeature["properties"]) {
  if (props.osm_key === "place") {
    if (props.osm_value === "city") return "城市";
    if (props.osm_value === "town") return "城镇";
    if (props.osm_value === "village") return "村庄";
    return "地点";
  }
  if (props.osm_key && KIND_LABELS[props.osm_key]) {
    return KIND_LABELS[props.osm_key];
  }
  return "地点";
}

function detailOf(props: PhotonFeature["properties"]) {
  const street = [props.street, props.housenumber].filter(Boolean).join(" ");
  const parts = [
    street,
    props.district,
    props.city,
    props.county,
    props.state,
    props.country,
  ]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));

  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.includes(part)) unique.push(part);
  }
  return unique.join(" · ");
}

function toPlace(feature: PhotonFeature, index: number): Place {
  const props = feature.properties;
  const name =
    props.name?.trim() ||
    [props.street, props.housenumber].filter(Boolean).join(" ") ||
    props.city ||
    props.county ||
    "未命名地点";
  return {
    id: `${props.osm_type ?? "osm"}-${props.osm_id ?? index}-${feature.geometry.coordinates.join(",")}`,
    name,
    detail: detailOf(props),
    coordinates: feature.geometry.coordinates,
    kind: kindOf(props),
    source: "photon",
  };
}

const cache = new Map<string, Place[]>();

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<Place[]> {
  const key = query.trim().toLowerCase();
  if (!key) return [];
  const cached = cache.get(key);
  if (cached) return cached;

  const url = `${PHOTON}/api/?q=${encodeURIComponent(key)}&limit=10&lang=default`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`搜索服务返回 ${response.status}`);

  const data = (await response.json()) as { features?: PhotonFeature[] };
  const places = (data.features ?? []).map(toPlace);
  cache.set(key, places);
  return places;
}

export async function reverseGeocode(
  lon: number,
  lat: number,
  signal?: AbortSignal,
): Promise<{ name: string; detail: string } | null> {
  const url = `${PHOTON}/reverse?lon=${lon.toFixed(6)}&lat=${lat.toFixed(6)}&limit=1&lang=default`;
  const response = await fetch(url, { signal });
  if (!response.ok) return null;

  const data = (await response.json()) as { features?: PhotonFeature[] };
  const feature = data.features?.[0];
  if (!feature) return null;

  const props = feature.properties;
  const name =
    props.name?.trim() ||
    props.street?.trim() ||
    props.city?.trim() ||
    props.county?.trim() ||
    "未命名地点";
  return { name, detail: detailOf(props) };
}

/** Parse "lng,lat" (or an unambiguous "lat,lng") into coordinates. */
export function parseCoordinates(
  input: string,
): [number, number] | null {
  const match = input
    .trim()
    .match(/^\(?\s*(-?\d{1,3}(?:\.\d+)?)\s*[,，\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/);
  if (!match) return null;

  let a = Number(match[1]);
  let b = Number(match[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;

  if (Math.abs(a) > 90 && Math.abs(b) <= 90) {
    [a, b] = [b, a];
  }
  if (Math.abs(a) > 180 || Math.abs(b) > 90) return null;
  return [a, b];
}

export function formatCoordinates([lon, lat]: [number, number]) {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

export function formatLngLat([lon, lat]: [number, number]) {
  return `${lon.toFixed(5)}, ${lat.toFixed(5)}`;
}
