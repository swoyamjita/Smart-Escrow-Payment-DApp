import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Port 3000 matches the backend's default CORS_ORIGINS and SIWE_DOMAIN.
export default defineConfig({
  plugins: [react()],
  server: { port: 3000, strictPort: true },
  preview: { port: 3000, strictPort: true },
  build: {
    rollupOptions: {
      output: {
        // Separate long-lived vendor chunks so app updates don't invalidate the wallet libraries in users' caches.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/[\/](viem|ox|abitype|@noble|@scure)[\/]/.test(id)) return "viem";
          if (/[\/](wagmi|@wagmi|@tanstack)[\/]/.test(id)) return "wagmi";
          if (/[\/](react|react-dom|react-router|react-router-dom|scheduler)[\/]/.test(id)) return "react";
        },
      },
    },
  },
  test: { environment: "node" },
});
