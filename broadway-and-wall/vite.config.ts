import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { existsSync } from "fs";

/**
 * THE INTERFACE SWITCH'S IMPORTS (RUST_PORT_PLAN.md, the interface switch): a module outside src/engine that imports
 * `@/engine/<m>` (or `../engine/<m>`) gets src/iface/gen/<m>.ts where one exists, the engine module whole with the
 * functions Rust answers wrapped (tools/rs-iface-gen.mjs). Off (`?iface=ts`, the default) a wrapper is the engine's
 * own function. src/engine, src/engine-rs and src/iface itself import the engine as it is; so do tsc and Node.
 */
function ifaceSwitch(): Plugin {
  const src = path.resolve(__dirname, "src") + path.sep;
  const engine = src + "engine" + path.sep;
  const own = ["engine", "engine-rs", "iface"].map((d) => src + d + path.sep);
  return {
    name: "iface-switch",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer) return null;
      const from = path.resolve(importer.split("?")[0]);
      if (!from.startsWith(src) || own.some((d) => from.startsWith(d))) return null;
      // Vite's `@` alias has already made `@/engine/<m>` absolute by the time a plugin sees it
      const abs = source.startsWith("@/engine/") ? src + source.slice(2) : path.isAbsolute(source) ? source
        : source.startsWith(".") ? path.resolve(path.dirname(from), source) : null;
      if (!abs || !abs.startsWith(engine)) return null;
      const gen = path.join(src, "iface", "gen", abs.slice(engine.length).replace(/\.tsx?$/, "") + ".ts");
      return existsSync(gen) ? gen : null;
    },
  };
}

export default defineConfig({
  plugins: [ifaceSwitch(), react()],
  // public/ holds only the typed Rust engine the page fetches under ?engine=rs (pnpm engine:rs --typed-web), a dev
  // build of 13 MB that no shipped build carries (phase 4's switch-on; RUST_PORT_PLAN.md)
  build: { copyPublicDir: false },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
