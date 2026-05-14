import { createRoot } from "react-dom/client";
import App from "./App";

// StrictMode intentionally omitted: Perspective's WASM worker does not
// survive the double-mount cycle React uses in dev mode.
createRoot(document.getElementById("root")!).render(<App />);
