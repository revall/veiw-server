import { z } from "zod";

export const PositionSchema = z.object({
  id: z.string(),
  account: z.string(),
  strategy: z.string(),
  symbol: z.string(),
  side: z.enum(["BUY", "SELL"]),
  qty: z.number(),
  avg_price: z.number(),
  market_price: z.number(),
  pnl: z.number(),
  notional: z.number(),
});

export type Position = z.infer<typeof PositionSchema>;

export const WsMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("snapshot"), positions: z.array(PositionSchema) }),
  z.object({ type: z.literal("update"), positions: z.array(PositionSchema) }),
  z.object({ type: z.literal("delete"), ids: z.array(z.string()) }),
]);

export type WsMessage = z.infer<typeof WsMessageSchema>;
