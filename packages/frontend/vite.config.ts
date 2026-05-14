import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["@finos/perspective"],
  },
  // Serve WASM files as static assets so fetch() can load them
  assetsInclude: ["**/*.wasm"],
  server: {
    port: 5173,
  },
});
