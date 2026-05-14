import { useState, useEffect } from "react";
import { Blotter } from "./components/Blotter";
import { GroupingControls } from "./components/GroupingControls";
import { useDataWorker } from "./hooks/useDataWorker";

const WS_URL = "ws://localhost:4000";

export default function App() {
  const [groupBy, setGroupByState] = useState<string[]>([]);
  const worker = useDataWorker(WS_URL);
  const { status, rowCount, setGroupBy } = worker;

  useEffect(() => {
    setGroupBy(groupBy);
  }, [groupBy, setGroupBy]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 12px", background: "#1a1a2e", color: "#fff" }}>
        <span style={{ fontWeight: 600, fontSize: 14 }}>Positions Blotter</span>
        <span style={{ fontSize: 12, opacity: 0.7 }}>
          {rowCount.toLocaleString()} rows · {status}
        </span>
      </div>

      {status === "catchingUp" && (
        <div style={{ background: "#fff3cd", color: "#856404", padding: "4px 12px", fontSize: 12 }}>
          Processing high update volume…
        </div>
      )}

      <GroupingControls groupBy={groupBy} onChange={setGroupByState} />

      <div style={{ flex: 1, overflow: "hidden" }}>
        <Blotter worker={worker} />
      </div>
    </div>
  );
}
