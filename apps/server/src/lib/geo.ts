import type { Coordinates } from '@terralens/contracts';

const EARTH_RADIUS_KM = 6371.0088;

export function isValidCoordinates(value: { lat: number; lng: number }): boolean {
  return (
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lng) &&
    value.lat >= -90 &&
    value.lat <= 90 &&
    value.lng >= -180 &&
    value.lng <= 180
  );
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** 球面大圆距离（km），WGS84 经纬度。 */
export function haversineKm(a: Coordinates, b: Coordinates): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = toRadians(b.lat - a.lat);
  const deltaLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** distance-v1 的指数衰减尺度（米）。 */
export const SCORE_DECAY_METERS = 5_650_000;

/** distance-v1：round(100 × e^(-10 × d / 5,650,000))，d 为米。 */
export function scoreForDistanceMeters(distanceMeters: number, decayMeters = SCORE_DECAY_METERS): number {
  if (!Number.isFinite(decayMeters) || decayMeters <= 0) throw new Error("评分参数 D 必须大于 0");
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    throw new Error(`非法距离: ${distanceMeters}`);
  }
  const raw = 100 * Math.exp((-10 * distanceMeters) / decayMeters);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/** 兼容 API / DB 的 km 输入，内部换算为米后评分。 */
export function scoreForDistanceKm(distanceKm: number, decayMeters = SCORE_DECAY_METERS): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error(`非法距离: ${distanceKm}`);
  }
  return scoreForDistanceMeters(distanceKm * 1000, decayMeters);
}

export function evaluateAnswer(
  answer: Coordinates,
  guess: Coordinates,
  decayMeters = SCORE_DECAY_METERS,
): { distanceKm: number; score: number } {
  if (!isValidCoordinates(answer) || !isValidCoordinates(guess)) {
    throw new Error('坐标超出 WGS84 范围');
  }
  const distanceKm = haversineKm(answer, guess);
  return { distanceKm, score: scoreForDistanceKm(distanceKm, decayMeters) };
}
