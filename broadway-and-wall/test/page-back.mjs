// A DEAD PAGE'S GAME COMES BACK WHOLE, OR FROM ITS SAVE, AND SAYS WHICH (src/state/pageBack.ts).
//
// The page tells the shell what the state in the engine is worth before each call that can change it. Here the page's
// neighbours are stand-ins: a page plays, dies at one point or another, and the next one is opened on its last mark.
//
//   node test/page-back.mjs          # ~1 s
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const w = (globalThis.__w = {});
const stubs = {
  "@/state/store": `const w = globalThis.__w; export const useStore = { getState: () => w.s, setState: (p) => w.set(p), subscribe: (f) => w.subs.push(f) };
    export const bootMenu = async () => w.set({ phase: "menu" }); export const resumeOf = (g, slot) => ({ slot, month: g.month });`,
  "@/godot/engineClient": `const w = globalThis.__w; export const engineLog = (m) => { w.mark = JSON.stringify(m); }; export const tellWrites = (f) => { w.write = f; };
    export const backFromShell = () => w.back; export const nativeEngine = { ready: () => true, call: async () => w.lane };`,
  "@/state/nativeMonth": `const w = globalThis.__w; export const nativeHeld = { get: () => w.held, set: (s) => { w.held = s; } };`,
  "@/state/saves": `export const listSaves = async () => globalThis.__w.saves;`,
  "@/iface/runtime": `export const decodeNativeState = (t) => JSON.parse(t);`,
};
const dir = mkdtempSync(join(tmpdir(), "bw-back-"));
for (const [k, v] of Object.entries(stubs)) writeFileSync(join(dir, k.split("/").pop() + ".js"), v);
const code = buildSync({ entryPoints: ["src/state/pageBack.ts"], bundle: true, write: false, format: "esm", platform: "node",
  alias: { ...Object.fromEntries(Object.keys(stubs).map((k) => [k, join(dir, k.split("/").pop() + ".js")])), "@": "./src" } }).outputFiles[0].text;
rmSync(dir, { recursive: true, force: true });

globalThis.addEventListener = () => {};
const tick = () => new Promise((r) => setTimeout(r, 2));
let pages = 0;
/** A page opened at `search`, on the engine's state `lane` and the dead page's mark `back`. */
async function page(search, { lane = "error: no state held", back = null, saves = [] } = {}) {
  globalThis.location = { search };
  Object.assign(w, { subs: [], held: null, lane, back, saves, mark: "", write: null, opened: null, s: {
    phase: "boot", game: null,
    continueRun: async (r) => { w.opened = "engine"; w.set({ phase: "playing", game: r.state }); },
    openSlot: async (slot) => { w.opened = slot; w.set({ phase: "playing", game: { seed: 7, month: saves.find((x) => x.slot === slot).month } }); },
  } });
  w.set = (p) => { const was = w.s; w.s = { ...was, ...p }; for (const f of w.subs) f(w.s, was); };
  const { openPage } = await import("data:text/javascript;base64," + Buffer.from(`${code}\n//${++pages}`).toString("base64"));
  await openPage();
}
const game = (month, more = {}) => ({ seed: 7, month, ...more }), text = JSON.stringify;
/** A page at month 40 with lane 0 on it; `then` goes on from there, and it dies. What the next page opens, and says. */
async function dies(then, lane, saves = [{ slot: "auto", seed: 7, month: 38, savedAt: 1 }]) {
  await page("");
  w.set({ phase: "playing", game: game(40) }); w.held = w.s.game; w.set({ game: w.s.game, phase: "playing" }); w.write("state_hold", "{}")(false); await tick();
  await then?.();
  const back = w.mark;
  await page("?back=1", { lane: typeof lane === "string" ? lane : text(lane ?? game(40)), back, saves });
  return [w.opened, w.s.game?.month, w.s.toast.text.replace("The panels stopped and were opened again.", "").trim(), w.s.phase];
}
const lost = /last click/, none = /nothing was lost/, save = /from its save/;
const edit = () => { w.set({ game: game(40, { goal: 1 }) }); };
const is = ([opened, month, said], a, b, c) => { assert.deepEqual([opened, month], [a, b]); assert.match(said, c); };

