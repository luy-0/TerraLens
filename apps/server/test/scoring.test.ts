import { describe, expect, it } from 'vitest';
import {
  evaluateAnswer,
  haversineKm,
  scoreForDistanceKm,
  scoreForDistanceMeters,
} from '../src/lib/geo.js';

// 期望值由公式 score = round(100 × e^(-10 × d_m / 5,650,000)) 独立计算，
// 不通过被测函数反推。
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

describe('distance-v1 scoring', () => {
  it('defaults D to ten million meters', () => { expect(scoreForDistanceKm(400)).toBe(67); });
  it('adjusts scores with D and rejects invalid D', () => {
    expect(scoreForDistanceKm(400, 2_825_000)).toBe(24);
    expect(scoreForDistanceKm(400, 5_650_000)).toBe(49);
    expect(scoreForDistanceKm(400, 11_300_000)).toBe(70);
    for (const d of [0, -1, NaN, Infinity]) expect(() => scoreForDistanceKm(100, d)).toThrow();
  });
  it('matches the documented distance score table', () => {
    for (const [distanceKm, expected] of DISTANCE_ROWS) {
      expect(scoreForDistanceKm(distanceKm, 5_650_000), `${distanceKm} km`).toBe(expected);
      expect(
        scoreForDistanceMeters(distanceKm * 1000, 5_650_000),
        `${distanceKm * 1000} m`,
      ).toBe(expected);
    }
  });

  it('converts km inputs to meters before scoring', () => {
    for (const distanceKm of [0, 0.35, 1, 25, 111.195, 5650]) {
      expect(scoreForDistanceKm(distanceKm, 5_650_000)).toBe(
        scoreForDistanceMeters(distanceKm * 1000, 5_650_000),
      );
    }
    expect(scoreForDistanceMeters(565_000, 5_650_000)).toBe(37);
    expect(scoreForDistanceMeters(5_650_000, 5_650_000)).toBe(0);
  });

  it('rounds to the nearest integer instead of truncating', () => {
    expect(scoreForDistanceKm(25, 5_650_000)).toBe(96);
    expect(scoreForDistanceKm(50, 5_650_000)).toBe(92);
    expect(scoreForDistanceKm(100, 5_650_000)).toBe(84);
    expect(scoreForDistanceKm(200, 5_650_000)).toBe(70);
    expect(scoreForDistanceKm(2500, 5_650_000)).toBe(1);
    expect(scoreForDistanceMeters(2_993_560, 5_650_000)).toBe(0);
  });

  it('clamps scores to 0–100 and always returns an integer', () => {
    for (const distanceKm of [0, 0.0001, 1.1, 7.7, 123.456, 1000, 20000]) {
      const score = scoreForDistanceKm(distanceKm, 5_650_000);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it('rejects invalid distances', () => {
    for (const score of [scoreForDistanceKm, scoreForDistanceMeters]) {
      expect(() => score(-1)).toThrow();
      expect(() => score(-0.001)).toThrow();
      expect(() => score(Number.NaN)).toThrow();
      expect(() => score(Number.POSITIVE_INFINITY)).toThrow();
      expect(() => score(Number.NEGATIVE_INFINITY)).toThrow();
    }
  });

  it('computes symmetric great-circle distances', () => {
    const shanghai = { lat: 31.2304, lng: 121.4737 };
    const beijing = { lat: 39.9042, lng: 116.4074 };
    const forward = haversineKm(shanghai, beijing);
    const backward = haversineKm(beijing, shanghai);
    expect(forward).toBeCloseTo(backward, 10);
    expect(forward).toBeGreaterThan(1000);
    expect(forward).toBeLessThan(1150);
    expect(haversineKm(shanghai, shanghai)).toBe(0);
  });

  it('evaluates an answer and rejects out-of-range coordinates', () => {
    const result = evaluateAnswer(
      { lat: 31.2304, lng: 121.4737 },
      { lat: 31.2304, lng: 121.4737 },
    );
    expect(result.distanceKm).toBe(0);
    expect(result.score).toBe(100);
    expect(() =>
      evaluateAnswer({ lat: 0, lng: 0 }, { lat: 91, lng: 0 }),
    ).toThrow();
  });
});
