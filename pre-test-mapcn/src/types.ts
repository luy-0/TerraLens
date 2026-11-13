export type Place = {
  id: string;
  name: string;
  detail: string;
  /** [longitude, latitude] */
  coordinates: [number, number];
  kind: string;
  source: "photon" | "local" | "coordinate";
  aliases?: string;
};

export type PickedPoint = {
  id: string;
  name: string;
  detail: string;
  coordinates: [number, number];
  createdAt: number;
  resolving?: boolean;
};

export type FocusTarget = {
  lon: number;
  lat: number;
  zoom?: number;
  nonce: number;
};

export type MapStatus = {
  center: [number, number];
  zoom: number;
};
