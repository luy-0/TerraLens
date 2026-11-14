import { describe, expect, it } from 'vitest';
import {
  evaluateAnswer,
  haversineKm,
  scoreForDistanceKm,
} from '../src/lib/geo.js';

describe('distance-v1 scoring', () => {
  it('matches the documented distance score table', () => {
    const rows: Array<[number, number]> = [
      [0, 100],
      [1, 99],
      [5, 93],
      [10, 87],
      [25, 71],
      [50, 50],
      [100, 25],
      [200, 6],
      [400, 0],
    ];
    for (const [distance, expected] of rows) {
      expect(scoreForDistanceKm(distance), `${distance} km`).toBe(expected);
    }
  });

  it('clamps scores to 0–100 and always returns an integer', () => {
    for (const distance of [0, 0.0001, 1.1, 7.7, 123.456, 1000, 20000]) {
      const score = scoreForDistanceKm(distance);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it('rejects invalid distances', () => {
    expect(() => scoreForDistanceKm(-1)).toThrow();
    expect(() => scoreForDistanceKm(Number.NaN)).toThrow();
    expect(() => scoreForDistanceKm(Number.POSITIVE_INFINITY)).toThrow();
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
