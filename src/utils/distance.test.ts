import { describe, expect, it } from "vitest";
import { calculateDistanceKm } from "./distance";

describe("calculateDistanceKm", () => {
  it("vaut 0 pour un même point", () => {
    expect(calculateDistanceKm(48.85, 2.35, 48.85, 2.35)).toBe(0);
  });

  it("donne la distance Paris - Lyon (≈ 392 km)", () => {
    const d = calculateDistanceKm(48.8566, 2.3522, 45.764, 4.8357);
    expect(d).toBeGreaterThan(388);
    expect(d).toBeLessThan(396);
  });

  it("est symétrique", () => {
    expect(calculateDistanceKm(48.85, 2.35, 48.9, 2.4)).toBe(calculateDistanceKm(48.9, 2.4, 48.85, 2.35));
  });

  it("arrondit à une décimale", () => {
    const d = calculateDistanceKm(48.8566, 2.3522, 48.8606, 2.3376);
    expect(d).toBe(Math.round(d * 10) / 10);
    expect(d).toBeGreaterThan(1);
    expect(d).toBeLessThan(1.5);
  });

  it("un degré de latitude fait environ 111 km", () => {
    expect(calculateDistanceKm(0, 0, 1, 0)).toBeCloseTo(111.2, 0);
  });
});
