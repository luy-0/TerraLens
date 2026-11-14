import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

const tileProxy = {
  "/map-tiles": {
    target: "http://127.0.0.1:3650",
    changeOrigin: true,
    rewrite: (url: string) => url.replace(/^\/map-tiles/, "/api/tiles/china-2020"),
  },
};

export default defineConfig({
  base: "./",
  worker: { format: "es" },
  server: { host: "0.0.0.0", port: 5173, proxy: tileProxy },
  preview: { host: "0.0.0.0", port: 4173, proxy: tileProxy },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
