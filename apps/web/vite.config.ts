import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // The self-hosted MapTiler Server is reachable only on the Mac. Phones on
  // the LAN must go through this same-origin proxy.
  const mapTilerOrigin = env.MAPTILER_ORIGIN || "http://127.0.0.1:3650";
  const apiOrigin = env.API_PROXY_ORIGIN || "http://127.0.0.1:3000";

  const proxy = {
    "/map-tiles": {
      target: mapTilerOrigin,
      changeOrigin: true,
      rewrite: (url: string) => url.replace(/^\/map-tiles/, "/api/tiles/china-2020"),
    },
    "/api": {
      target: apiOrigin,
      changeOrigin: true,
    },
  };

  return {
    base: "/",
    worker: { format: "es" as const },
    server: { host: "0.0.0.0", port: 5173, proxy },
    preview: { host: "0.0.0.0", port: 4173, proxy },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
