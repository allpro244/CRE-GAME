// THE PAGE'S GAME IS THE ENGINE'S, AFTER A LONG RUN OF MOVES. An action brings back what it changed and no more
// (engine-rs state/patch.rs, parts.rs), the page puts its game together from that, and the page's own engine follows by
// the same patch. So the three could drift apart without a word. This plays saved games on: buys, sells, takes off the
// market, settings for one building and for all, stars, letters answered, orders refused, and months between. After every
// move the page's game, the page's engine and the engine that played it hold the same state, to the byte; what did not
// change is the very same object on the page; and one order for many buildings leaves what one order for each does.
//
// Run with node test/page-state.mjs [first seed] [seeds] [moves] [buildings bought before the moves begin].
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { join } from "node:path";
import { typedDir } from "./rs-engine.mjs";

const bundle = await build({
  stdin: { contents: `export * from "@/iface/runtime"; export { nativeMonth } from "@/state/nativeMonth"; export { pieces, joined } from "@/state/saves"; export { netWorth } from "@/iface/gen/value";
    export { buyListing, listForSale, delist, repriceListing } from "@/iface/gen/actions"; export { setAutoLease, setAutoCaps, respondLOI } from "@/iface/gen/leasing";`, resolveDir: ".", loader: "ts" },
  alias: { "@": "./src" }, platform: "node", format: "esm", bundle: true, write: false,
});
const R = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const require = createRequire(import.meta.url), file = join(typedDir(), "engine_rs.js");
const engine = () => { delete require.cache[require.resolve(file)]; return require(file); };
const load = (name) => gunzipSync(readFileSync("engine-rs/regress/" + name)).toString();
const lane = engine(), page = engine(), alone = engine();
const call = async (name, a = "", b = "", n = 0, read = false) => {
  if (name === "state_held") return lane.state_held();
  if (name === "iface_call") return lane.iface_call(a, b, read);
  if (name === "month_run_held") return lane.month_run_held(a, n);
  if (name === "creation_json") { const [c, args] = a.split("\u0001"); return lane.creation_json(c, args, b); }
  if (name === "month_table") return lane.month_table();
  return name === "iface_act" || name === "iface_acts" ? lane[name](a, b) : lane[name](a);
};
let seed = 1;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = (list) => list[Math.floor(rand() * list.length)];
const text = (s) => JSON.stringify(s, R.replacer);

/** Two texts of a state hold the same state, or the first place they do not. */
function same(a, b, why) {
  if (a === b) return;
  const walk = (x, y, at) => {
    if (Object.is(x, y)) return null;
    if (x && y && typeof x === "object" && typeof y === "object") {
      const [p, q] = [Object.keys(x), Object.keys(y)];
      if (at === "state") { p.sort(); q.sort(); }   // (a star is a new field at the end of the page's game, and in its place in the engine's)
      if (p.join() !== q.join()) return `${at}: its keys, ${p.filter((k) => !q.includes(k)).slice(0, 5)} and ${q.filter((k) => !p.includes(k)).slice(0, 5)}`;
      for (const k of p) { const r = walk(x[k], y[k], `${at}.${k}`); if (r) return r; }
      return null;
    }
    return `${at}: ${JSON.stringify(x)?.slice(0, 80)} and ${JSON.stringify(y)?.slice(0, 80)}`;
  };
  const r = walk(JSON.parse(a), JSON.parse(b), "state");
  if (r) throw new Error(`${why}\n  ${r}`);
}

