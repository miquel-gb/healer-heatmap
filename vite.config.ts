import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The web app lives in src/web and is built to dist/, which Cloudflare Pages serves
// next to functions/. `pnpm dev:web` proxies /api to a running `wrangler pages dev` (port 8788).
export default defineConfig({
  root: "src/web",
  plugins: [react()],
  build: { outDir: "../../dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { proxy: { "/api": "http://localhost:8788" } },
});
