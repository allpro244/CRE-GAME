// The months the second engine thread plays ahead, through the page's own code (state/simClient.ts) on two real engines:
// Month clicks at any pace, Year clicks and decisions in between, every state the same to the byte as the month played
// on its own. Run with node test/month-chain.mjs [seed].
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { join } from "node:path";
import { typedDir } from "./rs-engine.mjs";

const bundle = await build({
  stdin: { contents: 'export * from "@/state/simClient"; export {nativeHeld, nativeLaneTown, nativeRestoreCuts} from "@/state/nativeMonth"; export {sendState, nativeStateText, decodeNativeState} from "@/iface/runtime";', resolveDir: process.cwd() },
  alias: { "@": "./src" }, platform: "node", format: "esm", bundle: true, write: false,
  plugins: [{ name: "engine", setup(b) { b.onLoad({ filter: /godot.engineClient\.ts$/ }, () => ({ contents: "export const nativeEngine = globalThis.testEngine, engineLog = () => {};" })); } }],
});
let seed = Number(process.argv[2] ?? 1);
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647, sleep = ms => new Promise(r => setTimeout(r, ms));
const require = createRequire(import.meta.url), file = join(typedDir(), "engine_rs.js");
const engine = () => { delete require.cache[require.resolve(file)]; return require(file); };
const lanes = [0, 1, 2].map(() => ({ E: engine(), runs: 0, tail: Promise.resolve() })), alone = engine();
const waiting = new Map();
let dropped = 0, asked = 0, most = 0;
const run = (lane, name, a, b, n, read) => {
  const { E } = lanes[lane];
  if (name === "month_run_held") {
    const { guess } = JSON.parse(a);
    assert.equal(guess !== undefined, lane === 1);
    if (lane) { assert.ok(guess > asked); asked = guess; }
    if (lane && guess <= dropped) { E.state_release(); return "error: dropped"; }
    lanes[lane].runs++;
    return E.month_run_held(a, 0);
  }
  const leave = (over) => { if (over === null) waiting.clear(); else waiting.delete(over); waiting.set(a, E.state_held()); most = Math.max(most, waiting.size); return ""; };
  if (name === "state_lend") return leave(b[0] === "+" ? b.slice(1) : null);
  if (name === "state_held" && b) { assert.equal(lane, 2); return waiting.get(b) ?? "error: no such state passed"; }
  if (name === "state_drop") { E.state_release(); return ""; }
  if (name === "pc_free_mb") return "";
  if (name === "state_take") {
    const text = waiting.get(a);
    if (!text) return "error: no such state passed";
    waiting.delete(a);
    return E.state_hold(text);
  }
  if (name === "creation_json") return E.creation_json(...a.split("\u0001"), b);
  if (name === "state_hold" && lane) texts++;
  return name === "iface_call" ? E.iface_call(a, b, read) : E[name](a, n);
};
let texts = 0;
globalThis.testEngine = {
  ready: () => true,
  // each lane plays its calls in turn, and a drop goes past the queue, as in engine-gd
  call(name, a = "", b = "", n = 0, read = false, lane = 0) {
    if (name === "month_drop") { dropped = Math.max(dropped, Number(a)); return Promise.resolve(""); }
    const said = lanes[lane].tail.then(async () => { await sleep(name === "month_run_held" ? rand() * 60 : rand() * 3); return run(lane, name, a, b, n, read); });
    lanes[lane].tail = said.catch(() => {});
    return said;
  },
};
const { primeAhead, dropNativeGuess, monthOffThread, spanOffThread, nativeHeld, nativeLaneTown, nativeRestoreCuts, sendState, nativeStateText, decodeNativeState } =
  await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));

