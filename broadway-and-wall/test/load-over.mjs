// A SAVE OPENED OVER ANOTHER GAME OF THE SAME TOWN BRINGS NOTHING OF IT ALONG. The page is not loaded again then
// (src/state/store.ts loadFrom), so what the game left had told and shown stayed on screen: its milestone, its year's
// review, the place Back went to. The real store; the disk and the engine are stand-ins.
//
//   node test/load-over.mjs          # ~1 s
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const w = (globalThis.__w = {});
const stub = {
  "@/state/saves": `const w = globalThis.__w; export const loadSave = async () => ({ state: w.save, town: undefined }), loadGame = async () => w.save, listSaves = async () => [], saveGame = async () => ({ syncMs: 1 }), deleteSave = async () => {}, keepTownBeside = async () => {};`,
  "@/state/nativeLoad": `export const prepareResume = async (state) => ({ ok: true, state }), saveResuming = () => false;`,
};
const code = (await build({ stdin: { contents: `export { useStore } from "@/state/store"; export { addLines, monthLines } from "@/state/monthNews";`, resolveDir: ".", loader: "ts" },
  bundle: true, write: false, format: "esm", platform: "node", loader: { ".css": "empty" }, define: { "import.meta.env": "{}" }, logLevel: "error",
  banner: { js: `globalThis.window ??= globalThis; globalThis.location ??= { search: "", href: "http://x/", reload() { globalThis.__w.reloaded = true; } }; globalThis.addEventListener ??= () => {}; globalThis.document ??= { addEventListener() {}, removeEventListener() {}, documentElement: { style: {}, classList: { toggle() {} } } };
    globalThis.localStorage ??= { getItem: () => null, setItem() {} }; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });` },
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^@\/state\/(saves|nativeLoad)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stub[a.path] }));
    b.onResolve({ filter: /^@\/iface\/gen\// }, (a) => ({ path: a.path, namespace: "gen" }));
    b.onLoad({ filter: /.*/, namespace: "gen" }, (a) => ({ loader: "js", contents: [...readFileSync("src/iface/gen/" + a.path.split("/").pop() + ".ts", "utf8").matchAll(/^export const (\w+):/gm)].map(([, n]) => `export const ${n} = () => undefined;`).join("\n") }));
    b.onResolve({ filter: /\?worker/ }, () => ({ path: "worker", namespace: "none" }));
    b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export default class {}" }));
    b.onResolve({ filter: /^maplibre-gl/ }, () => ({ path: "map", namespace: "nomap" }));
    b.onLoad({ filter: /.*/, namespace: "nomap" }, () => ({ contents: "module.exports = {}" }));
    b.onResolve({ filter: /^@\// }, (a) => b.resolve("./src/" + a.path.slice(2), { resolveDir: process.cwd(), kind: a.kind }));
  } }] })).outputFiles[0].text;
const { useStore, addLines, monthLines } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const game = (month) => ({ v: 40, seed: 5, month, cash: 1e6, citySeed: 7, cityIsland: "somewhere", citySize: "town", cityDev: "village", cityPlan: 24, cityStreets: "natural",
  holdings: {}, listings: [], lois: [], news: [], exits: [], econ: {}, developments: {}, rivals: [], talks: {} });
w.save = game(12);
useStore.setState({ phase: "playing", parcels: {}, bbls: [], game: game(300) });
const fresh = useStore.getState();
// twenty years on, everything a game puts up is up
useStore.setState({
  selectedBBL: "1", page: "debt", navBack: [{ page: "deals", bbl: "1" }], fileFrom: "deals", prevForDigest: game(299), docketSnooze: { a: 310 }, cardSeen: ["a"], loiFocusId: 4, autoplay: 1,
  exitCards: [{ i: 0, fund: false }], fundCard: true, deliveryCeremony: { bbl: "1" }, deliveriesWaiting: [{ bbl: "2" }], moneyCards: [{ key: "a" }], monthNotes: [{ key: "a", m: 300 }],
  milestoneFlash: ["Reputation: Established firm"], goalCard: "done", yearReviewY: 24, yearReviewOpen: true,
});
addLines(["$374K capital gains tax paid"]);
await useStore.getState().loadFrom("an earlier save");
const now = useStore.getState();
assert.equal(now.game.month, 12, now.toast?.text);
assert.ok(!w.reloaded);
const left = Object.keys(fresh).filter((k) => typeof fresh[k] !== "function" && !["game", "toast", "autosave"].includes(k) && JSON.stringify(now[k]) !== JSON.stringify(fresh[k]));
assert.deepEqual(left, [], `of the game left, still there: ${left}`);
assert.deepEqual(monthLines(), [], "and nothing of it is still to be said");
assert.ok(now.toast.alone, "the lines still up go when the save's own is said");
console.log("load-over: OK, a save opened over a game of the same town starts with nothing of it on screen");
process.exit(0);
