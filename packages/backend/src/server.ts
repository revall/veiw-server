import { WebSocketServer, WebSocket } from "ws";
import { seedPositions, generateTick } from "./mockData.js";
import type { Position, WsMessage } from "./types.js";

const PORT = 4000;
const TICK_INTERVAL_MS = 100;
const MAX_UPDATES_PER_TICK = 3_000;
const SNAPSHOT_CHUNK_SIZE = 50_000;
const POSITION_COUNT = parseInt(process.env["POSITION_COUNT"] ?? "100000", 10);

console.log(`Seeding ${POSITION_COUNT.toLocaleString()} positions…`);
const positions = seedPositions(POSITION_COUNT);
const positionById = new Map(positions.map((p, i) => [p.id, i]));
console.log("Seed complete.");

const wss = new WebSocketServer({ port: PORT });

function send(ws: WebSocket, msg: WsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

async function sendSnapshot(ws: WebSocket, allPositions: Position[]): Promise<void> {
  for (let i = 0; i < allPositions.length; i += SNAPSHOT_CHUNK_SIZE) {
    const chunk = allPositions.slice(i, i + SNAPSHOT_CHUNK_SIZE);
    send(ws, { type: "snapshot", positions: chunk });
    await new Promise((r) => setImmediate(r));
  }
}

wss.on("connection", (ws) => {
  console.log("Client connected");

  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let alive = true;

  sendSnapshot(ws, positions).then(() => {
    if (!alive) return;
    tickTimer = setInterval(() => {
      const updates = generateTick(positions, MAX_UPDATES_PER_TICK);
      for (const u of updates) {
        const idx = positionById.get(u.id);
        if (idx !== undefined) positions[idx] = u;
      }
      send(ws, { type: "update", positions: updates });

      const deleteCount = Math.floor(Math.random() * 5);
      if (deleteCount > 0) {
        const ids = updates.slice(0, deleteCount).map((p) => p.id);
        send(ws, { type: "delete", ids });
      }
    }, TICK_INTERVAL_MS);
  });

  ws.on("close", () => {
    alive = false;
    if (tickTimer) clearInterval(tickTimer);
    console.log("Client disconnected");
  });
});

console.log(`WS server listening on ws://localhost:${PORT}`);
