import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // One copy of three.js: the IWER DevUI (headset emulator) would otherwise bundle its own.
  resolve: { dedupe: ["three"] },
  // Set BASE_PATH=/vr-market/ when hosting under a sub-path.
  base: process.env.BASE_PATH ?? "/",
  build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 1500 },
  server: { host: true },
});
