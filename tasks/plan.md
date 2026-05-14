# Implementation Plan: Trading Positions Blotter

## Dependency Graph

```
T1 Monorepo scaffold
  └── T2 Types + Zod schemas
        ├── T3 Mock data generator
        │     └── T4 WS server (snapshot + update loop)
        │           └── ── ── ── ── ── ── ┐
        └── T5 Worker postMessage protocol │
              └── T6 Worker: WS + parse    │
                    └── T7 Worker: coalescing accumulator + flush
                          ├── T8 Worker: Perspective Table + snapshot ingestion
                          │     └── T9 Worker: Perspective View + getRows (Arrow)
                          │           └── T10 Worker: on_update → transaction delta
                          │                 └── T11 useDataWorker hook
                          │                       └── T12 ag-Grid SSRM flat view
                          │                             └── [CHECKPOINT A]
                          │                                   └── T13 GroupingControls UI
                          │                                         └── T14 Grouped View (View rebuild + SSRM)
                          │                                               └── [CHECKPOINT B]
                          │                                                     └── T15 Sort passthrough
                          │                                                           └── T16 Column visibility + resize
                          │                                                                 └── T17 Backpressure indicator
                          │                                                                       └── [CHECKPOINT C]
```

---

## Phase 1 — Foundation

### T1: Monorepo scaffold
Set up the pnpm workspace with both packages, TypeScript, and Vite.

**Deliverables:**
- `pnpm-workspace.yaml` with `packages/*`
- `packages/backend/` — `package.json`, `tsconfig.json`, `src/` dir
- `packages/frontend/` — `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`
- Root `package.json` with `dev` script running both packages concurrently
- Vite configured with `@vitejs/plugin-react` and worker support (`worker: { format: 'es' }`)

**AC:** `pnpm install` succeeds; `pnpm dev` starts both frontend (Vite) and backend (`tsx watch`) without errors.

**Verification:** Browser opens at `localhost:5173` and shows a blank React page; no TypeScript errors.

---

### T2: Types + Zod schemas
Define the shared data model and WS message protocol.

**Deliverables:**
- `packages/frontend/src/types.ts`:
  - `Position` interface
  - Zod schemas: `PositionSchema`, `WsMessageSchema` (discriminated union)
  - Inferred types from Zod (`z.infer<>`)
- `packages/backend/src/types.ts` — same `Position` interface (no Zod; backend is the source)

**AC:** All fields match SPEC section 3; `WsMessageSchema.parse()` correctly rejects malformed input.

**Verification:** `pnpm -r tsc --noEmit` passes.

---

## Phase 2 — Backend

### T3: Mock data generator
Seed and maintain 1M positions in memory; provide a random tick generator.

**Deliverables:**
- `packages/backend/src/mockData.ts`:
  - `seedPositions(count: 1_000_000): Position[]` — deterministic seed using fixed pools (20 accounts, 50 strategies, 500 symbols, 2 sides)
  - `generateTick(positions, maxUpdates: 10_000): Position[]` — picks random subset, mutates numeric fields (pnl, market_price, notional drift)

**AC:** `seedPositions(1_000_000)` runs in < 5s; output has 1M unique `id` values; `generateTick` never returns duplicate ids per call.

**Verification:** Unit test (Vitest): seed count correct; tick ids unique; numeric fields change between ticks.

---

### T4: WebSocket server
Serve chunked snapshot on connect; stream 100ms update ticks to all clients.

**Deliverables:**
- `packages/backend/src/server.ts`:
  - `ws` server on port 4000
  - On client connect: send snapshot in 50k-row chunks as `{ type: "snapshot", positions: [...] }`
  - After snapshot complete: start 100ms `setInterval` sending `{ type: "update", positions: tick }`
  - Clean up interval on client disconnect
  - `delete` message support (random 0–100 deletions per tick)

**AC:** Connect with `wscat -c ws://localhost:4000`; first messages are `snapshot` chunks summing to 1M rows; then `update` messages arrive every ~100ms.

