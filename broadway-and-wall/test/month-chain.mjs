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
  stdin: { contents: 'export * from "@/state/simClient"; export {nativeHeld, nativeLaneTown, nativeRestoreCuts, asksOn} from "@/state/nativeMonth"; export {sendState, nativeStateText, decodeNativeState, install, ifaceState} from "@/iface/runtime"; export {resolveRec, inPlace, netWorth, ownedHoldingValue} from "@/iface/gen/value";', resolveDir: process.cwd() },
  alias: { "@": "./src" }, platform: "node", format: "esm", bundle: true, write: false,
  plugins: [{ name: "engine", setup(b) { b.onLoad({ filter: /godot.engineClient\.ts$/ }, () => ({ contents: "export const nativeEngine = globalThis.testEngine, engineLog = () => {};" })); } }],
});
let seed = Number(process.argv[2] ?? 1);
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647, sleep = ms => new Promise(r => setTimeout(r, ms));
const require = createRequire(import.meta.url), file = join(typedDir(), "engine_rs.js");
const engine = () => { delete require.cache[require.resolve(file)]; return require(file); };
const lanes = [0, 1, 2].map(() => ({ E: engine(), runs: 0, tail: Promise.resolve() })), alone = engine();
const waiting = new Map();
let dropped = 0, asked = 0, most = 0, foreseen = 0, own = 0;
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
  if (name === "state_held" && b) { assert.equal(lane, 2); const text = waiting.get(b); return text ? sent(text) : "error: no such state passed"; }
  if (name === "iface_many") {   // (engine-rs lib.rs: the reads of a state that waits, on a copy of it)
    assert.ok(lane === 2 || JSON.parse(waiting.get(b) ?? "{}").cutOrder, "only a month that cut lots is asked on lane 1");
    const text = waiting.get(b);
    if (!text) return "error: no such state passed";
    E.state_hold(text);
    const said = JSON.parse(a).map(([read, args]) => E.iface_call(read, args, true));
    E.state_release();
    foreseen += said.length;
    return said.join("\u0002");
  }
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
const { asksOn, primeAhead, dropNativeGuess, monthOffThread, spanOffThread, nativeHeld, nativeLaneTown, nativeRestoreCuts, sendState, nativeStateText, decodeNativeState, install, ifaceState, resolveRec, inPlace, netWorth, ownedHoldingValue } =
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
/** The state's text as the engine sends it, with where its fields stand (state/mod.rs text_with_cuts). */
const sent = text => {
  let at = 1;
  const s = JSON.parse(text), body = JSON.stringify(s), fields = Object.entries(s).map(([k, v]) => { const from = at; at += JSON.stringify(k).length + JSON.stringify(v).length + 2; return [k, from, at - 1]; });
  return JSON.stringify({ cuts: [], fields }) + "\u0001" + body;
};
let game = decodeNativeState(load("conserve-550991-m060.state.json.gz")), busy = false, timer, clicks = 0;
// (as state/store.ts: whatever is played ahead is dropped but where it goes on from the state on screen, and lane 0
// takes that state for the screens' reads)
async function show(next) {
  game = next;
  ifaceState(game);
  look();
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
/** The screens draw the state: a list of buildings for sale, and the player's own. The page's engine answers what is not known. */
function look() {
  const page = text => { alone.parcels_load(JSON.stringify(parcels)); alone.adjacency_load(JSON.stringify(adjacency)); assert.equal(alone.state_hold(text), ""); };
  const seen = [["netWorth", [], netWorth(game, parcels)]];
  for (const l of game.listings.slice(0, 40)) {
    const rec = resolveRec(parcels, game, l.bbl);
    if (rec) seen.push(["resolveRec", [l.bbl], rec], ["inPlace", [l.bbl, l.ask], inPlace(rec, game, l.bbl, l.ask)]);
  }
  for (const h of Object.values(game.holdings)) seen.push(["ownedHoldingValue", [h.bbl], ownedHoldingValue(game, parcels, h)]);
  // every figure is the one an engine that holds this state and nothing else gives
  page(nativeStateText(game));
  for (const [name, args, got] of seen) assert.deepEqual(JSON.parse(JSON.stringify(got)), JSON.parse(alone.iface_call(name, JSON.stringify(args), true).split("\u0001")[1]), `month ${game.month}: ${name} ${args}`);
}
{
  const E = engine();
  install({ ...E, iface_call: (...x) => { own++; return E.iface_call(...x); } }, { parcels: () => parcels, adjacency: () => adjacency, cuts: () => game.cutOrder?.length ?? 0 });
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
    let [want, months] = played(game, 3, true);
    busy = true;
    const r = await spanOffThread(game, parcels, bbls, adjacency, 3, []);
    busy = false;
    // (money about to be due stops a turn too, state/moneyAhead.ts, which the engine alone is not asked)
    if (r.months < months && r.key) [want, months] = played(game, r.months, false);
    assert.equal(r.months, months, r.reason);
    assert.ok(same(nativeStateText(r.s), want), `a turn from month ${game.month}: another state`);
    await show(r.s);
  } else if (what < 0.95) await show({ ...game, cash: game.cash + 1 });
}
assert.ok(most <= 13, "a turn's months and the one on screen wait at most");
// a month that cuts a lot: the page's table takes the new lot, and so does the save opened again on the town as it was
{
  const town = JSON.parse(load("town0.parcels-6a0d2a4c.json.gz")), held = new Set([...game.listings.map(l => l.bbl), ...Object.keys(game.cityLoans ?? {}), ...Object.keys(game.developments)]);
  const cut = (firm, parent) => {
    const p = town[parent], piece = bbl => ({ bbl, a: p.lotArea / 2, f: p.lotFront / 2, d: p.lotDepth, c: p.centroid });
    return { ...game, splits: [{ id: 1, parent, cuts: [[[0, 0], [0, 1]]], pieces: [piece(parent), piece(`${parent}-b`)], kind: "minor", filedM: game.month, doneM: game.month, cost: 0, odds: 1, by: firm.id }] };
  };
  // (a lot its firm still holds a month on: a cut lapses when the lot is sold. The month this is reached in depends on the threads)
  let parent, next;
  for (const r of game.rivals) for (const b of r.bbls) {
    if (parent || !town[b] || held.has(b)) continue;
    const then = cut(r, b);
    if (JSON.parse(played(then, 1)[0]).rivals.find(x => x.id === r.id)?.bbls.includes(b)) [parent, next] = [b, then];
  }
  const p = town[parent];
  await show(next);
  await click();
  assert.deepEqual([game.cutOrder, parcels[`${parent}-b`]?.lotArea, parcels[parent].lotArea, bbls.at(-1)], [["s:1"], p.lotArea / 2, p.lotArea / 2, `${parent}-b`]);
  const lots = Object.keys(town);
  assert.deepEqual([await nativeRestoreCuts(game, town, lots, lane0), lots.at(-1), town[parent]], [[`${parent}-b`], `${parent}-b`, parcels[parent]]);
  console.log("A month that cuts a lot, and its save opened again: the page has both lots");
}
// what a list of listings is asked, the next month is asked of every listing: one that came, and one that moves up into view
{
  const town = (n, ask) => ({ listings: Array.from({ length: n }, (_, i) => ({ bbl: `b${i}`, ask: ask + i })) }), on = town(40, 100), then = town(42, 200);
  const asked = new Set(), said = new Map([["gradeOf\u0001[\"b3\"]", "{}\u0001\"worn\"\u0001"], ["gradeOf\u0001[\"b41\"]", "{}\u0001\"good\"\u0001"]]);
  for (let i = 0; i < 15; i++) for (const k of [`gradeOf\u0001["b${i}"]`, `read\u0001["b${i}",${100 + i}]`, `bridge\u0001["b${i}","standard"]`]) asked.add(k);
  asked.add('one\u0001["b2"]');
  const want = new Set(asksOn(asked, on, then, said)), has = (...ks) => { for (const k of ks) assert.ok(want.has(k), k); };
  has('gradeOf\u0001["b30"]', 'gradeOf\u0001["b41"]', 'read\u0001["b2",202]', 'read\u0001["b41",241]', 'bridge\u0001["b2","standard"]', 'bridge\u0001["b3","worn"]', 'bridge\u0001["b41","good"]', 'one\u0001["b2"]');
  assert.ok(!want.has('one\u0001["b30"]'), "a building looked at on its own is no list");
  assert.ok(!want.has('read\u0001["b2",102]'), "last month's price is not asked");
}
clearTimeout(timer);
dropNativeGuess();
assert.ok(foreseen > 30, `${foreseen} reads answered ahead`);
console.log(`${foreseen} reads answered before their month was on screen, ${own} by the page's engine`);
console.log(`${clicks} clicks, years and decisions in any order: the same bytes; months played on lane 0: ${lanes[0].runs}, on lane 1: ${lanes[1].runs}, states sent to lane 1 as text: ${texts}`);
