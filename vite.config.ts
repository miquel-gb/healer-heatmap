import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The web app lives in src/web and is built to dist/, which Cloudflare Pages serves
// next to functions/. `pnpm dev:web` proxies /api to a running `wrangler pages dev` (port 8788).
export default defineConfig({
  root: "src/web",
  plugins: [react()],
  build: {
    outDir: "../../dist",
    emptyOutDir: true,
    // ECharts (~560 kB) is its own lazy chunk
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Long-lived vendor chunks (cached across app releases); ECharts only loads with the first boss view
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return undefined;
          if (/[\/](echarts|zrender)[\/]/.test(id)) return "echarts";
          if (/[\/]@mantine[\/]/.test(id)) return "mantine";
          if (/[\/](react|react-dom|scheduler)[\/]/.test(id)) return "react";
          return "vendor";
        },
      },
    },
  },
  server: { proxy: { "/api": "http://localhost:8788" } },
});
