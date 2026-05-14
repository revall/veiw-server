import type { ColDef, ValueFormatterParams } from "@ag-grid-community/core";
import type { Position } from "../types";

export const NUMERIC_FIELDS: (keyof Position)[] = ["qty", "avg_price", "market_price", "pnl", "notional"];
export const STRING_FIELDS: (keyof Position)[] = ["id", "account", "strategy", "symbol", "side"];

export const PSP_AGGREGATES: Record<string, string> = {
  qty: "sum",
  avg_price: "sum",
  market_price: "sum",
  pnl: "sum",
  notional: "sum",
};

function toNum(value: unknown): number {
  if (typeof value === "bigint") return Number(value.toString());
  return Number(value);
}

function numFmt(params: ValueFormatterParams): string {
  if (params.value == null) return "";
  try {
    const n = toNum(params.value);
    return isFinite(n) ? n.toFixed(2) : "";
  } catch { return ""; }
}

function pnlStyle(params: { value: unknown }): { color: string } | null {
  if (params.value == null) return null;
  try {
    const n = toNum(params.value);
    return { color: n < 0 ? "#e53935" : "inherit" };
  } catch { return null; }
}

const stringCol = (field: keyof Position, headerName: string): ColDef<Position> => ({
  field,
  headerName,
  resizable: true,
  sortable: true,
  filter: "agTextColumnFilter",
  floatingFilter: true,
});

const numCol = (field: keyof Position, headerName: string): ColDef<Position> => ({
  field,
  headerName,
  resizable: true,
  sortable: true,
  filter: "agNumberColumnFilter",
  floatingFilter: true,
  valueFormatter: numFmt,
  cellStyle: field === "pnl" ? pnlStyle : undefined,
  type: "numericColumn",
});

export const columnDefs: ColDef<Position>[] = [
  stringCol("id", "ID"),
  stringCol("account", "Account"),
  stringCol("strategy", "Strategy"),
  stringCol("symbol", "Symbol"),
  stringCol("side", "Side"),
  numCol("qty", "Qty"),
  numCol("avg_price", "Avg Price"),
  numCol("market_price", "Mkt Price"),
  numCol("pnl", "P&L"),
  numCol("notional", "Notional"),
];
