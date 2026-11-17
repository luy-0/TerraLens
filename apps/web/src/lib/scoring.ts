/**
 * 前端本地评分（只服务于准备页“测试”弹窗）。
 *
 * 这里是 `apps/server/src/lib/geo.ts` 的**前端镜像**：同一份 distance-v1
 * 规则，同一组常数，同样先算球面大圆距离（km）再按米评分。它只用于房主在
 * 本地演练某道题，不写数据库、不产生赛次、不参与正式成绩；正式成绩仍由
 * 服务端计算。`scoring.test.ts` 会用服务端实现反向对照，防止两处漂移。
 *
 * 坐标字段差异：前端对象用 `lon`，服务端契约用 `lng`，二者都是 WGS84 经度。
 */

export type GeoCoordinates = { lon: number; lat: number };

const EARTH_RADIUS_KM = 6371.0088;

/** distance-v1 的指数衰减尺度（米）。 */
export const SCORE_DECAY_METERS = 5_650_000;

export function isValidCoordinates(value: {
  lon: number;
  lat: number;
}): boolean {
  return (
    Number.isFinite(value.lon) &&
    Number.isFinite(value.lat) &&
    value.lat >= -90 &&
    value.lat <= 90 &&
    value.lon >= -180 &&
    value.lon <= 180
  );
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** 球面大圆距离（km），WGS84 经纬度。 */
export function haversineKm(a: GeoCoordinates, b: GeoCoordinates): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = toRadians(b.lat - a.lat);
  const deltaLon = toRadians(b.lon - a.lon);
  const h =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** distance-v1：round(100 × e^(-10 × d / 5,650,000))，d 为米。 */
export function scoreForDistanceMeters(distanceMeters: number, decayMeters = SCORE_DECAY_METERS): number {
  if (!Number.isFinite(decayMeters) || decayMeters <= 0) throw new Error("评分参数 D 必须大于 0");
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    throw new Error(`非法距离: ${distanceMeters}`);
  }
  const raw = 100 * Math.exp((-10 * distanceMeters) / decayMeters);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/** 兼容 km 输入，内部换算为米后评分（与服务端签名一致）。 */
export function scoreForDistanceKm(distanceKm: number, decayMeters = SCORE_DECAY_METERS): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error(`非法距离: ${distanceKm}`);
  }
  return scoreForDistanceMeters(distanceKm * 1000, decayMeters);
}

export interface GuessEvaluation {
  distanceKm: number;
  /** 评分实际使用的距离（米）；等于 distanceKm × 1000。 */
  distanceMeters: number;
  score: number;
}

/** 测试用：给定标准答案与本次测试选点，返回距离与分数。 */
export function evaluateGuess(
  answer: GeoCoordinates,
  guess: GeoCoordinates,
  decayMeters = SCORE_DECAY_METERS,
): GuessEvaluation {
  if (!isValidCoordinates(answer) || !isValidCoordinates(guess)) {
    throw new Error("坐标超出 WGS84 范围");
  }
  const distanceKm = haversineKm(answer, guess);
  return {
    distanceKm,
    distanceMeters: distanceKm * 1000,
    score: scoreForDistanceKm(distanceKm, decayMeters),
  };
}

const metersFormatter = new Intl.NumberFormat("zh-CN", {
  maximumFractionDigits: 2,
});
const decayFormatter = new Intl.NumberFormat("zh-CN");

/**
 * 带入本次数值的评分公式，例：
 * `round(100 × e^(−10 × 1,234,560 ÷ 5,650,000)) = 11 分`。
 * 显示的距离就是评分实际使用的米数，便于房主核对。
 */
export function formatScoreFormula(
  distanceMeters: number,
  score: number,
  decayMeters = SCORE_DECAY_METERS,
): string {
  return `round(100 × e^(−10 × ${metersFormatter.format(
    distanceMeters,
  )} ÷ ${decayFormatter.format(decayMeters)})) = ${score} 分`;
}