// (a decision goes to the engine as what changed, or as the page's whole text, which writes 186.0 as 186)
const same = (a, b) => a === b || JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
const load = name => gunzipSync(readFileSync("engine-rs/regress/" + name)).toString();
const parcels = JSON.parse(load("town0.parcels-6a0d2a4c.json.gz")), bbls = Object.keys(parcels), adjacency = JSON.parse(load("town0.adjacency.json.gz"));
const lane0 = (c, a, b, n, read) => testEngine.call(c, a, b, n, read);
/** `state`'s text `cap` months on, played by an engine that plays nothing else; it stops as a Year click does. */
function played(state, cap, year) {
  alone.parcels_load(JSON.stringify(parcels));
  alone.adjacency_load(JSON.stringify(adjacency));
  assert.equal(alone.state_hold(nativeStateText(state)), "");
  const read = (name, ...args) => alone.iface_call(name, JSON.stringify(args), true).split("\x01")[1];
  const rule = year ? JSON.parse(read("stopRuleData", [])) : null;
  for (let i = 1; ; i++) {
    assert.equal(JSON.parse(alone.month_run_held('{"prologue":true}', 0)).at, null);
    if (i === cap || (year && read("stopAt", rule) !== "null")) return [alone.state_held(), i];
  }
}
let game = decodeNativeState(load("conserve-550991-m060.state.json.gz")), busy = false, timer, clicks = 0;
// (as state/store.ts: whatever is played ahead is dropped but where it goes on from the state on screen, and lane 0
// takes that state for the screens' reads)
async function show(next) {
  game = next;
  dropNativeGuess(game, parcels);
  clearTimeout(timer);
  timer = setTimeout(() => { if (!busy) primeAhead(game, parcels, adjacency, []); }, 100);
  await nativeLaneTown(parcels, adjacency, game.cutOrder?.length ?? 0, lane0);
  if (nativeHeld.get() !== next) {
    const was = nativeHeld.get();
    assert.equal(await sendState(next, lane0, was), "");
    nativeHeld.set(next);
  }
}
const click = async () => {
  const [want] = played(game, 1);
  busy = true;
  const next = await monthOffThread(game, parcels, bbls, adjacency, f => f());
  busy = false;
  assert.ok(same(nativeStateText(next), want), `month ${game.month} -> ${next.month}: another state`);
  clicks++;
  await show(next);
};
await show(game);
// a run of clicks, as fast as they come: the second thread plays every month but none twice, and the first none
while (!lanes[1].runs) await sleep(5);
lanes[1].runs = 0;
for (let i = 0; i < 5; i++) await click();
assert.deepEqual([lanes[0].runs, lanes[1].runs <= 7, texts], [0, true, 0], "each month is played once, on lane 1, from the state it holds");
console.log("Five clicks in a run:", lanes[1].runs, "months played, all ahead");
// any order of clicks, waits, years and decisions
for (let i = 0; i < 26; i++) {
  const what = rand();
  if (what < 0.3) await sleep(rand() * 1500);
  else if (what < 0.75) await click();
  else if (what < 0.85) {
    const [want, months] = played(game, 3, true);
    busy = true;
    const r = await spanOffThread(game, parcels, bbls, adjacency, 3, []);
    busy = false;
    assert.equal(r.months, months);
    assert.ok(same(nativeStateText(r.s), want), `a turn from month ${game.month}: another state`);
    await show(r.s);
  } else if (what < 0.95) await show({ ...game, cash: game.cash + 1 });
}
assert.ok(most <= 13, "a turn's months and the one on screen wait at most");
// a month that cuts a lot: the page's table takes the new lot, and so does the save opened again on the town as it was
{
  const town = JSON.parse(load("town0.parcels-6a0d2a4c.json.gz")), held = new Set([...game.listings.map(l => l.bbl), ...Object.keys(game.cityLoans ?? {}), ...Object.keys(game.developments)]);
  const firm = game.rivals.find(r => r.bbls.some(b => town[b] && !held.has(b))), parent = firm.bbls.find(b => town[b] && !held.has(b)), p = town[parent];
  const piece = bbl => ({ bbl, a: p.lotArea / 2, f: p.lotFront / 2, d: p.lotDepth, c: p.centroid });
  await show({ ...game, splits: [{ id: 1, parent, cuts: [[[0, 0], [0, 1]]], pieces: [piece(parent), piece(`${parent}-b`)], kind: "minor", filedM: game.month, doneM: game.month, cost: 0, odds: 1, by: firm.id }] });
  await click();
  assert.deepEqual([game.cutOrder, parcels[`${parent}-b`]?.lotArea, parcels[parent].lotArea, bbls.at(-1)], [["s:1"], p.lotArea / 2, p.lotArea / 2, `${parent}-b`]);
  const lots = Object.keys(town);
  assert.deepEqual([await nativeRestoreCuts(game, town, lots, lane0), lots.at(-1), town[parent]], [[`${parent}-b`], `${parent}-b`, parcels[parent]]);
  console.log("A month that cuts a lot, and its save opened again: the page has both lots");
}
clearTimeout(timer);
dropNativeGuess();
console.log(`${clicks} clicks, years and decisions in any order: the same bytes; months played on lane 0: ${lanes[0].runs}, on lane 1: ${lanes[1].runs}, states sent to lane 1 as text: ${texts}`);
