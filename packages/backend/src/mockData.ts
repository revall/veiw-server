import type { Position } from "./types.js";

const ACCOUNTS = Array.from({ length: 20 }, (_, i) => `ACC${String(i + 1).padStart(2, "0")}`);
const STRATEGIES = Array.from({ length: 50 }, (_, i) => `STRAT${String(i + 1).padStart(2, "0")}`);
const SYMBOLS = Array.from({ length: 500 }, (_, i) => `SYM${String(i + 1).padStart(3, "0")}`);
const SIDES: Position["side"][] = ["BUY", "SELL"];

function rand(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function seedPositions(count: number): Position[] {
  const positions: Position[] = [];
  for (let i = 0; i < count; i++) {
    const qty = Math.round(rand(1, 10000));
    const avg_price = parseFloat(rand(1, 1000).toFixed(2));
    const market_price = parseFloat(rand(avg_price * 0.8, avg_price * 1.2).toFixed(2));
    const side = pick(SIDES);
    const multiplier = side === "BUY" ? 1 : -1;
    const pnl = parseFloat((multiplier * qty * (market_price - avg_price)).toFixed(2));
    const notional = parseFloat((qty * market_price).toFixed(2));

    positions.push({
      id: `pos-${String(i).padStart(7, "0")}`,
      account: pick(ACCOUNTS),
      strategy: pick(STRATEGIES),
      symbol: pick(SYMBOLS),
      side,
      qty,
      avg_price,
      market_price,
      pnl,
      notional,
    });
  }
  return positions;
}

// Sparse partial Fisher-Yates: O(count) time and space regardless of n.
// Uses a Map to track only the swapped positions so we never allocate an n-size array.
function sampleIndices(n: number, count: number): number[] {
  const swapped = new Map<number, number>();
  const result = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(Math.random() * (n - i));
    result[i] = swapped.get(j) ?? j;
    swapped.set(j, swapped.get(i) ?? i);
  }
  return result;
}

export function generateTick(positions: Position[], maxUpdates: number): Position[] {
  const count = Math.min(maxUpdates, positions.length);
  return sampleIndices(positions.length, count).map((idx) => {
    const p = positions[idx];
    const market_price = Math.round(rand(p.market_price * 0.99, p.market_price * 1.01) * 100) / 100;
    const multiplier = p.side === "BUY" ? 1 : -1;
    const pnl = Math.round(multiplier * p.qty * (market_price - p.avg_price) * 100) / 100;
    const notional = Math.round(p.qty * market_price * 100) / 100;
    return { ...p, market_price, pnl, notional };
  });
}
