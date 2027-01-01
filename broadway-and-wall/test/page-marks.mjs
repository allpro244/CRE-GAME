// THE PAGE'S ENGINE HOLDS A MONTH WITHOUT ITS BIG FIELDS (src/iface/runtime.ts ifaceAdopt, engine-rs state/later.rs) and
// answers every read as one that holds all of it: on each saved game, every read that takes only the state and the town,
// before and after the page has parsed those fields itself, and after a change of the player's. And the answers that
// come with a month (nativeMonth.ts SAID) are the ones the page would have worked out, under the page's own keys.
// Run with node test/page-marks.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { join } from "node:path";
import { typedDir, wrapperSpecs } from "./rs-engine.mjs";

const bundle = await build({
  stdin: { contents: 'export * from "@/iface/runtime"; export { SAID } from "@/state/nativeMonth";', resolveDir: ".", loader: "ts" },
  alias: { "@": "./src" }, platform: "node", format: "esm", bundle: true, write: false,
});
const R = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const require = createRequire(import.meta.url), file = join(typedDir(), "engine_rs.js");
const engine = () => { delete require.cache[require.resolve(file)]; return require(file); };
const load = (name) => gunzipSync(readFileSync("engine-rs/regress/" + name)).toString();
const parcels = JSON.parse(load("town0.parcels-6a0d2a4c.json.gz")), adjacency = JSON.parse(load("town0.adjacency.json.gz"));
const page = engine(), whole = engine();
for (const e of [page, whole]) { e.parcels_load(JSON.stringify(parcels)); e.adjacency_load(JSON.stringify(adjacency)); }
let fulls = 0, asked = 0, crossed = 0;
R.install({
  ...page, state_hold: (t) => { fulls++; return page.state_hold(t); }, state_hold_marked: (t) => page.state_hold_marked(t),
  iface_call: (...a) => { crossed++; return page.iface_call(...a); },
}, { parcels: () => parcels, adjacency: () => adjacency, cuts: () => 0 });

const BIG = [["households", "a"], ["economy"], ["econ", "streetRolls"], ["econ", "flatRolls"]];
/** The text as the engine sends it (state/mod.rs text_with_cuts): where each big field stands, U+0001, the state. */
function withCuts(text) {
  const s = JSON.parse(text), marks = [];
  for (const path of BIG) {
    const at = path.slice(0, -1).reduce((o, k) => o?.[k], s), key = path.at(-1);
    if (at?.[key] == null) continue;
    marks.push([path, JSON.stringify(at[key])]);
    at[key] = `@@${marks.length - 1}@@`;
  }
  let out = JSON.stringify(s);
  const cuts = [];
  for (const [i, path, json] of marks.map((m, i) => [i, ...m]).sort((a, b) => out.indexOf(`"@@${a[0]}@@"`) - out.indexOf(`"@@${b[0]}@@"`))) {
    const from = out.indexOf(`"@@${i}@@"`);
    out = out.slice(0, from) + json + out.slice(from + `"@@${i}@@"`.length);
    cuts.push([...path, from, from + json.length]);
  }
  // and where each field of the state stands
  let at = 1;
  const fields = Object.entries(JSON.parse(out)).map(([k, v]) => { const from = at; at += JSON.stringify(k).length + 1 + JSON.stringify(v).length + 1; return [k, from, at - 1]; });
  assert.equal(at, out.length);
  return JSON.stringify({ cuts, fields }) + "\u0001" + out;
}
const reads = Object.entries(wrapperSpecs()).filter(([, x]) => x.ret === "read" && x.args.every((a) => ["state", "parcels", "adj", "derived", "unsent"].includes(a)));
assert.ok(reads.length > 40, `${reads.length} reads`);
const same = (s, why) => {
  let n = 0;
  for (const [name] of reads) {
    const want = whole.iface_call(name, "[]", true), got = page.iface_call(name, "[]", true);
    assert.equal(got, want, `${name}, ${why}`);
    if (!want.startsWith("error: ")) n++;
  }
  assert.ok(n > 40, `${n} reads answered`);
  assert.equal(page.state_held(), whole.state_held(), `the state itself, ${why}`);
};

