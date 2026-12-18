import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // the app imports the engine's calls as @/iface/gen/<m> (Rust-only wrappers, tools/rs-iface-gen.mjs)
  plugins: [react()],
  // public/ holds only the typed Rust engine the page fetches under ?engine=rs (pnpm engine:rs --typed-web), a dev
  // build of 13 MB that no shipped build carries (phase 4's switch-on; RUST_PORT_PLAN.md)
  build: { copyPublicDir: false },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
