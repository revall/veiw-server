import { describe, it, expect } from "vitest";
import { PositionSchema, WsMessageSchema } from "./types";

const validPosition = {
  id: "p1",
  account: "ACC1",
  strategy: "STRAT1",
  symbol: "AAPL",
  side: "BUY" as const,
  qty: 100,
  avg_price: 150.5,
  market_price: 155.0,
  pnl: 450.0,
  notional: 15500.0,
};

describe("PositionSchema", () => {
  it("parses a valid position", () => {
    expect(PositionSchema.parse(validPosition)).toEqual(validPosition);
  });

  it("rejects missing id", () => {
    const { id: _id, ...rest } = validPosition;
    expect(() => PositionSchema.parse(rest)).toThrow();
  });

  it("rejects invalid side", () => {
    expect(() => PositionSchema.parse({ ...validPosition, side: "LONG" })).toThrow();
  });

  it("rejects non-numeric qty", () => {
    expect(() => PositionSchema.parse({ ...validPosition, qty: "100" })).toThrow();
  });
});

describe("WsMessageSchema", () => {
  it("parses snapshot message", () => {
    const msg = { type: "snapshot", positions: [validPosition] };
    const result = WsMessageSchema.parse(msg);
    expect(result.type).toBe("snapshot");
  });

  it("parses update message", () => {
    const msg = { type: "update", positions: [validPosition] };
    const result = WsMessageSchema.parse(msg);
    expect(result.type).toBe("update");
  });

  it("parses delete message", () => {
    const msg = { type: "delete", ids: ["p1", "p2"] };
    const result = WsMessageSchema.parse(msg);
    expect(result.type).toBe("delete");
  });

  it("rejects unknown message type", () => {
    expect(() => WsMessageSchema.parse({ type: "ping" })).toThrow();
  });

  it("rejects snapshot with invalid position", () => {
    const msg = { type: "snapshot", positions: [{ ...validPosition, side: "HOLD" }] };
    expect(() => WsMessageSchema.parse(msg)).toThrow();
  });
});
