// A SAVE THAT CANNOT BE OPENED SAYS WHY, and a file with no game in it never reaches the list (src/state/saves.ts
// importSaveText, src/shared/save.ts versionRefusal). A good file gets as far as the save store, which node has not got.
//
//   node test/save-refusals.mjs          # ~1 s
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const code = buildSync({ stdin: { contents: `export { importSaveText } from "@/state/saves"; export { SAVE_V, versionRefusal } from "@/shared/save";`, resolveDir: ".", loader: "ts" },
  bundle: true, write: false, format: "esm", platform: "node", alias: { "@": "./src" }, logLevel: "error" }).outputFiles[0].text;
const { importSaveText, SAVE_V, versionRefusal } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const g = { v: SAVE_V, month: 12, cash: 5e6, seed: 7, holdings: {}, econ: {} };
const file = (state, kind = "broadway-and-wall-save") => JSON.stringify({ kind, v: 1, state });
const err = async (text) => (await importSaveText(text, "x")).err;

assert.equal(await err("{"), "Cannot read that file.");
assert.equal(await err(file(g, "other")), "Not a Broadway & Wall save.");
assert.equal(await err(file(undefined)), "Not a Broadway & Wall save.");
const { month, cash, seed, holdings, econ, ...none } = g;
for (const bad of [{}, none, { ...g, month: undefined }, { ...g, month: 1.5 }, { ...g, month: -1 }, { ...g, cash: "5" }, { ...g, holdings: null }, { ...g, econ: 3 }])
  assert.equal(await err(file(bad)), "That save file is damaged or incomplete.");
assert.match(await err(file({ ...g, v: SAVE_V - 1 })), /older version/);
assert.match(await err(file({ ...g, v: SAVE_V + 1 })), /newer version/);
await assert.rejects(importSaveText(file(g), "x"), /indexedDB/, "a good file is written");
assert.equal(versionRefusal(SAVE_V), null);
assert.match(versionRefusal(undefined), /older/);
// the version is the engine's: load_save opens no other
assert.match(readFileSync("engine-rs/src/creation/load.rs", "utf8"), new RegExp(`s\\.v\\.0 != ${SAVE_V}\\.0`));
console.log("save-refusals: ok");
