import type { StyleSpecification } from "maplibre-gl";
import light from "../../public/maps/maptiler-light-zh.json";
import dark from "../../public/maps/maptiler-dark-zh.json";

/**
 * The prototype-proven OpenMapTiles 3.11 styles, pointed at the same-origin
 * `/map-tiles/` proxy. The proxy is configured in vite.config.ts for dev and
 * preview and must be provided by the Node server in production.
 */
function withLocalTiles(style: unknown): StyleSpecification {
  const result = structuredClone(style) as StyleSpecification;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  result.sources.openmaptiles = {
    type: "vector",
    tiles: [`${origin}/map-tiles/{z}/{x}/{y}`],
    minzoom: 0,
    maxzoom: 14,
    bounds: [73.502355, 3.823583, 135.09567, 53.563269],
    attribution:
      '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  };
  return result;
}

export const localMapStyles = {
  light: withLocalTiles(light),
  dark: withLocalTiles(dark),
};
