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
  "@/state/saves": `const w = globalThis.__w; export const loadSave = async () => { w.took = (w.took ?? 0) + 1; return { state: w.save, town: undefined }; }, hasCuts = () => false, peekSave = async () => ({}), listSaves = async () => w.list ?? [],
    saveRecord = async (slot) => w.list?.find((m) => m.slot === slot) ?? ({ slot, town: { v: 40, island: "somewhere", seed: 7, size: "town", dev: "village", plan: 24, streets: "natural", cuts: false } }), saveGame = async (slot, s) => { w.kept = s; return { syncMs: 1 }; }, deleteSave = async () => {}, keepTownBeside = async () => {};`,
  "@/state/nativeLoad": `export const prepareResume = async (state) => ({ ok: true, state }), saveResuming = () => false;`,
};
const code = (await build({ stdin: { contents: `export { useStore, bootMenu } from "@/state/store"; export { addLines, monthLines } from "@/state/monthNews"; export { newsWaiting } from "@/state/newsAway";`, resolveDir: ".", loader: "ts" },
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
const { useStore, bootMenu, addLines, monthLines, newsWaiting } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const game = (month) => ({ v: 40, seed: 5, month, cash: 1e6, citySeed: 7, cityIsland: "somewhere", citySize: "town", cityDev: "village", cityPlan: 24, cityStreets: "natural",
  holdings: {}, listings: [], lois: [], news: [], exits: [], econ: {}, developments: {}, rivals: [], talks: {} });
w.save = game(12);
useStore.setState({ phase: "playing", parcels: {}, bbls: [], game: game(300) });
const fresh = useStore.getState();
// NEWS PUT AWAY LEAVES THE GAME AS IT WAS: another one would cost the months played ahead (src/state/newsAway.ts). A save goes without it.
{
  const { dismissAlert, passAlerts, saveTo } = fresh, alert = (id, kind = "tenant") => ({ id, q: 300, kind, tone: "bad", title: `news ${id}`, body: "" });
  const g = { ...game(300), alerts: [alert(4), alert(5), alert(6, "bank"), alert(7)] }, left = () => newsWaiting(g, useStore.getState().newsAway).map((a) => a.id);
  useStore.setState({ game: g });
  dismissAlert();
  assert.deepEqual(left(), [5, 6, 7], "OK puts away the card on screen, the oldest");
  passAlerts((a) => a.kind !== "bank");
  assert.deepEqual(left(), [5, 7]);
  assert.equal(useStore.getState().toast.text, "news 6");
  assert.ok(useStore.getState().game === g, "the game is the one the engine plays on from");
  await saveTo("mine");
  assert.deepEqual(w.kept.alerts.map((a) => a.id), [5, 7], "a card read does not come back with a load");
  assert.equal(g.alerts.length, 4);
}
// twenty years on, everything a game puts up is up
useStore.setState({
  selectedBBL: "1", page: "debt", navBack: [{ page: "deals", bbl: "1" }], fileFrom: "deals", prevForDigest: game(299), docketSnooze: { a: 310 }, cardSeen: ["a"], newsAway: [1], loiFocusId: 4, autoplay: 1,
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
assert.equal(w.took, 1, "the save is read once");
assert.ok(now.toast.alone, "the lines still up go when the save's own is said");
// THE MENU OFFERS THE LAST GAME, AND A GAME OF ANOTHER TOWN IS SENT FOR, WITH NO SAVE READ (a long game's is 60 MB)
const town = { v: 40, island: "somewhere", seed: 9, size: "giant", dev: "metropolis", plan: 24, parks: "medium", streets: "natural" };
w.list = [{ slot: "old", month: 3, cash: 5, savedAt: 1, seed: 5, town }, { slot: "auto", month: 88, cash: 7e6, savedAt: 9, seed: 5, town }, { slot: "lost", month: 90, cash: 1, savedAt: 10, seed: 6, over: true, town }];
w.took = 0;
await bootMenu();
const r = useStore.getState().resume;
assert.deepEqual([useStore.getState().phase, r.slot, r.month, r.cash, r.seed, r.size, r.dev, r.savedAt], ["menu", "auto", 88, 7e6, 9, "giant", "metropolis", 9]);
useStore.setState({ phase: "playing", game: game(300) });
await useStore.getState().loadFrom("old");
assert.ok(w.reloaded, "another town's save is opened by a page of its own");
assert.equal(w.took, 0, "a save was read to be offered, or sent for");
console.log("load-over: OK, a save opened over a game of the same town starts with nothing of it on screen");
process.exit(0);
