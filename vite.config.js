import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backend = `http://127.0.0.1:${process.env.PORT || 3000}`;

export default defineConfig({
  root: path.resolve(__dirname, "client"),
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: "0.0.0.0",
    strictPort: true,
    allowedHosts: [".trycloudflare.com"],
    proxy: {
      "/socket.io": {
        target: backend,
        ws: true,
      },
      "/health": backend,
      "/api/tts": backend,
    },
  },
  preview: {
    port: 4173,
    host: true,
  },
  build: {
    outDir: path.resolve(__dirname, "client/dist"),
    emptyOutDir: true,
  },
  test: {
    root: path.resolve(__dirname),
    include: ["tests/**/*.{test,spec}.{js,jsx}"],
    environment: "node",
    fileParallelism: false,
  },
});
