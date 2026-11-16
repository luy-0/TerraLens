/**
 * 本地城市搜索：纯函数，不依赖 React / 地图 / 网络。
 *
 * 清单由数据负责人维护在 `src/data/city-search-places.json`；这里只做结构
 * 规范化与匹配，保证 UI 不会因为个别脏数据崩溃。搜索只用于移动地图视野，
 * 与选点、marker、提交答案完全无关。
 */

export interface CitySearchPlace {
  id: string;
  code: string;
  name: string;
  province: string;
  provinceCode: string;
  kind: string;
  lon: number;
  lat: number;
  aliases: string[];
}

export type CitySearchMatch = "name" | "alias" | "province";

export interface CitySearchResult {
  place: CitySearchPlace;
  /** 命中的字段类别，用于 UI 辅助说明；不参与评分。 */
  match: CitySearchMatch;
  /** 越小越优先；同一城市只出现一次。 */
  rank: number;
}

export const CITY_SEARCH_RESULT_LIMIT = 8;
/** 选中城市只把地图移到城市范围。 */
export const CITY_SEARCH_ZOOM = 9.6;
/** 选中精确地点移到更近的街道范围。 */
export const PRECISE_SEARCH_ZOOM = 14;

/** 搜索面板回传的定位目标；只用于地图 flyTo。 */
export interface CitySearchSelection {
  id: string;
  lon: number;
  lat: number;
  zoom: number;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function asFiniteCoordinate(
  value: unknown,
  min: number,
  max: number,
): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
    ? value
    : null;
}

/** 丢弃结构不完整的记录，并按 id 去重；不修改原始数组。 */
export function normalizeCitySearchPlaces(raw: unknown): CitySearchPlace[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const places: CitySearchPlace[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const id = asNonEmptyString(record.id);
    const name = asNonEmptyString(record.name);
    const province = asNonEmptyString(record.province);
    const lon = asFiniteCoordinate(record.lon, -180, 180);
    const lat = asFiniteCoordinate(record.lat, -90, 90);
    if (!id || !name || !province || lon === null || lat === null) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const aliases = Array.isArray(record.aliases)
      ? record.aliases.filter(
          (alias): alias is string =>
            typeof alias === "string" && alias.trim().length > 0,
        )
      : [];
    places.push({
      id,
      code: asNonEmptyString(record.code) ?? id,
      name,
      province,
      provinceCode: asNonEmptyString(record.provinceCode) ?? "",
      kind: asNonEmptyString(record.kind) ?? "city",
      lon,
      lat,
      aliases,
    });
  }
  return places;
}

interface RankedMatch {
  rank: number;
  match: CitySearchMatch;
}

function rankPlace(place: CitySearchPlace, query: string): RankedMatch | null {
  const name = normalizeText(place.name);
  const province = normalizeText(place.province);
  const aliases = place.aliases.map(normalizeText);

  if (name === query) return { rank: 0, match: "name" };
  if (name.startsWith(query)) return { rank: 1, match: "name" };
  if (aliases.includes(query)) return { rank: 2, match: "alias" };
  if (name.includes(query)) return { rank: 3, match: "name" };
  if (aliases.some((alias) => alias.startsWith(query))) {
    return { rank: 4, match: "alias" };
  }
  if (aliases.some((alias) => alias.includes(query))) {
    return { rank: 5, match: "alias" };
  }
  if (province === query) return { rank: 6, match: "province" };
  if (province.startsWith(query) || province.includes(query)) {
    return { rank: 7, match: "province" };
  }
  return null;
}

/**
 * 按城市名、所属省份与别名匹配。空查询返回空数组（UI 显示输入提示），
 * 同分时保持清单原始顺序，结果数量有上限。
 */
export function searchCities(
  places: readonly CitySearchPlace[],
  rawQuery: string,
  limit: number = CITY_SEARCH_RESULT_LIMIT,
): CitySearchResult[] {
  const query = normalizeText(rawQuery);
  if (query.length === 0 || limit <= 0) return [];
  const results: Array<CitySearchResult & { order: number }> = [];
  places.forEach((place, order) => {
    const ranked = rankPlace(place, query);
    if (!ranked) return;
    results.push({ place, match: ranked.match, rank: ranked.rank, order });
  });
  results.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return results.slice(0, limit).map(({ order: _order, ...result }) => result);
}

/**
 * 入口可见性：房间 / 赛次开启，且玩家当前确实可以作答（已揭题、本题未结束）。
 * 准备、等待与结果阶段由调用方把 canAnswer 传成 false。
 */
export function shouldEnableCitySearch(
  sessionEnabled: boolean,
  canAnswer: boolean,
): boolean {
  return sessionEnabled && canAnswer;
}

/** 精确搜索必定包含城市搜索：两者都开启且可作答时才生效。 */
export function shouldEnablePreciseSearch(
  citySearchEnabled: boolean,
  preciseSearchEnabled: boolean,
  canAnswer: boolean,
): boolean {
  return citySearchEnabled && preciseSearchEnabled && canAnswer;
}
