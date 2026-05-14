# Task List

## Phase 1 — Foundation
- [x] T1: Monorepo scaffold (pnpm workspaces, Vite, tsconfigs)
- [x] T2: Types + Zod schemas (Position, WsMessage)

## Phase 2 — Backend
- [x] T3: Mock data generator (seed 1M positions, tick generator)
- [x] T4: WebSocket server (chunked snapshot + 100ms update loop)

## Phase 3 — Data Pipeline Worker
- [x] T5: Worker postMessage protocol (typed inbound/outbound messages)
- [x] T6: Worker — WebSocket connection + Zod parsing + reconnect
- [x] T7: Worker — Coalescing accumulator + 100ms flush loop + backpressure
- [x] T8: Worker — Perspective Table init + snapshot ingestion
- [x] T9: Worker — Perspective View + getRows (Arrow) + setGroupBy + setSort
- [x] T10: Worker — on_update delta → transaction messages

## Phase 4 — Frontend: Flat View
- [x] T11: useDataWorker hook (worker lifecycle, SSRM datasource, transaction bridge)
- [x] T12: ag-Grid SSRM flat view (column defs, formatters, update flashes)
- [ ] ✦ CHECKPOINT A: flat view end-to-end working

## Phase 5 — Frontend: Grouped View
- [x] T13: GroupingControls (4 dropdowns → groupBy string[])
- [ ] T14: Grouped view (View rebuild + SSRM tree + lazy child loading)
- [ ] ✦ CHECKPOINT B: grouped view end-to-end working

## Phase 6 — Polish
- [ ] T15: Sort passthrough (ag-Grid sort → Perspective View sort)
- [ ] T16: Column visibility + resize + session persistence
- [ ] T17: Backpressure indicator ("Catching up…" banner)
- [ ] ✦ CHECKPOINT C: done
