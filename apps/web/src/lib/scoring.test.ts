/**
 * 前端本地评分与服务端 `apps/server/src/lib/geo.ts` 的对照测试。
 *
 * 目的：准备页“测试”弹窗在浏览器里本地算分，规则必须与正式结算完全一致。
 * 这里直接 import 服务端实现做逐点对照（同一输入必须得到同一距离与分数），
 * 避免两份公式悄悄漂移；另外用文档距离表固定住公开口径。仅测试引用服务端
 * 源码，生产打包不引用。
 */
import { describe, expect, it } from "vitest";

import * as serverGeo from "../../../server/src/lib/geo.ts";

import {
  SCORE_DECAY_METERS,
  evaluateGuess,
  formatScoreFormula,
  haversineKm,
  isValidCoordinates,
  scoreForDistanceKm,
  scoreForDistanceMeters,
} from "./scoring";

/** 服务端契约坐标用 lng，前端内部用 lon；显式转换，避免字段错位。 */
function toServer(point: { lon: number; lat: number }) {
  return { lng: point.lon, lat: point.lat };
}

const CHINA_POINTS: Array<{ lon: number; lat: number }> = [
  { lon: 116.4074, lat: 39.9042 }, // 北京
  { lon: 121.4737, lat: 31.2304 }, // 上海
  { lon: 113.2644, lat: 23.1291 }, // 广州
  { lon: 104.0665, lat: 30.5723 }, // 成都
  { lon: 120.1551, lat: 30.2741 }, // 杭州
  { lon: 87.6168, lat: 43.8256 }, // 乌鲁木齐
  { lon: 91.1409, lat: 29.6456 }, // 拉萨
  { lon: 126.5349, lat: 45.8038 }, // 哈尔滨
  { lon: 109.5119, lat: 18.2528 }, // 三亚
  { lon: 73.5, lat: 39.45 }, // 西部边陲
  { lon: 135.0, lat: 48.5 }, // 东北边陲
];

/** 文档距离表，期望值由公式独立计算，不由被测函数反推。 */
const DISTANCE_ROWS: Array<[number, number]> = [
  [0, 100],
  [0.1, 100],
  [1, 100],
  [5, 99],
  [10, 98],
  [25, 96],
  [50, 92],
  [100, 84],
  [200, 70],
  [400, 49],
  [565, 37],
  [1000, 17],
  [1500, 7],
  [2000, 3],
  [2500, 1],
  [3000, 0],
  [4000, 0],
  [10000, 0],
];

describe("前端评分与服务端 geo.ts 一致", () => {
  it("不同 D 的本地评分与后端一致", () => {
    for (const d of [1, 2_825_000, 5_650_000, 11_300_000, 100_000_000]) {
      for (const km of [0, 100, 400, 1000]) expect(scoreForDistanceKm(km, d)).toBe(serverGeo.scoreForDistanceKm(km, d));
    }
  });
  it("同一段距离得到相同的 Haversine 距离", () => {
    for (const a of CHINA_POINTS) {
      for (const b of CHINA_POINTS) {
        const webKm = haversineKm(a, b);
        const serverKm = serverGeo.haversineKm(toServer(a), toServer(b));
        expect(webKm, `${a.lon},${a.lat} → ${b.lon},${b.lat}`).toBe(serverKm);
      }
    }
  });

  it("同一距离得到相同的分数", () => {
    for (const [distanceKm] of DISTANCE_ROWS) {
      expect(scoreForDistanceKm(distanceKm)).toBe(
        serverGeo.scoreForDistanceKm(distanceKm),
      );
      expect(scoreForDistanceMeters(distanceKm * 1000)).toBe(
        serverGeo.scoreForDistanceMeters(distanceKm * 1000),
      );
    }
    for (const distanceMeters of [0, 1, 999, 123_456.78, 5_650_000, 9_000_000]) {
      expect(scoreForDistanceMeters(distanceMeters)).toBe(
        serverGeo.scoreForDistanceMeters(distanceMeters),
      );
    }
  });

  it("同一对坐标得到完全相同的距离与分数（含 lon/lng 字段映射）", () => {
    for (const answer of CHINA_POINTS) {
      for (const guess of CHINA_POINTS) {
        const web = evaluateGuess(answer, guess);
        const server = serverGeo.evaluateAnswer(
          toServer(answer),
          toServer(guess),
        );
        expect(web.distanceKm).toBe(server.distanceKm);
        expect(web.score).toBe(server.score);
        expect(web.distanceMeters).toBe(server.distanceKm * 1000);
      }
    }
  });

  it("距离表与 0–100 整数分口径一致", () => {
    for (const [distanceKm, expected] of DISTANCE_ROWS) {
      expect(scoreForDistanceKm(distanceKm, 5_650_000), `${distanceKm} km`).toBe(expected);
    }
    expect(SCORE_DECAY_METERS).toBe(10_000_000);
  });

  it("经度 / 纬度顺序不会被写反", () => {
    const beijing = { lon: 116.4074, lat: 39.9042 };
    const shanghai = { lon: 121.4737, lat: 31.2304 };
    // 真实相距约 1067 km；把 lon / lat 写反会得到完全不同的距离。
    const correct = haversineKm(beijing, shanghai);
    expect(correct).toBeGreaterThan(1000);
    expect(correct).toBeLessThan(1150);
    const swapped = haversineKm(
      { lon: beijing.lat, lat: beijing.lon },
      { lon: shanghai.lat, lat: shanghai.lon },
    );
    expect(Math.abs(swapped - correct)).toBeGreaterThan(100);
  });

  it("非法坐标与非法距离与服务端同样拒绝", () => {
    for (const value of [
      { lon: 0, lat: 0 },
      { lon: Number.NaN, lat: 0 },
      { lon: 0, lat: 91 },
      { lon: -181, lat: 0 },
    ]) {
      expect(isValidCoordinates(value)).toBe(serverGeo.isValidCoordinates(toServer(value)));
    }
    expect(() => scoreForDistanceMeters(-1)).toThrow();
    expect(() => serverGeo.scoreForDistanceMeters(-1)).toThrow();
    expect(() =>
      evaluateGuess({ lon: 0, lat: 0 }, { lon: 0, lat: 91 }),
    ).toThrow();
  });
});

describe("测试弹窗的公式文案", () => {
  it("把本次距离与分数代入公式文本", () => {
    const text = formatScoreFormula(1_234_560, 29);
    expect(text).toBe(
      "round(100 × e^(−10 × 1,234,560 ÷ 10,000,000)) = 29 分",
    );
  });

  it("小数米数最多显示两位，仍与评分使用值一致", () => {
    expect(formatScoreFormula(1234.5678, 100)).toBe(
      "round(100 × e^(−10 × 1,234.57 ÷ 10,000,000)) = 100 分",
    );
  });
});