for (const name of readdirSync("engine-rs/regress").filter((f) => f.endsWith(".state.json.gz"))) {
  const text = load(name), sent = withCuts(text);
  for (const parsed of [false, true]) {
    const s = R.decodeNativeState(sent);
    R.ifaceState(s);
    if (parsed) for (const path of BIG) path.reduce((o, k) => o?.[k], s);
    assert.equal(whole.state_hold(sent.slice(sent.indexOf("\u0001") + 1)), "");
    // what the engine that played the month says of it, and what the page then asks
    const said = new Map(R.SAID.map(({ name: read, by }) => { const got = whole.iface_call(read, "[]", true); return [`${read}\u0001${by(got.split("\u0001")[1])}`, got]; }));
    const before = fulls;
    assert.ok(R.ifaceAdopt(s, sent, said));
    assert.equal(fulls, before, "the whole text crossed");
    crossed = 0;
    const via = (n, ...a) => R.via(n, wrapperSpecs()[n])(...a), nw = via("netWorth", s, parcels), at = via("streetStanding", s, parcels, nw);
    via("firmOverheadMonthly", s, parcels);
    assert.equal(crossed, 0, "an answer that came with the month was asked again");
    assert.deepEqual(at, JSON.parse(page.iface_call("streetStanding", JSON.stringify([nw]), true).split("\u0001")[1]));
    const give = globalThis.bwBigField;
    globalThis.bwBigField = (k) => { asked++; return give(k); };
    same(s, `${name}${parsed ? ", its big fields read by the page" : ""}`);
    // a star: the state moves on by a patch, the big fields still where they were
    const patch = R.statePatch(s, { ...s, watch: ["1000210003"] });
    if (patch) { assert.equal(page.state_patch(patch), ""); assert.equal(whole.state_patch(patch), ""); same(s, `${name}, after a star`); }
  }
}
assert.ok(asked > 0, "no read looked at a big field");

// THE NEXT MONTH READ BEFORE ITS CLICK (runtime.ts readReady): a few fields to a turn, beside the month on screen, which goes
// on answering as itself; landed by a click at any point of it, the page's game and its engine's are the ones the whole
// text gives, with no text crossing whole; and one dropped leaves nothing behind.
{
  const files = readdirSync("engine-rs/regress").filter((f) => f.endsWith(".state.json.gz")), texts = files.map((f) => {
    // a month comes from the engine, so with the fields the engine has today: these games were saved with more
    assert.equal(whole.state_hold(load(f)), "");
    return withCuts(whole.state_held());
  });
  const body = (t) => t.slice(t.indexOf("\u0001") + 1), plain = (s) => JSON.stringify(s, R.replacer);
  const turns = [];
  globalThis.requestIdleCallback = (f) => { turns.push(f); };
  let holds = 0, marks = 0, pieces = 0;
  R.install({
    ...page, state_hold: (t) => { holds++; return page.state_hold(t); }, state_hold_marked: (t) => { marks++; return page.state_hold_marked(t); },
    state_next: (t) => { pieces++; return page.state_next(t); },
  }, { parcels: () => parcels, adjacency: () => adjacency, cuts: () => 0 });
  const show = (i) => { turns.length = 0; const s = R.decodeNativeState(texts[i]); R.ifaceState(s); assert.ok(R.ifaceAdopt(s, texts[i])); return s; };
  for (let i = 0; i < texts.length; i++) {
    const next = (i + 1) % texts.length;
    // how far the reading has come when the click lands (Infinity: all of it), and whether it is dropped instead
    for (const [far, dropped] of [[0], [1], [7], [Infinity], [3, true], [Infinity, true]]) {
      show(i);
      turns.length = 0;
      R.readReady(texts[next]);
      let n = 0;
      for (; n < far && turns.length; n++) {
        turns.shift()();
        if (n % 5 === 0) { assert.equal(whole.state_hold(body(texts[i])), ""); assert.equal(page.state_held(), whole.state_held(), "the month on screen is another one"); }
      }
      assert.ok(far === Infinity ? n > 5 : n === far, `${n} turns`);
      if (dropped) R.dropReady();
      [holds, marks] = [0, 0];
      const s = R.decodeNativeState(texts[next]);
      R.ifaceState(s);
      assert.equal(R.nativeStateText(s), body(texts[next]));
      assert.ok(R.ifaceAdopt(s, texts[next]));
      assert.deepEqual([holds, marks], [0, dropped ? 1 : 0], "what crossed at the click");
      assert.equal(plain(s), plain(JSON.parse(body(texts[next]), R.reviver)), "the page's game");
      assert.equal(whole.state_hold(body(texts[next])), "");
      if (far === Infinity || far === 7) same(s, `${files[next]}, read before its click`);
      else assert.equal(page.state_held(), whole.state_held());
    }
  }
  assert.ok(pieces > 100, `${pieces} pieces`);
  // what the screens asked is known by the keys the answers are kept under, for this state alone
  const s = show(1), told = [];
  R.onAsks(() => told.push(1));
  const nw = R.via("netWorth", wrapperSpecs().netWorth)(s, parcels);
  assert.deepEqual([...R.asksNow(s)], ["netWorth\u0001[]"]);
  assert.equal(R.asksNow({ ...s }).size, 0);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(told.length, 1);
  assert.ok(Number.isFinite(nw));
  R.onAsks(null);
  delete globalThis.requestIdleCallback;
}
console.log(`${reads.length} reads on every saved game: the same from the page's engine with its big fields marked as with all of the state`);
