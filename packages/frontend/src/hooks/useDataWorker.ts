import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import perspective, { init_client, init_server } from "@finos/perspective";
import clientWasmUrl from "@finos/perspective/dist/wasm/perspective-js.wasm?url";
import serverWasmUrl from "@finos/perspective/dist/wasm/perspective-server.wasm?url";
import type { Table, View } from "@finos/perspective";
import type { IServerSideDatasource, IServerSideGetRowsParams, GridApi } from "@ag-grid-community/core";
import type { WsWorkerOutbound } from "../workers/wsWorker";
import type { WorkerStatus } from "../workers/protocol";
import type { Position } from "../types";
import { PSP_AGGREGATES } from "../lib/columnDefs";

const POSITION_SCHEMA = {
  id: "string", account: "string", strategy: "string",
  symbol: "string", side: "string",
  qty: "float", avg_price: "float", market_price: "float",
  pnl: "float", notional: "float",
} as const;

// ---------------------------------------------------------------------------
// Perspective view cache — reuse views across getRows calls with the same
// config (filter + sort + group_by). Views reflect live table data, so no
// invalidation is needed on updates; only config changes evict entries.
// ---------------------------------------------------------------------------
class ViewCache {
  private entries = new Map<string, { view: View; ts: number }>();

  async get(key: string, factory: () => Promise<View>): Promise<View> {
    const hit = this.entries.get(key);
    if (hit) { hit.ts = Date.now(); return hit.view; }

    // Evict entries unused for > 30 s before allocating a new one
    const now = Date.now();
    for (const [k, e] of this.entries) {
      if (now - e.ts > 30_000) { e.view.delete(); this.entries.delete(k); }
    }

    const view = await factory();
    this.entries.set(key, { view, ts: Date.now() });
    return view;
  }

  clear(): void {
    for (const { view } of this.entries.values()) view.delete();
    this.entries.clear();
  }
}

// ---------------------------------------------------------------------------
// ag-Grid filter model → Perspective filter tuples
// ---------------------------------------------------------------------------
const AG_TO_PSP: Record<string, string> = {
  equals: "==", notEqual: "!=",
  lessThan: "<", lessThanOrEqual: "<=",
  greaterThan: ">", greaterThanOrEqual: ">=",
  contains: "contains", startsWith: "begins with", endsWith: "ends with",
};

interface AgFilterCond {
  type?: string; filter?: unknown; filterTo?: unknown;
  operator?: "AND" | "OR"; condition1?: AgFilterCond; condition2?: AgFilterCond;
}

function agToPspFilter(field: string, cond: AgFilterCond): [string, string, unknown][] {
  if (cond.operator && cond.condition1 && cond.condition2) {
    const c1 = agToPspFilter(field, cond.condition1);
    const c2 = agToPspFilter(field, cond.condition2);
    return cond.operator === "AND" ? [...c1, ...c2] : c1; // OR: first condition only (shows more)
  }
  if (cond.type === "inRange") return [[field, ">=", cond.filter], [field, "<=", cond.filterTo]];
  const op = AG_TO_PSP[cond.type ?? ""];
  return op ? [[field, op, cond.filter]] : [];
}

// ---------------------------------------------------------------------------

export interface UseDataWorkerResult {
  datasource: IServerSideDatasource;
  rowCount: number;
  status: WorkerStatus;
  setGroupBy: (fields: string[]) => void;
  setGridApi: (api: GridApi<Position>) => void;
}