**Verification:** Manual wscat test; log total snapshot rows received.

---

## Phase 3 — Data Pipeline Worker

### T5: Worker postMessage protocol
Define the typed message contract between the worker and the main thread.

**Deliverables:**
- `packages/frontend/src/workers/protocol.ts`:
  ```ts
  // Main → Worker
  type WorkerInbound =
    | { type: "connect"; url: string }
    | { type: "setGroupBy"; fields: string[] }
    | { type: "setSort"; sortModel: SortModelItem[] }
    | { type: "getRows"; requestId: string; startRow: number; endRow: number }

  // Worker → Main
  type WorkerOutbound =
    | { type: "ready" }
    | { type: "status"; state: "loading" | "live" | "catchingUp" | "disconnected" }
    | { type: "rowCount"; count: number }
    | { type: "getRowsResponse"; requestId: string; rows: ArrayBuffer; rowCount: number }
    | { type: "transaction"; adds: Position[]; updates: Position[]; removes: string[] }
  ```

**AC:** All message types compile under strict TypeScript; no `any`.

**Verification:** `pnpm -r tsc --noEmit` passes.

---

### T6: Worker — WebSocket connection + parsing
Open WS inside the worker; parse and validate all incoming messages.

**Deliverables:**
- `packages/frontend/src/workers/dataWorker.ts` (initial):
  - Receives `connect` message → opens `WebSocket`
  - Parses each message with `WsMessageSchema.parse()`; logs and skips invalid messages
  - Auto-reconnect with exponential backoff (1s, 2s, 4s, max 30s)
  - Posts `status: disconnected` / `status: loading` to main thread

**AC:** Worker connects to `ws://localhost:4000`; invalid messages are skipped without crashing; disconnect and reconnect cycle works.

**Verification:** Kill the backend mid-run; worker reconnects within 30s; no uncaught exceptions.

---

### T7: Worker — Coalescing accumulator + flush loop
Buffer incoming updates; flush to Perspective on each 100ms tick.

**Deliverables:**
- Add to `dataWorker.ts`:
  - `upsertMap: Map<string, Position>` — snapshot messages bypass this (see T8); `update` messages merge here
  - `deleteSet: Set<string>`
  - `setInterval(flush, 100)` — calls `table.update([...upsertMap.values()])` + `table.remove([...deleteSet])`, then clears both
  - Backpressure: if previous flush hasn't resolved when next tick fires, post `status: catchingUp`; pause WS reads (`ws.pause()` / `isPaused` flag); resume when flush resolves

**AC:** At 10k updates/tick, upsertMap never exceeds 10k entries in normal operation; flushing clears the map; no tick is skipped.

**Verification:** Log flush duration; confirm < 100ms per flush at 10k rows.

---

### T8: Worker — Perspective Table + snapshot ingestion
Initialise Perspective and load the 1M-row snapshot directly (bypassing the coalescing Map).

**Deliverables:**
- Add to `dataWorker.ts`:
  - `perspective.worker()` init (imported from `@finos/perspective`)
  - `table = await worker.table(positionSchema, { index: "id" })` — schema derived from `Position`
  - On `snapshot` message: call `table.update(chunk)` directly for each 50k chunk
  - After all snapshot chunks received: post `status: live`, post initial `rowCount`

**AC:** After receiving all snapshot chunks, `table.size()` returns 1,000,000; `status: live` is posted.

**Verification:** Log `table.size()` after snapshot; should be 1M.

---

### T9: Worker — Perspective View + getRows
Create a View and serve block-fetch requests from the main thread.

**Deliverables:**
- Add to `dataWorker.ts`:
  - `view = await table.view({ group_by: [], sort: [] })` — starts with no grouping
  - Handle `getRows` message: call `view.to_arrow({ start_row, end_row })` → post `getRowsResponse` with `ArrayBuffer` + `rowCount`
  - Handle `setGroupBy`: delete old view, create new `view` with updated `group_by`, post `rowCount`
  - Handle `setSort`: rebuild view with updated `sort`

