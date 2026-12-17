import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The reading part of the public documentation site. Relative addresses, so it works in any folder of any web server.
export default defineConfig({
  plugins: [react()],
  base: "./",
  publicDir: false,
  build: { outDir: "dist-docs", rollupOptions: { input: "docs.html" }, chunkSizeWarningLimit: 1500 },
});
