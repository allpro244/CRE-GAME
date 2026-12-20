// Exercise the real page script with an accelerated clock and simulated
// store and Godot replies. No GPU timings are measured here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { transformSync } from "esbuild";

const source = readFileSync(new URL("../../../src/godot/bench.ts", import.meta.url), "utf8");
const { code } = transformSync(source, { loader: "ts", format: "cjs" });

async function run(fail = false, mode = "full", overhead = 1500) {
  const doc = Object.assign(new EventTarget(), {
    head: { appendChild() {} }, body: {}, createElement: () => ({}),
  });
  const reply = detail => doc.dispatchEvent(new CustomEvent("message", { detail }));
  const state = {
    phase: "menu", page: "none", parcels: { one: {} },
    startRun() {
      state.game = { month: 0 };
      reply({ t: "bench-built", ms: 32655 });
    },
    setAlertsOff() {}, setPage(p) { state.page = p; }, openProperty() {},
    advance() { state.game = { month: state.game.month + 1 }; },
    advanceYear() { state.game = { month: state.game.month + 12 }; },
    advanceUntil() { state.game = { month: state.game.month + 1 }; },
  };
  const store = { getState: () => state, setState: Object.assign.bind(null, state), subscribe: () => () => {} };
  let now = 0;
  const ctx = {
    module: {}, require(id) { assert.equal(id, "@/state/store"); return { useStore: store }; },
    location: { search: "?bench=1&bsize=giant&bdev=metropolis&bcam=" + mode },
    // Native simClient exposes no worker helper query.
    window: Object.assign(new EventTarget(), { __sim: { where: () => "none", waited: () => 0, engine: () => "native" } }),
    document: doc, navigator: { hardwareConcurrency: 16 }, URLSearchParams,
    performance: { now: () => now, getEntriesByType: () => [] },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame(fn) { if (fn.name !== "tick") queueMicrotask(fn); },
    setTimeout(fn, ms) { if (ms < 60000) { now += ms; queueMicrotask(fn); } },
  };
  vm.runInNewContext(code, ctx);
  return new Promise(resolve => ctx.module.exports.runBench(m => {
    if (m.t === "bench-seg" && !m.on) reply({ t: "bench-seg-done", name: m.name, stats: {} });
    if (m.t === "bench-cam") {
      if (mode === "graphics") now += m.secs * 1000 + overhead;
      if (fail) throw Error("camera failure");
      reply({ t: "bench-done", id: m.id, stats: {} });
    }
    if (m.t === "bench-save" && !m.partial) { reply({ t: "bench-saved" }); resolve(m.page); }
  }));
}
const result = await run();
assert.equal(result.error, undefined);
assert.equal(result.startup.godot_city_build_ms, 32655);
for (const q of ["low","medium","high","max","extreme","ultra"]) {
  for (const pass of ["pan","zoom","orbit","flylow"]) {
    assert(result.camera.some(c => c.q === q && c.pass === pass && !c.off.length && c.godot));
  }
}
assert.deepEqual(Array.from(result.checkpoints, c => c.target_year), [1,10,20]);
const partial = await run(true);
assert.match(partial.error, /camera failure/);
assert.equal(partial.startup.godot_city_build_ms, 32655);
console.log("PASS native bench startup, six presets, camera passes, checkpoints and failure recovery");

const graphics = await run(false, "graphics");
assert.equal(graphics.error, undefined);
assert.equal(graphics.camera.length, 36);
assert.equal(graphics.checkpoints.length, 0);
assert.equal(graphics.camera.reduce((sum, c) => sum + c.secs, 0), 594);
assert(graphics.total_min >= 10 && graphics.total_min <= 13.5);
for (const q of ["low","medium","high","max","extreme","ultra"]) {
  for (const [pass, secs] of Object.entries({ pan: 16, zoom: 12, orbit: 15, flylow: 30 })) {
    assert(graphics.camera.some(c => c.q === q && c.pass === pass && c.secs === secs && !c.off.length && c.godot));
  }
}
assert.deepEqual(graphics.camera.flatMap(c => c.off).join(","), "life,shadows,sdfgi,buildings,streets,shadows");
const slow = await run(false, "graphics", 15000);
assert(slow.time_limited && slow.camera.length > 0 && slow.camera.length < 36);
assert.equal(slow.checkpoints.length, 0);
console.log("PASS graphics cycles, diagnostics, no economic checkpoints, slow-run cutoff");