**AC:** `getRows` response contains correct rows for the requested range; `rowCount` matches `view.num_rows()`; grouping changes produce correct aggregate rows.

**Verification:** Post a manual `getRows` message from browser console; inspect returned Arrow buffer.

---

### T10: Worker — on_update → transaction delta
After each Perspective flush, compute which rows changed and post a transaction to the main thread.

**Deliverables:**
- Add to `dataWorker.ts`:
  - After `table.update()` resolves, use `view.on_update({ delta: true })` callback
  - From the delta, extract changed row indices → fetch those rows via `view.to_json({ start_row, end_row })` for the affected range
  - Post `transaction` message: `{ adds, updates, removes }`

**AC:** Transaction message contains only rows that actually changed; unchanged rows are not included; removes contain ids from the delete flush.

**Verification:** Log transaction sizes; confirm they match the number of rows sent in the update tick.

---

## Phase 4 — Frontend: Flat View

### T11: useDataWorker hook
Lifecycle management for the worker; exposes SSRM datasource and transaction stream to React.

**Deliverables:**
- `packages/frontend/src/hooks/useDataWorker.ts`:
  - Spawns `dataWorker.ts` as a Vite worker (`new Worker(new URL(...), { type: 'module' })`)
  - Sends `connect` message on mount
  - Returns: `{ datasource: IServerSideDatasource; rowCount: number; status: WorkerStatus; setGroupBy; setSort }`
  - SSRM datasource `getRows`: posts `getRows` to worker with a `requestId`; resolves via a pending-request map when `getRowsResponse` arrives
  - Receives `transaction` messages → calls `gridApi.applyServerSideTransaction()` via a ref callback

**AC:** Hook mounts without error; datasource object is stable across re-renders (memoized); worker is terminated on unmount.

**Verification:** React DevTools shows no extra re-renders; worker thread visible in Chrome DevTools > Sources > Threads.

---

### T12: ag-Grid SSRM flat view
Render the blotter with the full column set and SSRM datasource.

**Deliverables:**
- `packages/frontend/src/lib/columnDefs.ts`:
  - `ColDef<Position>[]` for all 9 fields
  - String columns: left-aligned
  - Numeric columns: `valueFormatter` with 2 decimal places; `cellStyle` red for negative pnl
- `packages/frontend/src/components/Blotter.tsx`:
  - `AgGridReact` with `rowModelType="serverSide"`, `cacheBlockSize={200}`, `maxBlocksInCache={5000}`
  - Connects `datasource` from `useDataWorker`
  - Passes `transaction` to `applyServerSideTransaction`

**AC:** Grid renders 1M rows with virtual scrolling; numeric formatting correct; pnl negative = red; updates flash on change.

**Verification:** Open browser; scroll to bottom; row count matches 1M; update flashes visible.

---

### CHECKPOINT A — Flat view end-to-end
**Gate:** All of the following must pass before proceeding to grouped view:
- [ ] Backend seeds and serves 1M-row snapshot without crash
- [ ] Worker loads snapshot; `table.size()` = 1M
- [ ] Grid renders with correct columns and row count
- [ ] 100ms update ticks reach the grid; rows flash on update
- [ ] No main-thread jank (Chrome Performance tab: no long tasks > 50ms during updates)
- [ ] Disconnect backend → grid shows `disconnected` status → reconnect works

---

## Phase 5 — Frontend: Grouped View

### T13: GroupingControls component
4 dropdowns that emit a `string[]` groupBy array.

**Deliverables:**
- `packages/frontend/src/components/GroupingControls.tsx`:
  - 4 `<select>` elements labelled "Group 1" → "Group 4"
  - Options: blank + all string field names (`account`, `strategy`, `symbol`, `side`)
  - A downstream Group N dropdown resets to blank when an upstream group is cleared
  - Emits `onChange(groupBy: string[])` — only non-blank values, in order

**AC:** Selecting Account → Strategy → (blank) → Side emits `["account", "strategy", "side"]`; clearing Group 1 resets Groups 2–4 too.

