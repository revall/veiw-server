import type { Position } from "../types";

export type SortDirection = "asc" | "desc";

export interface SortModelItem {
  colId: string;
  sort: SortDirection;
}

export type WorkerStatus = "loading" | "live" | "catchingUp" | "disconnected";

// Main thread → Worker
export type WorkerInbound =
  | { type: "connect"; url: string }
  | { type: "setGroupBy"; fields: string[] }
  | { type: "setSort"; sortModel: SortModelItem[] }
  | { type: "getRows"; requestId: string; startRow: number; endRow: number };

// Worker → Main thread
export type WorkerOutbound =
  | { type: "ready" }
  | { type: "status"; state: WorkerStatus }
  | { type: "rowCount"; count: number }
  | { type: "getRowsResponse"; requestId: string; rows: ArrayBuffer; rowCount: number }
  | { type: "transaction"; adds: Position[]; updates: Position[]; removes: string[] };