async function play(first, moves, book) {
  seed = first * 7919 + 1;
  const parcels = JSON.parse(load("town0.parcels-6a0d2a4c.json.gz")), adjacency = JSON.parse(load("town0.adjacency.json.gz")), bbls = Object.keys(parcels);
  for (const e of [lane, page, alone]) { e.parcels_load(JSON.stringify(parcels)); e.adjacency_load(JSON.stringify(adjacency)); }
  assert.equal(lane.state_hold(load(`conserve-550991-${["m012", "m060", "m120"][first % 3]}.state.json.gz`)), "");
  let s = R.decodeNativeState(lane.state_held());
  s = { ...s, cash: 5e8 };
  let held = null, turn = 0;
  const L = { town: async () => {}, held: () => held, setHeld: (x) => { turn++; held = x; }, revision: () => turn };
  R.install({ ...page }, { parcels: () => parcels, adjacency: () => adjacency, cuts: () => s.cutOrder?.length ?? 0 });
  const act = async (fn, ...rest) => { const r = await R.nativeAnswer(fn, [s, ...rest], parcels, adjacency, call, L); assert.ok("v" in r, r.why); return r.v.s ?? r.v; };
  const each = async (fn, rests) => {
    // one order for each, on an engine of its own
    alone.state_hold(text(s));
    const r = await R.nativeAnswers(fn, rests.map((a) => [s, ...a]), parcels, adjacency, call, L);
    assert.ok("v" in r, r.why);
    assert.equal(r.v.said.length, rests.length);
    const of = fn === R.listForSale ? "listForSale" : fn === R.delist ? "delist" : "setAutoLease";
    rests.forEach((a, i) => {
      const one = JSON.parse(alone.iface_act(of, JSON.stringify(a.filter((x) => x !== parcels))).split("\u0001")[0]);
      assert.deepEqual(r.v.said[i], one, `${of} of ${a.filter((x) => x !== parcels)}`);
    });
    same(lane.state_held(), alone.state_held(), `${of} for ${rests.length} at once is not ${of} for each`);
    return r.v.s;
  };
  const did = {};
  // a large portfolio: what is for sale, bought until the player owns that many
  for (const { bbl } of s.listings) if (Object.keys(s.holdings).length < book) s = await act(R.buyListing, parcels, bbl, "cash", 0);
  assert.ok(Object.keys(s.holdings).length >= book, `${Object.keys(s.holdings).length} of ${book} buildings bought`);
  for (let i = 0; i < moves; i++) {
    const own = Object.keys(s.holdings), sale = own.filter((b) => s.holdings[b].sale), was = s;
    // (a letter only where one waits for an answer: with none the engine is asked nothing, and has yet to hear of a star
    // given just before, which goes to it with the next decision)
    const letter = s.lois.find((x) => x.awaitM === undefined);
    const [what, move] = pick([
      ["buy", () => act(R.buyListing, parcels, pick(s.listings).bbl, "cash", 0)],
      ["buy", () => act(R.buyListing, parcels, pick(s.listings).bbl, "cash", 0)],
      ["a bid refused", () => act(R.buyListing, parcels, pick(s.listings).bbl, "cash", 0, 1)],
      ["list", () => act(R.listForSale, parcels, pick(own), 5e6, "marketed")],
      ["list many", () => each(R.listForSale, [...own, s.listings[0].bbl, ...own.slice(0, 2)].map((b) => [parcels, b, 7e6, "marketed"]))],
      ["take many off", () => each(R.delist, sale.map((b) => [b]))],
      ["auto-lease one", () => act(R.setAutoLease, parcels, pick(own), rand() < 0.5)],
      ["auto-lease all", () => each(R.setAutoLease, own.map((b) => [parcels, b, rand() < 0.7]))],
      ["limits", () => act(R.setAutoCaps, parcels, { ti: Math.round(rand() * 12), free: 1 })],
      ["a letter", () => act(R.respondLOI, parcels, letter.id, pick(["accept", "decline"]))],
      ["a star", async () => ({ ...s, watch: [...(s.watch ?? []), pick(bbls)] })],
      ["a month", async () => { L.setHeld(null); const n = await R.nativeMonth(s, parcels, bbls, adjacency, call); return n; }],
    ].filter(([w]) => !(own.length === 0 && /^(list|auto)/.test(w)) && !(sale.length === 0 && w === "take many off") && !(!letter && w === "a letter")));
    s = await move();
    assert.ok(!s.gameOver, `seed ${first}: the game ended at move ${i} of ${moves}`);
    did[what] = (did[what] ?? 0) + 1;
    const why = `seed ${first}, move ${i}: ${what}`;
    R.ifaceState(s);
    R.netWorth(s, parcels);   // (the page's engine moves on to it)
    // whatever asked the engine left it holding the very game the page shows; a star and a month do not
    if (what !== "a star" && what !== "a month") assert.ok(held === s, `${why}: the engine does not hold the page's game`);
    const mine = text(s), theirs = what === "a star" || what === "a month" && held !== s ? mine : lane.state_held();
    same(mine, theirs, `${why}: the page's game is not the engine's`);
    same(page.state_held(), mine, `${why}: the page's engine holds another game`);
    if (what === "a star" || what === "a month") continue;
    // what the engine did not name is the object that was there, and no record crossed that is as it was
    for (const k of ["holdings", "listings", "rivals", "cityLoans", "streetLoans", "propertyLog"]) {
      if (!was[k] || !s[k] || was[k] === s[k]) continue;
      const old = new Set(Object.values(was[k])), now = new Set(Object.values(s[k]));
      const texts = new Set([...old].map(text)), gone = new Set([...old].filter((v) => !now.has(v)).map(text));
      // (where most of them changed, all of them cross)
      const all = Object.values(s[k]);
      if (all.filter((v) => !texts.has(text(v))).length * 3 > all.length) continue;
      // (a new record can read like one of another lot: two sold for one price to one buyer in one month. The one that
      // was there is then still there; one that came back as it was has taken its place)
      for (const v of all) assert.ok(typeof v !== "object" || old.has(v) || !gone.has(text(v)), `${why}: a record of ${k} came back as it was`);
    }
  }
  // saved and opened again it is that game, to the length of a column, and the room at the end of one was not written
  const bytes = (v) => (ArrayBuffer.isView(v) ? v.byteLength : v && typeof v === "object" ? Object.values(v).reduce((n, x) => n + bytes(x), 0) : 0);
  const kept = [...R.pieces(s)].map((p) => structuredClone(p));
  same(text(R.joined(kept)), text(s), `seed ${first}: the save is another game`);
  assert.ok(bytes(kept) < bytes(s) * 0.95, `${bytes(kept)} of ${bytes(s)} bytes of columns written`);
  return did;
}
const [from = 1, seeds = 3, moves = 60, book = 0] = process.argv.slice(2).map(Number), all = {};
for (let k = from; k < from + seeds; k++) for (const [w, n] of Object.entries(await play(k, moves, book))) all[w] = (all[w] ?? 0) + n;
if (seeds >= 3) assert.ok(Object.keys(all).length >= 9, `only ${Object.keys(all)}`);
console.log(`page-state: PASS, the page's game, its engine's and the engine's are the same after every move (${Object.entries(all).map(([w, n]) => `${w} ${n}`).join(", ")})`);
