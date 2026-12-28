// Run with node test/native-gameplay.mjs. The interface must render safely before
// native answers arrive. A miss must never pick up another parcel's financials.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../src/", import.meta.url));
process.env.BW_NATIVE_READS = "1";
const result = buildSync({
  stdin: { contents: `
    export * from "@/iface/runtime";
    export { propertyIncome } from "@/ui/panels/propertyIncome";
    export { resolveRec, inPlace, appraise } from "@/iface/gen/value";
    export { nextCovenantTestMonth } from "@/shared/debt";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root },
});
const api = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64"));
for (let m = 0; m < 1200; ++m) {
  const test = api.nextCovenantTestMonth(m);
  // (the month on screen has been played, its tests with it)
  assert(test > m && test <= m + 3 && [2, 5, 8, 11].includes(test % 12));
}
// No test before the loan's test-free months are over: the first year, or longer on a construction takeout.
const note = { sweep: false, originM: 19 };
assert.equal(api.nextCovenantTestMonth(23, { ...note, holidayUntilM: 56 }), 56);
assert.equal(api.nextCovenantTestMonth(23, note), 32);
assert.equal(api.nextCovenantTestMonth(23, { ...note, testM: 12, holidayUntilM: 57 }), 59);
assert.equal(api.nextCovenantTestMonth(60, { ...note, holidayUntilM: 56 }), 62);
// In a December already played, the next December test is a year away.
assert.equal(api.nextCovenantTestMonth(59, { ...note, testM: 12 }), 71);
const town = { A: { bbl: "A" }, B: { bbl: "B" } };
const game = { month: 0 };
const lane = { town: async () => {}, held: () => game };
const fill = () => api.nativeReadsFill(game, town, null, async (op, name, args) => {
  const [bbl] = JSON.parse(args);
  const answer = name === "resolveRec" ? town[bbl] : { noi: bbl === "A" ? 18000 : 42000 };
  return "{}\u0001" + JSON.stringify(answer);
}, lane);
api.nativeReadsTown(town, null, () => 0);
for (const bbl of ["A", "B"]) {
  assert.equal(api.resolveRec(town, game, bbl), null);
  await fill();
  const rec = api.resolveRec(town, game, bbl);
  assert.equal(rec.bbl, bbl);
  assert.equal(api.inPlace(rec, game, bbl, 123000).noi, 0);
  await fill();
  assert.equal(api.inPlace(rec, game, bbl, 123000).noi, bbl === "A" ? 18000 : 42000);
}
const other = { ...town };
api.nativeReadsTown(other, null, () => 0);
assert.equal(api.resolveRec(other, { month: 0 }, "A"), null);
console.log("PASS 1,200 covenant dates, distinct listing records and NOI, town reset");

// Viewing both files must not make each later bid refresh both of them.
// A visible file can use its last answer while its new one is pending.
api.nativeReadsTown(town, null, () => 0);
api.resolveRec(town, game, "A");
api.resolveRec(town, game, "B");
await fill();
assert.equal(api.nativeReadsStats().wanted, 0);
const next = { ...game, month: 1 };
const calls = [];
const refresh = () => api.nativeReadsFill(next, town, null, async (_op, name, args) => {
  const [bbl] = JSON.parse(args);
  calls.push([name, bbl]);
  return "{}\u0001" + JSON.stringify({ bbl, month: next.month });
}, { town: async () => {}, held: () => next });
await refresh();
assert.deepEqual(calls, []);
const readB = () => api.withReadStatus(() => api.resolveRec(town, next, "B"));
const previous = readB();
assert.equal(previous.value.bbl, "B");
assert.equal(previous.pending, true);
api.resolveRec(town, next, "B");
await refresh();
assert.deepEqual(calls, [["resolveRec", "B"]]);
assert.equal(readB().pending, false);
assert.equal(readB().value.month, 1);
console.log("PASS refresh only requested reads once per state");

// The fast decoder must return the same types, bytes and special numbers.
const columns = { nested: [{ data: new Float64Array([1.25, -2, Infinity, NaN]) }],
  empty: new Uint32Array(0), sub: new Int16Array([1, -2, 3]).subarray(1), label: "__ta" };
assert.deepEqual(api.parseEngineJson(JSON.stringify(columns, api.replacer)), columns);
for (const value of [columns, [columns, "\0NaN", "\0Infinity", "\0-Infinity"], null, { key: 42 }]) {
  const wire = JSON.stringify(value, api.replacer);
  assert.deepEqual(api.parseEngineJson(wire), JSON.parse(wire, api.reviver));
}
console.log("PASS native reply decoding");

// The month ahead can reuse only the engine's most recent immutable snapshot.
// Whitespace distinguishes the original text from a fresh serialization.
const raw = '{ "month": 1, "negs": {"a":{"clock":"owner","T":null}} }';
const fromEngine = api.decodeNativeState(raw);
assert.equal(fromEngine.negs.a.T, Infinity);
assert.equal(api.nativeStateText(fromEngine), raw);
assert.equal(JSON.parse(api.nativeStateText({ ...fromEngine, month: 2 })).month, 2);
const legacy = api.decodeNativeState('{"rivals":[{"coldHolders":["a"]}],"negs":{"a":{"clock":"owner"}}}');
assert.deepEqual(JSON.parse(api.nativeStateText(legacy)), { rivals: [{}], negs: { a: { clock: "owner", T: null } } });
assert.equal(api.nativeStateText(fromEngine), JSON.stringify(fromEngine, api.replacer));
console.log("PASS snapshot reuse, replacement and legacy fixups");

// An appraisal band depends on its exact lot and value, while a lot record
// (tested above) must refresh even when its arguments are unchanged.
api.ifaceState(next);
api.appraise("A", 1000);
await api.nativeReadsFill(next, town, null, async () => '{}\u0001{"lo":950,"mid":1000,"hi":1050}', {
  town: async () => {}, held: () => next,
});
api.ifaceState({ ...next, month: 2 });
assert.equal(api.appraise("A", 1000).mid, 1000);
assert.equal(api.nativeReadsStats().wanted, 0);
assert.equal(api.appraise("A", 2000).mid, 0);
assert.equal(api.appraise("B", 1000).mid, 0);
assert.equal(api.nativeReadsStats().wanted, 2);
console.log("PASS reuse only complete matching appraisal inputs");

// The owned and disclosed income cards share this read, including their unavailable state.
api.nativeReadsReset();
const deed = { bbl: "A" };
const book = { month: 3, econ: {}, holdings: { A: deed } };
const statement = (s) => api.propertyIncome(s, town.A, deed);
const answerIncome = async (s, result) => {
  const requested = [];
  await api.nativeReadsFill(s, town, null, async (_op, name, args) => {
    const [bbl, basis] = JSON.parse(args);
    requested.push([name, bbl, basis]);
    return "{}\u0001" + JSON.stringify(result(basis));
  }, { town: async () => {}, held: () => s });
  assert.deepEqual(requested, [["operatingStatement", "A", "contract"], ["operatingStatement", "A", s.month]]);
};
api.ifaceState(null);
assert.equal(statement(book), null, "no engine state is not a zero statement");
api.ifaceState(book);
assert.equal(statement(book), null, "pending statement");
await answerIncome(book, basis => basis === "contract" ? { noi: 18000 } : { noi: -2000, freeRent: 21000 });
assert.equal(statement(book).os.noi, 18000);
assert.equal(statement(book).cash.freeRent, 21000);
const later = { ...book, month: 4 };
api.ifaceState(later);
assert.equal(statement(later), null, "do not reuse last month's statement");
await answerIncome(later, () => ({ noi: 0 }));
assert.equal(statement(later).os.noi, 0, "a real zero is valid");
const missing = { ...book, month: 5 };
api.ifaceState(missing);
assert.equal(statement(missing), null);
await answerIncome(missing, () => null);
assert.equal(statement(missing), null, "missing deed");
console.log("PASS property income basis, unavailable and stale responses, real zero");
