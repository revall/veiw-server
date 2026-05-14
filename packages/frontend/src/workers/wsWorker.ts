/// <reference lib="webworker" />
import type { WsMessage, Position } from "../types";

declare const self: DedicatedWorkerGlobalScope;

// ---------------------------------------------------------------------------
// Protocol: main → worker
// ---------------------------------------------------------------------------
export type WsWorkerInbound =
  | { type: "connect"; url: string };

// Protocol: worker → main
export type WsWorkerOutbound =
  | { type: "status"; state: "loading" | "live" | "catchingUp" | "disconnected" }
  | { type: "batch"; upserts: Position[]; deletes: string[] };

function post(msg: WsWorkerOutbound): void {
  self.postMessage(msg);
}

// ---------------------------------------------------------------------------
// Coalescing accumulator
// ---------------------------------------------------------------------------
const upsertMap = new Map<string, Position>();
const deleteSet = new Set<string>();
let flushPending = false;
let snapshotComplete = false;

async function flush(sendBatch: (upserts: Position[], deletes: string[]) => Promise<void>): Promise<void> {
  if (flushPending) {
    post({ type: "status", state: "catchingUp" });
    return;
  }

  const upserts = [...upsertMap.values()];
  const deletes = [...deleteSet];
  upsertMap.clear();
  deleteSet.clear();

  if (upserts.length === 0 && deletes.length === 0) return;

  flushPending = true;
  try {
    await sendBatch(upserts, deletes);
  } finally {
    flushPending = false;
  }
}

// ---------------------------------------------------------------------------
// WebSocket
// ---------------------------------------------------------------------------
let ws: WebSocket | null = null;
let reconnectDelay = 1000;
let wsUrl = "";
let sendBatchFn: ((upserts: Position[], deletes: string[]) => Promise<void>) | null = null;

function connect(url: string): void {
  wsUrl = url;
  post({ type: "status", state: "loading" });
  snapshotComplete = false;

  ws = new WebSocket(url);

  ws.onopen = () => { reconnectDelay = 1000; };

  ws.onmessage = (event: MessageEvent) => {
    let parsed: WsMessage;
    try {
      parsed = JSON.parse(event.data as string) as WsMessage;
    } catch {
      return;
    }

    if (parsed.type === "snapshot") {
      // Snapshot bypasses coalescing — send directly
      post({ type: "batch", upserts: parsed.positions, deletes: [] });
    } else if (parsed.type === "update") {
      if (!snapshotComplete) {
        snapshotComplete = true;
        post({ type: "status", state: "live" });
      }
      for (const p of parsed.positions) {
        upsertMap.set(p.id, p);
        deleteSet.delete(p.id);
      }
    } else if (parsed.type === "delete") {
      for (const id of parsed.ids) {
        deleteSet.add(id);
        upsertMap.delete(id);
      }
    }
  };

  ws.onclose = () => {
    post({ type: "status", state: "disconnected" });
    setTimeout(() => connect(wsUrl), reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 30_000);
  };

  ws.onerror = () => ws?.close();
}

// 50ms flush loop — drain accumulator
sendBatchFn = async (upserts: Position[], deletes: string[]) => {
  post({ type: "batch", upserts, deletes });
};

setInterval(() => {
  if (sendBatchFn) flush(sendBatchFn);
}, 50);

// ---------------------------------------------------------------------------
// Message handler
// ---------------------------------------------------------------------------
self.onmessage = (event: MessageEvent<WsWorkerInbound>) => {
  const msg = event.data;
  if (msg.type === "connect") connect(msg.url);
};
