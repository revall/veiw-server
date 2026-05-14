# Spec: Trading Positions Blotter

## 1. Objective

Build a real-time trading positions blotter that displays live position data streamed from a Node.js backend. The grid handles up to **1 million rows** with **10k-row update batches at 100ms intervals** using ag-Grid Enterprise's Server-Side Row Model (SSRM) backed by a Perspective WASM engine. Users can view positions flat or aggregated up to 4 levels via dropdown selectors.

**Target users:** Traders and risk managers monitoring live positions.

---

## 2. Core Features & Acceptance Criteria

### 2.1 Real-Time Position Updates
- Node.js backend streams position upserts over WebSocket; up to 10k positions per message at 100ms intervals
- Frontend reconnects automatically on disconnect
- ag-Grid applies updates via `applyServerSideTransaction()` — no full cache purge on every tick
- **AC:** Grid reflects each update batch within one 100ms tick; no visible freeze or jank at 10k rows/update

### 2.2 Flat View (Default)
- ag-Grid SSRM with no grouping; rows loaded in blocks (block size: 200)
- Columns: all string fields (account, strategy, symbol, side) + all numeric fields (qty, avg_price, market_price, pnl, notional)
- Numbers: 2 decimal places; negative values in red
- Virtual scrolling handles 1M rows; only visible blocks are loaded
- **AC:** Grid renders without grouping; scrolling through 1M rows is smooth

### 2.3 Aggregation View (Up to 4 Levels)
- 4 dropdown selectors above the grid ("Group 1" → "Group 4"); each lists string/categorical fields; blank = none
- Active groupings configure the Perspective `View`'s `group_by` array (order matters)
- Numeric columns aggregate as **sum** (fixed; no per-column override needed)
- Grouped rows expandable/collapsible; ag-Grid SSRM lazy-loads children on expand
- **AC:** Account → Strategy tree shows correct summed numeric totals per group node; totals match leaf-row sums

### 2.4 Perspective as SSRM Data Source
- Perspective `Table` (WASM Web Worker) holds the full 1M-row dataset; keyed by `id`
- Perspective `View` applies current `group_by` config; recomputed when grouping changes
- ag-Grid SSRM `getRows(params)` queries Perspective `View` with offset + limit (block fetch)
- On Perspective `on_update` delta: compute changed row keys → call `applyServerSideTransaction()` on ag-Grid
- **AC:** Aggregated totals computed by Perspective; ag-Grid displays without re-computing

### 2.5 Column Features
- Sortable (server-side sort passed to Perspective `View` sort config)
- Resizable columns
- Column visibility toggle
- **AC:** Sort order is applied in Perspective, not client-side in ag-Grid

---

## 3. Data Model

### Position record (leaf row)
```ts
interface Position {
  id: string;           // unique key; Perspective index field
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
```

### WebSocket message protocol
```ts
type WsMessage =
  | { type: "snapshot"; positions: Position[] }   // full state on connect
  | { type: "update";   positions: Position[] }   // upserts (keyed by id); up to 10k per message
  | { type: "delete";   ids: string[] }
```

### Mock data parameters (backend)
- Total positions: 1,000,000 (seeded on startup)
- Accounts: 20 | Strategies: 50 | Symbols: 500 | Sides: BUY/SELL
- Update interval: 100ms; rows updated per tick: up to 10,000 (random subset)
- Snapshot sent in chunks of 50k rows to avoid single large message

---

## 4. Architecture

```
┌─────────────────────────────────────────────────────┐
│  Data Pipeline Worker                               │
│                                                     │
│  WebSocket ──► Zod parse                            │
│                   │                                 │
│                   ▼                                 │
│  Coalescing accumulator                             │
│    upserts: Map<id, Position>  (latest wins)        │
│    deletes: Set<id>                                 │
│                   │                                 │
│           every 100ms flush                         │
│                   │                                 │
│                   ▼                                 │
│  perspective.Table  (WASM, keyed by id)             │
│  perspective.View   (group_by + sort)               │
│       │                      │                      │
│  on_update delta        getRows(start, end)         │
│       │                      │                      │
└───────┼──────────────────────┼──────────────────────┘
        │  postMessage         │  postMessage (Arrow)
        ▼                      ▼
   Main thread: applyServerSideTransaction()  /  params.success()
        │
        ▼
   ag-Grid SSRM
```

**Key rules:**
- The Data Pipeline Worker handles: WS connection, Zod parsing, coalescing accumulator, 100ms flush loop, Perspective Table + View, `getRows` serving, transaction delta computation
- Main thread is display-only: receives pre-computed transactions and Arrow block data; calls ag-Grid API only
- Perspective runs inside the worker — never on the main thread
- ag-Grid SSRM block size: 200 rows; max blocks in cache: 5000 (= 1M rows)
- Grouping changes: rebuild the Perspective View, then call `api.refreshServerSide({ purge: true })` once
- Incremental tick updates: `applyServerSideTransaction()` for flat view; `refreshServerSide({ route, purge: false })` for affected group paths in grouped view
- **No messages are ever dropped.** The coalescing Map is bounded by unique position count (≤ 1M). If `table.update()` falls behind, pause WS reads and show a "catching up" indicator; resume when the flush queue clears

