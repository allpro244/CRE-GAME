// Regression coverage for the desktop Year/Skip bridge. Run with node test/native-span.mjs.
// The real Rust comparison uses the same saved game, including the named RNG streams,
// on the former per-tick export path and on the single export path.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { join } from "node:path";
import { typedDir } from "./rs-engine.mjs";

const bundle = buildSync({
  stdin: { contents: 'export * from "@/state/nativeMonth"; export {landed, reviver, nativeStateText, replacer, decodeNativeState, sendState, dropStateText} from "@/iface/runtime";', resolveDir: process.cwd() },
  alias: { "@": "./src" }, platform: "node", format: "esm", bundle: true, write: false,
});
const opened = Date.now();
const { nativeSpan, MonthsAhead, sameMonthAhead, finishNativeMonth, nativeHeld, forgetLaneTown, landed, reviver, nativeStateText, replacer, decodeNativeState, sendState, dropStateText } =
  await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));

async function scenario({ cap = 3, over = false, seen, split = false, interrupt, fail, fresh } = {}) {
  const game = { month: 0, holdings: {} }, parcels = { parent: { area: 2 } }, ids = ["parent"];
  let tick = 0, stops = 0, exports = 0, adoptions = 0, dumps = 0, rule;
  const call = async (name, a, b) => {
    if (name === "parcels_load" || name === "adjacency_load" || name === "state_hold") return "";
    if (name === "month_run_held") {
      assert.deepEqual(JSON.parse(a), {});
      tick++;
      if (interrupt) nativeHeld.set({ month: 100 });
      if (fail) return "error: tick failed";
      return '{"at":null}';
    }
    if (name === "iface_call") {
      if (a === "stopRuleData") {
        rule = JSON.parse(b)[0];
        return "\x01" + JSON.stringify({ seen: rule });
      }
      assert.equal(a, "stopAt");
      assert.equal(++stops, tick);
      const item = tick !== 2 ? null : over && !rule?.includes("over") ? { key: "over", label: "over" } : fresh;
      return "\x01" + JSON.stringify(item ?? null);
    }
    if (name === "state_held") {
      exports++;
      return JSON.stringify({ month: tick, holdings: {}, gameOver: over && tick >= 2,
        ...(split && tick >= 2 ? { cutOrder: ["s:1"], splits: [{ done: true, parent: "parent" }] } : {}) });
    }
    if (name === "creation_json") {
      dumps++;
      return "\x01" + JSON.stringify(JSON.stringify({ parent: { area: 1 }, child: { area: 1 } }));
    }
    throw Error(name);
  };
  const result = await nativeSpan(game, parcels, ids, null, cap, seen, call, (s, text) => {
    adoptions++;
    assert.equal(JSON.parse(text).month, s.month);
  });
  assert.equal(result.months, tick);
  assert.equal(stops, tick);
  assert.equal(exports, tick ? 1 : 0);
  assert.equal(adoptions, exports);
  assert.equal(dumps, split ? 1 : 0);
  if (tick) assert.equal(nativeHeld.get(), result.s);
  if (split) {
    assert.deepEqual(ids, ["parent", "child"]);
    assert.deepEqual(parcels, { parent: { area: 1 }, child: { area: 1 } });
  }
  return result;
}
assert.equal((await scenario({ cap: 0 })).months, 0);
assert.equal((await scenario({ cap: 12, split: true })).months, 12);
assert.equal((await scenario({ cap: 36 })).months, 36);
assert.equal((await scenario({ over: true })).key, "over");
const silent = await scenario({ over: true, seen: ["over"] });
assert.equal(silent.months, 2);
assert.equal(silent.reason, null);
const stop = await scenario({ fresh: { label: "Due", key: "due", critical: true } });
assert.deepEqual([stop.months, stop.reason, stop.key, stop.critical], [2, "Due", "due", true]);
await assert.rejects(scenario({ interrupt: true }), /state changed/);
assert.equal(nativeHeld.get(), null);
await assert.rejects(scenario({ fail: true }), /tick failed/);
assert.equal(nativeHeld.get(), null);
console.log("Span stops, exports, cuts, invalidation and error recovery passed");