export function useDataWorker(wsUrl: string): UseDataWorkerResult {
  const wsWorkerRef = useRef<Worker | null>(null);
  const tableRef = useRef<Table | null>(null);
  const monitorViewRef = useRef<View | null>(null);
  const viewCacheRef = useRef(new ViewCache());
  const gridApiRef = useRef<GridApi<Position> | null>(null);
  const groupByRef = useRef<string[]>([]);

  const [rowCount, setRowCount] = useState(0);
  const [status, setStatus] = useState<WorkerStatus>("loading");

  const rebuildMonitorView = useCallback(async () => {
    if (!tableRef.current) return;
    const oldView = monitorViewRef.current;
    monitorViewRef.current = null;
    if (oldView) await oldView.delete();
    if (!tableRef.current) return;

    const view = await tableRef.current.view({ group_by: groupByRef.current });
    monitorViewRef.current = view;

    view.on_update(async () => {
      if (monitorViewRef.current !== view) return;
      const count = await view.num_rows();
      if (monitorViewRef.current !== view) return;
      setRowCount(count);
    });

    const count = await view.num_rows();
    setRowCount(count);
    gridApiRef.current?.refreshServerSide({ purge: true });
  }, []);

  useEffect(() => {
    let pspClient: Awaited<ReturnType<typeof perspective.worker>> | null = null;
    let aborted = false;
    let tickInterval: ReturnType<typeof setInterval> | null = null;

    async function init() {
      init_client(fetch(clientWasmUrl));
      init_server(fetch(serverWasmUrl));
      const client = await perspective.worker();
      if (aborted) { client.terminate(); return; }
      pspClient = client;

      const table = await pspClient.table(
        POSITION_SCHEMA as unknown as Record<string, unknown[]>,
        { index: "id" }
      );
      if (aborted) { table.delete(); pspClient.terminate(); return; }
      tableRef.current = table;

      await rebuildMonitorView();
      if (aborted) return;

      const wsWorker = new Worker(
        new URL("../workers/wsWorker.ts", import.meta.url), { type: "module" }
      );
      wsWorkerRef.current = wsWorker;

      wsWorker.onmessage = async (event: MessageEvent<WsWorkerOutbound>) => {
        if (aborted) return;
        const msg = event.data;
        if (msg.type === "status") {
          setStatus(msg.state);
          if (msg.state === "live") {
            viewCacheRef.current.clear();
            gridApiRef.current?.refreshServerSide({ purge: true });
          }
        } else if (msg.type === "batch") {
          if (msg.upserts.length > 0 && tableRef.current)
            await tableRef.current.update(msg.upserts as unknown as Record<string, unknown>[]);
          if (msg.deletes.length > 0 && tableRef.current)
            await tableRef.current.remove(msg.deletes);

          // Push updates directly into loaded grid row-nodes so visible cells
          // tick immediately without waiting for a getRows round-trip.
          const api = gridApiRef.current;
          if (api) {
            if (groupByRef.current.length === 0) {
              // Flat: root store holds leaf rows directly.
              if (msg.upserts.length > 0)
                api.applyServerSideTransaction({ update: msg.upserts });
              if (msg.deletes.length > 0)
                api.applyServerSideTransaction({ remove: msg.deletes.map(id => ({ id })) });
            } else {
              // Grouped: apply to each expanded child store by route.
              const byRoute = new Map<string, Position[]>();
              for (const u of msg.upserts) {
                const route = groupByRef.current.map(f => String((u as Record<string, unknown>)[f]));
                const key = route.join("\0");
                const arr = byRoute.get(key);
                if (arr) arr.push(u); else byRoute.set(key, [u]);
              }
              for (const [key, rows] of byRoute) {
                api.applyServerSideTransaction({ route: key.split("\0"), update: rows });
              }
            }
          }
        }
      };

      wsWorker.postMessage({ type: "connect", url: wsUrl });

      // Group-row aggregations come from Perspective and need a getRows round-trip.
      // refreshServerSide is debounced by ag-Grid, so 1 s is realistic.
      tickInterval = setInterval(() => {
        if (aborted || groupByRef.current.length === 0) return;
        const api = gridApiRef.current;
        if (!api) return;
        api.refreshServerSide({ purge: false });
        api.forEachNode((node) => {
          if (node.group && node.expanded) {
            const route = node.getRoute?.();
            if (route?.length) api.refreshServerSide({ route, purge: false });
          }
        });
      }, 1000);
    }

    init();

    return () => {
      aborted = true;
      if (tickInterval) clearInterval(tickInterval);
      wsWorkerRef.current?.terminate();
      monitorViewRef.current?.delete();
      viewCacheRef.current.clear();
      tableRef.current?.delete();
      pspClient?.terminate();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsUrl]);

  const datasource = useMemo<IServerSideDatasource>(() => ({
    getRows(params: IServerSideGetRowsParams) {
      const table = tableRef.current;
      if (!table) { params.fail(); return; }

      const { groupKeys, rowGroupCols, startRow = 0, endRow = 200, sortModel, filterModel } = params.request;
      const isLeafLevel = rowGroupCols.length === 0 || groupKeys.length === rowGroupCols.length;

      // Group-key equality filters (parent path) + column filters from filter model
      const filter: [string, string, unknown][] = rowGroupCols
        .slice(0, groupKeys.length)
        .map((col, i) => [col.field!, "==", groupKeys[i]]);
      for (const [field, raw] of Object.entries(filterModel as Record<string, AgFilterCond>)) {
        filter.push(...agToPspFilter(field, raw));
      }

      const sort = sortModel.map(({ colId, sort: dir }) => [colId, dir] as [string, string]);
      const nextGroupField = isLeafLevel ? undefined : rowGroupCols[groupKeys.length].field!;
      const viewKey = JSON.stringify({ isLeafLevel, nextGroupField, filter, sort });

      viewCacheRef.current
        .get(viewKey, () => isLeafLevel
          ? table.view({ filter, sort })
          : table.view({ group_by: [nextGroupField!], aggregates: PSP_AGGREGATES as Record<string, string>, filter, sort })
        )
        .then(async (view) => {
          const totalRows = await view.num_rows();

          if (isLeafLevel) {
            const json = await view.to_json({ start_row: startRow, end_row: endRow }) as Record<string, unknown>[];
            params.success({ rowData: json, rowCount: totalRows });
          } else {
            const json = await view.to_json({ start_row: startRow + 1, end_row: endRow + 1 }) as Record<string, unknown>[];
            const rows = json.map((r) => {
              const { __ROW_PATH__: rowPath, ...rest } = r;
              const path = rowPath as unknown[];
              if (path?.length > 0) {
                rest[nextGroupField!] = path[path.length - 1];
                rest.id = String(path[path.length - 1]); // stable id for getRowId
              }
              return rest;
            });
            params.success({ rowData: rows, rowCount: totalRows - 1 });
          }
        })
        .catch(() => params.fail());
    },
  }), []);

  const setGroupBy = useCallback((fields: string[]) => {
    groupByRef.current = fields;
    rebuildMonitorView();
    const api = gridApiRef.current;
    if (!api) return;
    const allStringFields = ["id", "account", "strategy", "symbol", "side"];
    api.applyColumnState({
      state: allStringFields.map((colId) => {
        const idx = fields.indexOf(colId);
        return { colId, rowGroup: idx !== -1, rowGroupIndex: idx !== -1 ? idx : null, hide: idx !== -1 };
      }),
    });
    viewCacheRef.current.clear();
    api.refreshServerSide({ purge: true });
  }, [rebuildMonitorView]);

  const setGridApi = useCallback((api: GridApi<Position>) => {
    gridApiRef.current = api;
  }, []);

  return { datasource, rowCount, status, setGroupBy, setGridApi };
}