### Worker memory

**Coalescing Map** holds only deltas since the last flush (≤ 10k entries in normal operation, ~3MB); cleared every tick. Not a concern.

**Perspective WASM heap** is the significant allocation:
- Numeric columns (5 × float64): ~40MB for 1M rows
- String columns: dictionary-encoded; low-cardinality fields (account × 20, strategy × 50, side × 2) are cheap; `id` with 1M unique values is ~15MB
- Realistic total: **200–400MB**

Perspective v3 WASM heap grows automatically — no manual `wasmMemory` configuration needed. wasm32 addressable limit is 4GB; 200–400MB is well within budget. Workers have an independent JS heap so this does not compete with the main thread.

**Snapshot path bypasses the coalescing Map.** `snapshot` chunks (≤ 50k rows) feed directly into `table.update()` — routing them through the Map would instantiate all 1M Position objects in JS heap before Perspective absorbs them. Only `update` and `delete` messages go through the coalescing accumulator.

---

## 5. Tech Stack

| Layer | Choice | Notes |
|---|---|---|
| Frontend | React 18 + TypeScript | Vite 5 |
| Grid | **ag-Grid Enterprise** v32+ | SSRM required (Enterprise-only); trial key for now (watermark shown) |
| Data engine | `@finos/perspective` v3 (WASM) | Web Worker; `@finos/perspective-viewer` not used |
| Styling | ag-theme-balham | Minimal custom CSS |
| Backend | Node.js + TypeScript | `ws` for WebSocket; `tsx` for dev |
| Validation | Zod | WS message parsing only |
| Package manager | pnpm workspaces | `packages/frontend`, `packages/backend` |
| Build | Vite (frontend), `tsc` (backend) | |

---

## 6. Project Structure

```
viewserver/
├── packages/
│   ├── backend/
│   │   ├── src/
│   │   │   ├── server.ts          # WS server, chunked snapshot, 100ms update loop
│   │   │   └── mockData.ts        # seed 1M positions; random tick generator
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── frontend/
│       ├── src/
│       │   ├── main.tsx
│       │   ├── App.tsx
│       │   ├── components/
│       │   │   ├── Blotter.tsx             # ag-Grid SSRM setup + column defs
│       │   │   └── GroupingControls.tsx    # 4 dropdowns → groupBy string[]
│       │   ├── hooks/
│       │   │   └── useDataWorker.ts        # worker lifecycle, postMessage protocol, datasource + transaction bridge
│       │   ├── workers/
│       │   │   └── dataWorker.ts           # WS + coalescing accumulator + Perspective Table/View + flush loop
│       │   ├── lib/
│       │   │   ├── perspective.ts          # worker init singleton
│       │   │   └── columnDefs.ts           # ColDef<Position>[] + value formatters
│       │   └── types.ts                    # Position, WsMessage (Zod + inferred types)
│       ├── index.html
│       ├── vite.config.ts
│       ├── package.json
│       └── tsconfig.json
├── pnpm-workspace.yaml
└── package.json
```

---

## 7. Code Style

- Strict TypeScript (`"strict": true`); no `any`
- React functional components + hooks only
- All Perspective calls isolated in `usePerspective`; `Blotter.tsx` receives only the SSRM datasource object and a transaction emitter
- `ColDef<Position>` for all column definitions; numeric formatters defined once in `columnDefs.ts`
- Zod schemas colocated with `types.ts`; parse at WS boundary only

---

## 8. Testing Strategy

| Level | Tool | What |
|---|---|---|
| Unit | Vitest | mock data generator correctness; Zod schema edge cases |
| Integration | Vitest + mock Worker | `usePerspective`: snapshot load → incremental update → correct View output |
| Load | manual / Playwright | Scroll 1M rows; apply 10k-row update; measure frame time |

---

## 9. Boundaries

### Always do
- Key Perspective Table on `id`; always upsert, never re-create the table on update
- Send snapshot in chunks ≤ 50k rows from the backend
- Run Perspective inside the Data Pipeline Worker — never on the main thread
- Use `applyServerSideTransaction()` for incremental updates in flat view; avoid `purge: true` on every tick
- Coalesce updates by `id` in the worker accumulator before each flush — never drop

### Ask first about
- Adding date/time fields (requires Perspective datetime type + custom ag-Grid cell renderer)
- Switching ag-Grid theme
- Connecting to a real trading feed

### Never do
- Drop or discard any position update — coalesce instead
- Call `api.refreshServerSide({ purge: true })` on every update tick (kills performance)
- Use ag-Grid's built-in client-side row grouping — Perspective owns grouping/aggregation
- Expose Perspective Table or View outside the Data Pipeline Worker
- Do any data processing on the main thread — it is display-only

---

## 10. Out of Scope (Phase 1)

- Authentication / sessions
- Persisting grid layout
- Order entry / trade execution
- Historical P&L charts
- Multi-blotter layouts
- Per-column aggregation functions (min/max/avg) — sum only
