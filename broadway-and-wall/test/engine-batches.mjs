// Run with node test/engine-batches.mjs. Exercise the real page client with
// an in-memory WebView, including a shell without grouped reads.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const sent = [];
globalThis.document = new EventTarget();
globalThis.post = m => sent.push(m);
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../src/godot/engineClient.ts", import.meta.url))],
  bundle: true, write: false, platform: "node", format: "esm",
  plugins: [{ name: "capture", setup(b) {
    b.onResolve({ filter: /^\.\/bridge$/ }, () => ({ path: "bridge", namespace: "test" }));
    b.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "export const godotSend = globalThis.post" }));
  } }],
});
const { nativeEngine } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const send = message => document.dispatchEvent(new CustomEvent("message", { detail: JSON.stringify(message) }));
const read = b => nativeEngine.call("iface_call", "appraise", b, 0, true);
const answer = ({ id, b }) => ({ t: "eng-r", id, out: b });

send({ t: "eng-ready", on: true });
const single = read("legacy");
assert.equal(sent[0].t, "eng");
send(answer(sent.shift()));
assert.equal(await single, "legacy");

send({ t: "eng-ready", on: true, batchReads: true });
const inputs = Array.from({ length: 66 }, (_, i) => JSON.stringify([i, 'a "quote"\n🌇']));
const results = Promise.all(inputs.map(read));
const action = nativeEngine.call("iface_call", "approachOwner", "action");
assert.deepEqual(sent.map(m => m.t), ["eng-reads", "eng-reads", "eng"]);
assert.deepEqual(sent.slice(0, 2).map(m => m.calls.length), [64, 2]);
const replies = sent.splice(0, 2).flatMap(m => m.calls.map(s => answer(JSON.parse(s))));
send({ t: "eng-results", replies: replies.reverse() });
send(answer(sent.shift()));
assert.deepEqual(await results, inputs);
assert.equal(await action, "action");

// a long answer in parts, posted as objects (shell.gd _send_raw): joined in order, two answers in between each other,
// and the rest of an answer to a page that has since reloaded (its job never completes) answers nobody
const longs = [nativeEngine.call("state_held"), nativeEngine.call("state_held", "", "", 0, false, 1)];
const [one, two] = sent.splice(0, 2);
assert.equal(one.parts && two.parts, true);
assert.equal(JSON.stringify(two).slice(0, 80).includes('"lane":1'), true);
const post = detail => document.dispatchEvent(new CustomEvent("message", { detail }));
const texts = ['{"a":"\u2212 é"}', "second"];
const part = (id, job, text, k, of) => post({ t: "eng-part", id, job, k, of, s: text.slice(Math.ceil(text.length / of) * k, Math.ceil(text.length / of) * (k + 1)) });
for (let k = 0; k < 3; k++) {
  if (k) part(one.id, 5, "an old page's answer", k, 3);
  part(one.id, 8, texts[0], k, 3);
  part(two.id, 9, texts[1], k, 3);
}
assert.deepEqual(await Promise.all(longs), texts);

const good = read("ok");
const bad = read("bad");
await Promise.resolve();
const [first, second] = sent.shift().calls.map(s => JSON.parse(s));
send({ t: "eng-results", replies: [answer(first), { t: "eng-r", id: second.id, err: "refused" }] });
await assert.rejects(bad, /refused/);
assert.equal(await good, "ok");
assert.equal(sent.length, 0);
console.log("PASS grouped reads, action ordering, errors and legacy shells");
