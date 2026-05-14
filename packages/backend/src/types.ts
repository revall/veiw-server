export interface Position {
  id: string;
  account: string;
  strategy: string;
  symbol: string;
  side: "BUY" | "SELL";
  qty: number;
  avg_price: number;
  market_price: number;
  pnl: number;
  notional: number;
}

export type WsMessage =
  | { type: "snapshot"; positions: Position[] }
  | { type: "update"; positions: Position[] }
  | { type: "delete"; ids: string[] };
