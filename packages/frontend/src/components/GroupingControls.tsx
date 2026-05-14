import { useCallback } from "react";

const GROUP_FIELDS = ["account", "strategy", "symbol", "side"];

interface GroupingControlsProps {
  groupBy: string[];
  onChange: (groupBy: string[]) => void;
}

export function GroupingControls({ groupBy, onChange }: GroupingControlsProps) {
  const handleChange = useCallback(
    (levelIndex: number, value: string) => {
      const next = [...groupBy];
      next[levelIndex] = value;
      // Clear all levels after a blank selection
      const firstBlank = next.findIndex((v) => v === "");
      const trimmed = firstBlank === -1 ? next : next.slice(0, firstBlank);
      onChange(trimmed);
    },
    [groupBy, onChange]
  );

  return (
    <div style={{ display: "flex", gap: 8, padding: "8px 12px", background: "#f5f5f5", borderBottom: "1px solid #ddd" }}>
      {[0, 1, 2, 3].map((i) => (
        <label key={i} style={{ display: "flex", flexDirection: "column", fontSize: 11, gap: 2 }}>
          <span style={{ color: "#666" }}>Group {i + 1}</span>
          <select
            value={groupBy[i] ?? ""}
            onChange={(e) => handleChange(i, e.target.value)}
            disabled={i > 0 && !groupBy[i - 1]}
          >
            <option value="">—</option>
            {GROUP_FIELDS.map((f) => (
              <option key={f} value={f}>
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
