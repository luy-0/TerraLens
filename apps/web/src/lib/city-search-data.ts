import rawPlaces from "../data/city-search-places.json";
import { normalizeCitySearchPlaces, type CitySearchPlace } from "./city-search";

/**
 * 构建期打包的中国城市清单（由数据负责人维护）。
 * 只读：前端不生成、不覆盖该 JSON。
 */
export const citySearchPlaces: CitySearchPlace[] = normalizeCitySearchPlaces(rawPlaces);
