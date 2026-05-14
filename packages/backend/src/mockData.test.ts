import { describe, it, expect } from "vitest";
import { seedPositions, generateTick } from "./mockData";

describe("seedPositions", () => {
  it("returns the requested count", () => {
    const positions = seedPositions(1000);
    expect(positions).toHaveLength(1000);
  });

  it("all ids are unique", () => {
    const positions = seedPositions(1000);
    const ids = new Set(positions.map((p) => p.id));
    expect(ids.size).toBe(1000);
  });

  it("all sides are BUY or SELL", () => {
    const positions = seedPositions(100);
    for (const p of positions) {
      expect(["BUY", "SELL"]).toContain(p.side);
    }
  });

  it("numeric fields are finite numbers", () => {
    const positions = seedPositions(100);
    for (const p of positions) {
      expect(Number.isFinite(p.qty)).toBe(true);
      expect(Number.isFinite(p.avg_price)).toBe(true);
      expect(Number.isFinite(p.market_price)).toBe(true);
      expect(Number.isFinite(p.pnl)).toBe(true);
      expect(Number.isFinite(p.notional)).toBe(true);
    }
  });
});

describe("generateTick", () => {
  it("returns no more than maxUpdates rows", () => {
    const positions = seedPositions(1000);
    const tick = generateTick(positions, 50);
    expect(tick.length).toBeLessThanOrEqual(50);
  });

  it("returns no duplicate ids per tick", () => {
    const positions = seedPositions(1000);
    const tick = generateTick(positions, 200);
    const ids = new Set(tick.map((p) => p.id));
    expect(ids.size).toBe(tick.length);
  });

  it("updated positions exist in the original set", () => {
    const positions = seedPositions(1000);
    const posIds = new Set(positions.map((p) => p.id));
    const tick = generateTick(positions, 100);
    for (const p of tick) {
      expect(posIds.has(p.id)).toBe(true);
    }
  });

  it("numeric fields change between ticks", () => {
    const positions = seedPositions(100);
    const tick1 = generateTick(positions, 100);
    const tick2 = generateTick(positions, 100);
    const changed = tick1.some((p1) => {
      const p2 = tick2.find((p) => p.id === p1.id);
      return p2 && p2.pnl !== p1.pnl;
    });
    expect(changed).toBe(true);
  });
});