**Verification:** Storybook or manual test in browser; inspect emitted arrays in console.

---

### T14: Grouped view — View rebuild + SSRM tree
Wire grouping selections to the worker; display aggregate rows in ag-Grid.

**Deliverables:**
- `App.tsx`: pass `groupBy` state from `GroupingControls` to `useDataWorker.setGroupBy()`
- Worker `setGroupBy` handler already implemented in T9
- `Blotter.tsx`: when `groupBy.length > 0`, switch ag-Grid to grouped SSRM mode:
  - `serverSideInitialRowCount` set from `rowCount`
  - Group rows use ag-Grid SSRM lazy child loading (expand on click → `getRows` for children)
  - Numeric columns show summed values from Perspective View

**AC:** Selecting Account groups rows by account; numeric columns show sums; expanding an account shows strategy sub-rows; totals at each level match leaf-row sums.

**Verification:** Pick two accounts; sum their pnl manually from flat view; confirm grouped total matches.

---

### CHECKPOINT B — Grouped view end-to-end
**Gate:**
- [ ] 4-level grouping renders correctly (account → strategy → symbol → side)
- [ ] Numeric totals at each group level are mathematically correct (spot-check 3 groups)
- [ ] Changing grouping rebuilds view and refreshes grid without crash
- [ ] Real-time updates propagate correctly in grouped mode (group totals update)
- [ ] Clearing all groups returns to flat view

---

## Phase 6 — Polish

### T15: Sort passthrough to Perspective
Wire ag-Grid column sort events to worker `setSort`.

**Deliverables:**
- `Blotter.tsx`: `onSortChanged` → extract `sortModel` from ag-Grid API → call `useDataWorker.setSort()`
- Worker `setSort` handler already in T9: rebuilds View with `sort` config
- ag-Grid sort arrows show correct state

**AC:** Clicking pnl column sorts descending in Perspective; grid re-fetches and displays sorted rows.

**Verification:** Sort by pnl descending; first rows should have largest pnl values.

---

### T16: Column visibility + resize
Standard ag-Grid column features — no Perspective changes needed.

**Deliverables:**
- `Blotter.tsx`: `sideBar={{ toolPanels: ['columns'] }}` — column visibility panel
- All columns `resizable: true` in column defs
- Column state (width, visibility) saved to `sessionStorage` on `onColumnStateChanged`; restored on mount

**AC:** Hiding a column via sidebar persists after page refresh (within session); column widths persist.

**Verification:** Hide `avg_price`; refresh page; column remains hidden.

---

### T17: Backpressure indicator
Show "Catching up…" banner when worker is behind.

**Deliverables:**
- `App.tsx`: read `status` from `useDataWorker`; render a dismissible banner when `status === "catchingUp"`
- Banner text: "Processing high update volume…"; disappears when status returns to `"live"`

**AC:** If updates are artificially slowed (mock a slow flush), banner appears and disappears correctly.

**Verification:** Temporarily add a 150ms sleep to the worker flush; confirm banner appears.

---

### CHECKPOINT C — Done
**Gate:**
- [ ] Sort works in both flat and grouped views
- [ ] Column visibility and resize persist within session
- [ ] Backpressure banner appears/disappears correctly
- [ ] No TypeScript errors (`pnpm -r tsc --noEmit`)
- [ ] No console errors or warnings in browser during normal operation

---

## Risk Register

| Risk | Mitigation |
|---|---|
| `view.on_update` delta API differs from expectation | Prototype T10 early; fall back to full `getRows` refresh for affected rows if delta is unavailable |
| ag-Grid SSRM grouped lazy-load API complexity | Spike T14 against ag-Grid docs before T13 is merged |
| Perspective `to_arrow` + ag-Grid row parsing | Confirm Arrow deserialization in T9 before T12 builds on it |
| 1M-row seed time too slow on dev machine | Cap seed at 100k for dev; env var `POSITION_COUNT` |
