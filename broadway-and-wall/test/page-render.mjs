// THE REAL SCREENS, DRAWN OVER A REAL GAME: a test hands over the source of a small React program (`entry`), which may
// import any panel by its `@/` path and the game from "game". Two copies of the Rust engine answer it, each with its own
// memory: one plays the game (test/rs-engine.mjs, by the names every harness uses), the other answers what the screens
// ask through src/iface, as it does in the app.
//
//   import { E, show } from "game";   E: the engine that plays; show(g, parcels, adjacency): puts a game on the screens
//
// react-dom/server answers useSyncExternalStore with the store's first state (no game), so it is handed the live one.
import { build } from "esbuild";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { rsEngine, typedDir } from "./rs-engine.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), APP = join(HERE, "..");

const GAME = `
import { useStore } from "@/state/store";
import { install, ifaceState, replacer } from "@/iface/runtime";
let town = { parcels: {}, adjacency: null };
// the screens' engine answers on the town and the state of the game last played
const plays = {
  newGame: (s, a) => { town = { parcels: a[1], adjacency: null }; return s; },
  executePurchase: (r) => r.s,
};
for (const k of ["firstListings", "advanceMonth", "advanceQuarter"]) plays[k] = (s) => s;
export const E = new Proxy(globalThis.__play.E, { get: (t, k) => !(k in plays) ? t[k] : (...a) => {
  const r = t[k](...a), s = plays[k](r, a);
  if (s) ifaceState(s);
  return r;
} });
install(globalThis.__play.screens, { parcels: () => town.parcels, adjacency: () => town.adjacency, cuts: () => 0 });
export function show(game, parcels, adjacency = town.adjacency, more = {}) {
  town = { parcels, adjacency };
  // a state the engine cannot read (a hand-made row with a field missing) would answer every question with nothing
  const r = globalThis.__play.screens.state_hold(JSON.stringify(game, replacer));
  if (r) throw Error("the screens' engine cannot read this state: " + r);
  ifaceState(null); ifaceState(game);
  useStore.setState({ game, parcels, bbls: Object.keys(parcels), ...more });
}`;

/** Bundle `entry` and run it here. It says PASS or FAIL itself and ends with process.exit. */
export async function runPage(name, entry) {
  const typed = typedDir(), dir = join(HERE, `.${name}.page`), file = join(dir, "page.mjs");
  const none = { workers: "export default class {}", map: "module.exports = {}" };
  const { outputFiles } = await build({
    stdin: { contents: entry, resolveDir: APP, loader: "tsx" }, alias: { "@": join(APP, "src") },
    bundle: true, write: false, format: "esm", platform: "node", jsx: "automatic", logLevel: "error",
    // RealCity.ts names two of its street props twice, which is a warning and not this test's business
    logOverride: { "duplicate-case": "silent" },
    loader: { ".css": "empty" }, external: ["react", "react-dom", "zustand"], define: { "import.meta.env": "{}" },
    banner: { js: `globalThis.window ??= globalThis; globalThis.location ??= { search: "", href: "http://x/", hash: "" };
      globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
      globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
      globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      globalThis.document ??= { addEventListener() {}, removeEventListener() {}, documentElement: { getAttribute: () => null } };` },
    plugins: [{ name: "game", setup(b) {
      b.onResolve({ filter: /^game$/ }, () => ({ path: "game", namespace: "game" }));
      b.onLoad({ filter: /.*/, namespace: "game" }, () => ({ contents: GAME, resolveDir: APP, loader: "js" }));
      b.onResolve({ filter: /\?worker/ }, () => ({ path: "workers", namespace: "none" }));
      b.onResolve({ filter: /^(maplibre-gl|pmtiles)/ }, () => ({ path: "map", namespace: "none" }));
      b.onLoad({ filter: /.*/, namespace: "none" }, (a) => ({ contents: none[a.path] }));
    } }],
  });
  // (react is found from the bundle's own folder, so it is written inside the repository and taken away again)
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
  writeFileSync(file, outputFiles[0].contents);
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  // (before the page is read, so a panel that imports the hook by name has this one)
  const React = createRequire(import.meta.url)("react"), live = React.useSyncExternalStore;
  React.useSyncExternalStore = (sub, get) => live(sub, get, get);
  globalThis.__play = { E: await rsEngine(typed, { copy: true }), screens: createRequire(import.meta.url)(join(typed, "engine_rs.js")) };
  await import(pathToFileURL(file).href);
}