is(await dies(), "engine", 40, none);
assert.ok(JSON.parse(w.mark).at > 0);   // (and is newer than its save, should this page die too)
// what was out is finished by the engine: a month, three of them, a decision
is(await dies(() => { w.write("month_run_held", "{}"); }, game(41)), "engine", 41, lost);
is(await dies(async () => { for (let i = 0; i < 3; i++) { w.held = null; w.write("month_run_held", "{}")(false); await tick(); } }, game(43)), "engine", 43, lost);
is(await dies(() => { w.write("iface_call", "buyListing"); }, game(40, { bought: 1 })), "engine", 40, lost);
// a year played ahead, taken in one step (simClient.ts): nobody had seen it yet, and it is the same game's
is(await dies(() => { w.held = null; w.write("state_take", "s1"); }, game(52)), "engine", 52, lost);
is(await dies(async () => { w.held = null; w.write("state_take", "s1")(true); await tick(); }, game(52)), "auto", 38, save);
// ...which is newer than a save written a moment before it
is(await dies(() => { w.write("iface_call", "buyListing"); }, game(40), [{ slot: "auto", seed: 7, month: 40, savedAt: Date.now() + 9e5 }]), "engine", 40, lost);
// half of a decision made in two steps is never opened, nor is what an error left, nor a state let go
is(await dies(() => { w.write("iface_call", "fundTakesSiteShare"); }), "auto", 38, save);
is(await dies(async () => { w.held = null; w.write("month_run_held", "{}")(true); await tick(); }), "auto", 38, save);
is(await dies(() => { w.write("state_release", ""); }), "auto", 38, save);
is(await dies(() => {}, "not a state"), "auto", 38, save);
// what changed was on its way: the engine moved on by it, or refused it and kept nothing (engine-rs actions/mod.rs patch_held)
const patch = (answer) => async () => { w.held = null; edit(); const done = w.write("state_patch", "{}"); if (answer !== undefined) done(answer); await tick(); };
is(await dies(patch(), game(40, { goal: 1 })), "engine", 40, lost);
is(await dies(patch(), "error: no state held"), "auto", 38, save);
is(await dies(patch(true)), "auto", 38, save);
// the second step done, it is a whole decision again
is(await dies(async () => { w.held = null; w.write("iface_call", "fundTakesSiteShare")(false); await tick(); w.write("iface_call", "startDevelopment"); }), "engine", 40, lost);
// the page's own change had not reached the engine: the save if it has it, else the engine
is(await dies(edit, game(40), [{ slot: "auto", seed: 7, month: 40, savedAt: Date.now() + 9e5 }]), "auto", 40, save);
is(await dies(edit, game(40), [{ slot: "auto", seed: 7, month: 40, savedAt: 1 }]), "engine", 40, lost);
// another state was on its way in (a save being opened): only this month's is taken; and never another game's
is(await dies(() => { w.write("state_hold", "{}"); }, game(12)), "auto", 38, save);
is(await dies(null, { seed: 8, month: 40 }), "auto", 38, save);
// no game open, or none to go back to: the menu
assert.deepEqual(await dies(() => { w.set({ phase: "menu" }); }), [null, undefined, "", "menu"]);
assert.equal((await dies(() => { w.write("state_release", ""); }, undefined, []))[3], "menu");
// a page that opened itself again finds nothing to come back to, and says nothing
await page("?back=1");
assert.deepEqual([w.s.phase, w.s.toast, w.mark], ["menu", undefined, '{"t":"game"}']);

// pageBack.ts knows every decision the store makes in two steps by its first one
const known = readFileSync("src/state/pageBack.ts", "utf8").match(/FIRST_OF_TWO = new Set\(\[(.*?)\]\)/)[1];
const steps = readFileSync("src/state/store.ts", "utf8").split(/\n  (?=\w+: async)/).map((b) => [...b.matchAll(/\b(?:runNow|gameAfter)\((\w+)/g)].map((m) => m[1]).filter((f) => f !== "fn")).filter((c) => c.length > 1);
assert.ok(steps.length);
for (const c of steps) for (const first of c.slice(0, -1)) assert.ok(known.includes(`"${first}"`), `${first} is the first step of a decision made in more than one: add it to FIRST_OF_TWO (src/state/pageBack.ts)`);
console.log("page-back: a dead page's game comes back whole, or from its save, and says which");