// Dropping an obsolete preview must not send any more work to the second
// thread, even if its replacement has already requested a new town.
for (const cancelAt of ["parcels_load", "adjacency_load", "state_hold", "month_run_held", null]) {
  forgetLaneTown(1);
  const calls = [];
  const line = new MonthsAhead({ month: 0, holdings: {} }, {}, null, [], async name => {
    if (name === "month_drop") return "";
    calls.push(name);
    if (name === cancelAt) line.drop();
    if (name === "month_table") return "[]";
    if (name === "month_run_held") return '{"at":null,"cut":true}';
    if (name === "iface_call") return "\x01null";
    return "";
  }, async () => "error", async name => name === "state_held" ? '{"month":1}' : "");
  const preview = await line.first();
  await line.ended;
  if (cancelAt) assert.deepEqual([calls.at(-2), calls.at(-1), preview], [cancelAt, "state_drop", null]);
  else assert.deepEqual([calls.at(-1), preview.text, preview.cut, calls.filter(c => c === "month_run_held").length], ["state_drop", '{"month":1}', true, 1]);
}

// The month ahead starts from the state lane 0 holds and leaves its own there, with no whole state on the way. Where
// lane 0's state moved on meanwhile, lane 1 is sent the text.
for (const how of ["passed", "moved on"]) {
  forgetLaneTown(0); forgetLaneTown(1);
  const sent = [[], [], []];
  let slot = null, held = null, line = null;
  const lane = no => async (name, a, b) => {
    sent[no].push(name);
    if (name === "state_hold") { if (no === 0) held = JSON.parse(a).month; return ""; }
    if (name === "state_lend") { slot = a; if (how === "moved on" && no === 0) nativeHeld.set({ month: 9 }); return ""; }
    if (name === "state_take") { const ok = slot === a; slot = null; if (ok && no === 0) held = "taken"; return ok ? "" : "error: no such state passed"; }
    if (name === "state_held") { assert.equal(slot, b); return '{"month":1}'; }
    return name === "month_run_held" ? '{"at":null,"cut":false,"over":true}' : name === "iface_call" ? "\x01null" : "";
  };
  const now = decodeNativeState('{"month":0,"holdings":{}}'), parcels = {};
  nativeHeld.set(now);
  line = new MonthsAhead(now, parcels, null, [], lane(1), lane(0), lane(2));
  const { text, key } = await line.first();
  await line.ended;
  assert.equal(text, '{"month":1}');
  assert.deepEqual([sent[0], sent[1].filter(c => c.startsWith("state_"))], [["state_lend"], [how === "passed" ? "state_take" : "state_hold", "state_lend", "state_drop"]]);
  const next = await finishNativeMonth(text, now, parcels, [], lane(1), 1, key);
  assert.equal(await sendState(next, lane(0)), "");
  assert.equal(held, "taken");
  // once taken it is gone: the next hand-over is the text again
  assert.equal(await sendState(next, lane(0)), "");
  assert.equal(held, 1);
  // an edited copy is another state: never the one waiting
  assert.equal(await sendState({ ...next, month: 5 }, lane(0)), "");
  assert.equal(held, 5);
}
nativeHeld.set(null);

// A decision being answered holds lane 0's state. The line waits for the answer, whether the decision came before it
// asked for the state or while it did: where that changed the state on screen the line is dropped and nothing was sent,
// where it changed nothing the state is lent. Never the whole text for months nobody will see.
for (const came of ["before", "meanwhile"]) for (const changed of [true, false]) {
  if (came === "meanwhile" && !changed) continue;   // (lane 0 was left without it: the text is all there is)
  forgetLaneTown(0); forgetLaneTown(1);
  const sent = [[], []], now = decodeNativeState('{"month":0,"holdings":{}}');
  let answered, answer = null;
  const decide = () => { nativeHeld.set(null); answer = new Promise(r => { answered = r; }); };   // (as iface/runtime.ts nativeAnswer does)
  const lane = no => async name => {
    sent[no]?.push(name);
    if (no === 0 && came === "meanwhile") decide();
    return name === "month_run_held" ? '{"at":null,"cut":false,"over":true}' : name === "iface_call" ? "\x01null" : name === "state_held" ? '{"month":1}' : "";
  };
  nativeHeld.set(now);
  if (came === "before") decide();
  const line = new MonthsAhead(now, {}, null, [], lane(1), lane(0), lane(2), async () => { await answer; });
  const states = () => [sent[0], sent[1].filter(c => c.startsWith("state_"))], lent = came === "before" ? [] : ["state_lend"];
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(states(), [lent, []], "it waits");
  if (changed) line.drop(); else nativeHeld.set(now);
  answered();
  await line.ended;
  assert.deepEqual(states(), changed ? [lent, ["state_drop"]] : [["state_lend"], ["state_take", "state_lend", "state_drop"]]);
}
nativeHeld.set(null);
console.log("The months ahead wait for a decision being answered");
console.log("The month ahead's state passes between the engine's threads");

