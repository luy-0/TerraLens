import type { StyleSpecification } from "maplibre-gl";
import light from "../../public/maps/maptiler-light-zh.json";
import dark from "../../public/maps/maptiler-dark-zh.json";

function withLocalTiles(style: unknown): StyleSpecification {
  const result = structuredClone(style) as StyleSpecification;
  // Use the page's origin so phones on the LAN reach Vite's tile proxy too.
  result.sources.openmaptiles = {
    type: "vector",
    tiles: [`${window.location.origin}/map-tiles/{z}/{x}/{y}`],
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