// A state whose big fields the engine marked off (state/mod.rs text_with_cuts) is the same state: each field is read from
// its text when first asked for, in its own place, whoever asks (a screen, a copy, a save, the engine's text again).
{
  const roll = '{"b1":{"t":[{"name":"Caf\\u00e9","sf":1}]}}', cols = '{"rent":{"__ta":"Float64Array","b64":"AAAAAAAA8D8="}}', econ = '{"f":{"z":[1,2]}}';
  const parts = ['{"month":3,"households":{"n":1,"a":', cols, ',"mk":2},"economy":', econ, ',"econ":{"streetRolls":', roll, ',"phase":"boom"},"negs":{"x":{"T":null,"clock":"owner"}}}'];
  const at = i => [parts.slice(0, i).join("").length, parts.slice(0, i + 1).join("").length];
  const body = parts.join(""), cuts = [["households", "a", ...at(1)], ["economy", ...at(3)], ["econ", "streetRolls", ...at(5)]];
  const whole = decodeNativeState(body);
  const fresh = () => decodeNativeState(JSON.stringify({ cuts }) + "\u0001" + body);
  const marked = o => Object.entries(Object.getOwnPropertyDescriptors(o)).filter(([, d]) => d.get).map(([k]) => k);
  const s = fresh();
  assert.deepEqual([marked(s), marked(s.households), marked(s.econ)], [["economy"], ["a"], ["streetRolls"]]);
  assert.equal(nativeStateText(s), body);
  assert.equal(s.negs.x.T, Infinity);
  assert.deepEqual(marked(s), ["economy"], "closing the month reads none of them");
  assert.equal(s.econ.streetRolls.b1.t[0].name, "Caf\u00e9");
  assert.ok(s.econ.streetRolls === s.econ.streetRolls && !marked(s.econ).length, "read once, then plain");
  assert.ok(s.households.a.rent instanceof Float64Array && s.households.a.rent[0] === 1);
  assert.deepEqual(s, whole);
  for (const copy of [x => ({ ...x }), structuredClone]) assert.deepEqual(copy(fresh()), copy(whole));
  assert.equal(JSON.stringify(fresh(), replacer), JSON.stringify(whole, replacer));
  const edited = fresh();
  edited.economy = null;
  assert.ok(edited.economy === null && !marked(edited).length, "a field written over is not read");
  // the text let go, and a next state read meanwhile: what was not read yet still is what it was
  const [left, next] = [fresh(), fresh()];
  dropStateText();
  assert.deepEqual([marked(left), marked(next)], [["economy"], ["economy"]]);
  // in a browser: a field to an idle moment, and none of a state a newer one has followed
  const idle = [], all = s => [marked(s), marked(s.households), marked(s.econ)].flat();
  globalThis.requestIdleCallback = f => { idle.push(f); };
  const before = fresh();
  dropStateText();
  for (const n of [2, 1]) { idle.shift()(); assert.equal(all(before).length, n); }
  const newer = fresh();
  idle.shift()();
  assert.deepEqual([all(before).length, all(newer).length, idle.length], [1, 3, 0]);
  dropStateText();
  while (idle.length) idle.shift()();
  assert.deepEqual([all(newer).length, all(before).length], [0, 1]);
  delete globalThis.requestIdleCallback;
  assert.deepEqual([before, newer], [whole, whole]);
  assert.deepEqual([left, next], [whole, whole]);
  assert.equal(JSON.stringify(left, replacer), JSON.stringify(whole, replacer));
  console.log("A state with its big fields marked off is the same state");
}

const rs = createRequire(import.meta.url)(join(typedDir(), "engine_rs.js"));
const load = name => gunzipSync(readFileSync("engine-rs/regress/" + name)).toString();
const p = load("town0.parcels-6a0d2a4c.json.gz"), adj = load("town0.adjacency.json.gz");
const start = load("conserve-550991-m120.state.json.gz");
const decode = text => landed(JSON.parse(text, reviver));
const read = (name, args) => JSON.parse(rs.iface_call(name, JSON.stringify(args), true).split("\x01")[1]);
rs.parcels_load(p);
rs.adjacency_load(adj);
assert.equal(rs.state_hold(start), "");
const rule = read("stopRuleData", [null]);
let text, expectedStop, months = 0;
for (; months < 3;) {
  assert.equal(JSON.parse(rs.month_run_held("{}", 0)).at, null);
  months++;
  text = rs.state_held();
  expectedStop = read("stopAt", [rule]);
  if (expectedStop || decode(text).gameOver) break;
}
forgetLaneTown(0);
nativeHeld.set(null);
let count = 0;
const result = await nativeSpan(decode(start), JSON.parse(p), Object.keys(JSON.parse(p)), JSON.parse(adj), 3, undefined,
  async (name, a, b, n, read) => {
    if (name === "state_held") count++;
    return name === "iface_call" ? rs.iface_call(a, b, read) : rs[name](a, n);
  });
assert.deepEqual(result.s, decode(text));
assert.equal(result.months, months);
assert.equal(result.key, expectedStop?.key);
assert.equal(count, 1);
assert.ok(rs.state_held() === text, "full held state must match the per-tick export path");
console.log("Saved Rust game matched byte for byte after", months, "months");

// Reloading the engine's wire text on the background lane must produce the
// same Rust state as sending the UI's re-encoded snapshot.
const wire = nativeStateText(result.s);
assert.ok(wire === text, "reuse the final export");
assert.equal(rs.state_hold(JSON.stringify(result.s, replacer)), "");
const reencoded = rs.state_held();
assert.equal(rs.state_hold(wire), "");
assert.ok(rs.state_held() === reencoded, "both transfers must load identically");

// The same turn where the engine had its first month ready, or had played on beyond it: those months are not played
// again, the rest and their stop checks are, and it ends on the same bytes. What came to nothing leaves the turn as it was.
{
  const require = createRequire(import.meta.url), file = join(typedDir(), "engine_rs.js");
  delete require.cache[require.resolve(file)];
  const second = require(file);
  assert.ok(second !== rs);
  const all = months;
  let guess = opened;   // (the engine outlives the page: a page opened later must number its months past the last one's)
  for (const [how, own, onward, seenThen = [], seenNow = []] of [
    // [what happened, months lane 0 plays, how far lane 1 is let go, the cards seen then and now]
    ["ready", all - 1, 1], ["dropped", all, 1], ["taken by another", all, 1],
    ["the whole turn", 0, 3], ["part of a turn", all - 2, 2],
    ["the whole turn, a card seen since", 0, 3, [], ["loi:none"]],
    ["the whole turn, on cards not seen", all - 1, 3, ["loi:none"], []],
  ]) {
    const waiting = new Map(), runs = [0, 0], exports = [0, 0];
    let line = null;
    const lane = (E, no) => async (name, a, b, n, read) => {
      if (name === "month_drop") return "";
      if (name === "month_run_held" && no === 1) {
        const { guess: at } = JSON.parse(a);
        assert.ok(at > guess, "months ahead are numbered upwards from the clock");
        guess = at;
        if (runs[1] >= onward) { E.state_release(); return new Promise(() => {}); }   // (still under way when the click comes)
      }
      if (name === "month_run_held") runs[no]++;
      if (name === "state_held") exports[no]++;
      if (name === "state_lend" && no === 0) return "error: no call state_lend";
      if (name === "state_lend") { if (b) { assert.equal(b[0], "+"); waiting.delete(b.slice(1)); } else waiting.clear(); waiting.set(a, E.state_held()); return ""; }
      if (name === "state_drop") { E.state_release(); return ""; }
      if (name === "state_take") {
        const found = waiting.get(a);
        if (!found || how === "taken by another") return "error: no such state passed";
        waiting.delete(a);
        return E.state_hold(found);
      }
      return name === "iface_call" ? E.iface_call(a, b, read) : E[name](a, n);
    };
    forgetLaneTown(0); forgetLaneTown(1);
    nativeHeld.set(null);
    const from = decode(start), table = JSON.parse(p), adjacency = JSON.parse(adj);
    assert.ok(sameMonthAhead(from));
    line = new MonthsAhead(from, table, adjacency, seenThen, lane(second, 1), lane(rs, 0), async (name, a, b) => name === "state_held" ? waiting.get(b) : "");
    await line.first();
    while ((line.landed().further?.months ?? 1) < Math.min(onward, all)) await new Promise(r => setTimeout(r, 1));
    await new Promise(r => setTimeout(r, 5));
    const ahead = how === "dropped" ? null : line.landed();
    line.drop();
    assert.equal(ahead?.further?.months ?? 1, onward > 1 ? Math.min(onward, all) : 1);
    const turn = await nativeSpan(from, table, Object.keys(table), adjacency, 3, seenNow, lane(rs, 0), undefined, ahead);
    assert.deepEqual([turn.months, turn.key], [all, expectedStop?.key]);
    assert.ok(rs.state_held() === text, `${how}: the same bytes`);
    assert.deepEqual(turn.s, decode(text));
    assert.deepEqual(runs, [own, Math.min(onward, all)], how);
  }
  console.log("A turn that starts from the months ahead ends on the same bytes");
}
