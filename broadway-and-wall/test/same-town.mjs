// THE SAME SEED MAKES THE SAME TOWN IN EVERY BROWSER, AND AN OLD SAVE'S TOWN CAN BE CUT AGAIN IN ANY (src/citygen/maths.mjs).
//
// Node and the Chrome found here are two versions of one JavaScript engine, and their Math.sin, exp and the rest differ in
// the last digit. This cuts towns in both and holds every lot, street, building and drawing to be the same bytes, and the
// lots to be the ones kept in test/same-town.json, so that a browser which is neither can be held to them too.
//
//   node test/same-town.mjs            # ~40 s; BW_CHROME=<path> to pick a browser
//   node test/same-town.mjs --write    # keep new lots, after a change that means to move the town (raise CITY_PLAN with it)
//
// What it holds:
//   1. src/citygen calls none of the browser's own Math that browsers disagree on, and no `**`
//   2. the fixed routines give the answers kept, on 20,000 arguments each
//   3. new towns of every size, whole Manhattan, and six larger towns of plan 24 are the same in Node, in Chrome and as kept
//   4. a town of an older plan, cut with one browser's own Math, comes out the same in the other from its list of
//      differences, and the list kept from Chromium 159 (test/same-town-old.json) still gives its town.
//      RED HERE: a change added, dropped or moved a maths call in the path of an old town. Put it behind the plan.
//   5. no maths call is made from inside a sort, whose order of asking browsers differ on
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { buildSync } from "esbuild";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

const APP = fileURLToPath(new URL("../", import.meta.url)), WRITE = process.argv.includes("--write");
const KEPT = join(APP, "test/same-town.json"), OLD = join(APP, "test/same-town-old.json");

// 1. the source
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
for (const f of readdirSync(join(APP, "src/citygen")).filter((x) => x.endsWith(".mjs"))) {
  const code = strip(readFileSync(join(APP, "src/citygen", f), "utf8"));
  const own = [...code.matchAll(/\bMath\.(?!abs|ceil|floor|round|trunc|sign|min|max|sqrt|imul|fround|clz32|PI|SQRT|random)\w+/g)].map((m) => m[0]);
  const powers = [...code.matchAll(/[\w)\]]+\s*\*\*\s*[\w(]+/g)].map((m) => m[0]).filter((x) => !/^\d+\s*\*\*\s*\d+$/.test(x));
  assert.deepEqual([...own, ...powers], [], `${f}: the browser's own maths. Use TM (src/citygen/maths.mjs)`);
}

// what both run: one worker's share of the towns
const SHARE = `
import { makeCity } from "@/citygen/index.mjs";
import { FIXED } from "@/citygen/maths.mjs";
import { lotPrints } from "@/state/townKeep";
import { normalizeParcels } from "@/shared/parcels";
const print = (t) => { let a = 2166136261, b = 5381; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) ^ c; } return (a >>> 0).toString(36) + "-" + (b >>> 0).toString(36); };
const cut = ([island, seed, size, density, streets, planV], maths) => {
  const c = makeCity(island, seed, { size, density, streets, planV, maths });
  const { mathsDiffs, stats, ...all } = c, drawn = print(JSON.stringify(all));
  return { lots: Object.keys(c.parcels).length, print: print(lotPrints(normalizeParcels(c.parcels), c.adjacency).join()), drawn, list: mathsDiffs && btoa(Array.from(mathsDiffs, (x) => String.fromCharCode(x)).join("")) };
};
const bytes = (b64) => Uint8Array.from(atob(b64), (x) => x.charCodeAt(0));
globalThis.job = ({ town, list }) => {
  if (town !== "routines") return cut(town, list && bytes(list));
  let s = 7; const r = () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6D2B79F5 | 0; return (s >>> 0) / 4294967296; };
  const args = { sin: () => [(r() - 0.5) * 60], cos: () => [(r() - 0.5) * 60], tan: () => [(r() - 0.5) * 3], exp: () => [r() * 720 - 700], log: () => [r() * 1e6 + 1e-9],
    pow: () => [r() * 1000, (r() - 0.5) * 20], hypot: () => [(r() - 0.5) * 4000, (r() - 0.5) * 900], atan2: () => [r() - 0.5, r() - 0.5], acos: () => [r() * 2 - 1] };
  return Object.fromEntries(Object.entries(args).map(([k, arg]) => { const out = []; for (let i = 0; i < 20000; i++) out.push(FIXED[k](...arg())); return [k, print(out.join())]; }));
};
globalThis.asksInSorts = (town) => {
  let sorting = 0, calls = 0; const sort = Array.prototype.sort, own = {};
  Array.prototype.sort = function (f) { sorting++; try { return sort.call(this, f); } finally { sorting--; } };
  for (const k of Object.keys(FIXED)) { const f = own[k] = Math[k]; Math[k] = (a, b) => { if (sorting) calls++; return b === undefined ? f(a) : f(a, b); }; }
  try { cut(town); } finally { Array.prototype.sort = sort; Object.assign(Math, own); }
  return calls;
};`;
const code = buildSync({ stdin: { contents: SHARE, resolveDir: APP, loader: "ts" }, bundle: true, format: "iife", write: false, alias: { "@": join(APP, "src") },
  define: { "import.meta.url": '"file:///town"' }, external: ["node:fs/promises"] }).outputFiles[0].text;

// 3 and 4: the towns (the older plans' first, then cut again in the other from the list each gives)
const SIZES = ["hamlet", "town", "city", "metro", "giant", "world"], DEVS = ["village", "metropolis"];
const NEW = [...SIZES.flatMap((size, i) => (size === "world" ? [1, 2] : [1, 2, 3, 4]).map((n) => ["somewhere", 1000 * i + 7 * n, size, DEVS[n % 2], "natural"])),
  ["manhattan-island", 3, "island", "metropolis"],
  // the towns plan 25 changed, as plan 24 cut them: the saves made in between
  ...[["metro", 3007], ["metro", 3014], ["giant", 4007], ["giant", 4014], ["world", 5007], ["world", 5014]].map(([size, seed], i) => ["somewhere", seed, size, DEVS[1 - i % 2], "natural", 24])];
const OLDER = [["somewhere", 7, "hamlet", "village", "natural", 23], ["somewhere", 9, "town", "metropolis", "natural", 23], ["somewhere", 1703, "hamlet", "village", undefined, 21],
  ["somewhere", 5, "hamlet", "village", undefined, 1], ["somewhere", 8, "city", "village", "natural", 23], ["somewhere", 33, "hamlet", "metropolis", undefined, 11]];
// the longest first, each worker taking the next
const jobs = [{ town: "routines" }, ...[...NEW].reverse().map((town) => ({ town })), ...OLDER.map((town) => ({ town }))];

/** Every job done in Node, two at a time. */
async function inNode(list) {
  const out = []; let next = 0;
  await Promise.all([0, 1].map(async () => {
    const w = new Worker(`${code}; require("node:worker_threads").parentPort.on("message", (j) => { try { require("node:worker_threads").parentPort.postMessage({ r: j.sorts ? asksInSorts(j.town) : job(j) }); } catch (e) { require("node:worker_threads").parentPort.postMessage({ e: String(e.stack) }); } });`, { eval: true });
    while (next < list.length) {
      const i = next++;
      const a = await new Promise((ok, no) => { w.once("message", ok); w.once("error", no); w.postMessage(list[i]); w.removeAllListeners("error"); w.once("error", no); });
      if (a.e) throw new Error(a.e);
      out[i] = a.r;
    }
    await w.terminate();
  }));
  return out;
}
const CHROME = process.env.BW_CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/opt/pw-browsers/chromium",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((p) => existsSync(p));
assert(CHROME, "no Chrome found; set BW_CHROME");
/** The same in Chrome, two at a time: a page that takes the list, works through it and posts it back. */
async function inChrome(list) {
  const profile = mkdtempSync(join(tmpdir(), "bw-same-"));
  const { promise, resolve, reject } = Promise.withResolvers();
  const page = `<script>(async () => {
    const list = await (await fetch("jobs")).json(), out = []; let next = 0;
    await Promise.all([0, 1].map(async () => { const w = new Worker("town.js");
      while (next < list.length) { const i = next++; w.postMessage(list[i]); const a = await new Promise((ok, no) => { w.onmessage = (e) => ok(e.data); w.onerror = (e) => no(e.message); }); if (a.e) throw a.e; out[i] = a.r; } }));
    return { out, version: navigator.userAgent.match(/Chrome\\/([\\d.]+)/)?.[1] };
  })().catch((e) => ({ error: String(e) })).then((r) => fetch("done", { method: "POST", body: JSON.stringify(r) }));</script>`;
  const server = createServer((q, r) => {
    if (q.url === "/") r.writeHead(200, { "Content-Type": "text/html" }).end(page);
    else if (q.url === "/jobs") r.end(JSON.stringify(list));
    else if (q.url === "/town.js") r.writeHead(200, { "Content-Type": "text/javascript" }).end(`${code}; onmessage = (e) => { try { postMessage({ r: job(e.data) }); } catch (x) { postMessage({ e: String(x.stack) }); } };`);
    else if (q.url === "/done") { let s = ""; q.setEncoding("utf8").on("data", (d) => { s += d; }).on("end", () => { r.end(); const a = JSON.parse(s); if (a.error) reject(new Error(a.error)); else resolve(a); }); }
    else r.writeHead(404).end();
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const child = spawn(CHROME, ["--headless=new", "--no-sandbox", "--no-first-run", "--disable-background-networking", `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/`], { stdio: "ignore", detached: true });
  child.once("exit", (c) => reject(new Error(`the browser stopped (${c})`)));
  const late = setTimeout(() => reject(new Error("the browser took over four minutes")), 240_000);
  try { return await promise; } finally {
    clearTimeout(late); server.close(); server.closeAllConnections();
    try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ }
    rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}

const t0 = Date.now(), since = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
const [node, chrome] = await Promise.all([inNode(jobs), inChrome(jobs)]);
const is = (i, r) => ({ ...r, list: undefined }), name = (t) => t.filter((x) => x !== undefined).join(" ");
const got = { routines: node[0], towns: Object.fromEntries(NEW.map((t) => { const r = node[jobs.findIndex((j) => j.town === t)]; return [name(t), [r.lots, r.print]]; })) };
if (WRITE) writeFileSync(KEPT, JSON.stringify(got, null, 1) + "\n");
const kept = JSON.parse(readFileSync(KEPT, "utf8"));

assert.deepEqual(chrome.out[0], node[0], "the fixed routines differ between Node and Chrome");
assert.deepEqual(node[0], kept.routines, "the fixed routines give other answers than those kept");
for (const [i, { town }] of jobs.entries()) if (NEW.includes(town)) assert.deepEqual(is(i, chrome.out[i]), is(i, node[i]), `${name(town)}: Chrome's town is not Node's`);
assert.deepEqual(got.towns, kept.towns, "a new town has other lots than those kept. Meant? raise CITY_PLAN, then --write");
console.log(`same-town: ${NEW.length} new towns the same in Node ${process.versions.node} and Chrome ${chrome.version}, and as kept (${since()})`);

// 4. each one's old towns, from its list, in the other
const old = OLDER.map((town) => jobs.findIndex((j) => j.town === town));
if (WRITE && process.argv.includes("--old")) writeFileSync(OLD, JSON.stringify(old.slice(0, 1).concat(old.slice(2, 4)).map((i) => ({ town: jobs[i].town, from: `Chrome ${chrome.version}`, ...chrome.out[i] })), null, 1) + "\n");
const stored = JSON.parse(readFileSync(OLD, "utf8"));
const again = (from) => old.map((i) => ({ town: jobs[i].town, list: from[i].list }));
const [n2, c2, sorts] = await Promise.all([inNode([...again(chrome.out), ...stored.map(({ town, list }) => ({ town, list }))]), inChrome(again(node)), inNode([OLDER[0], OLDER[2], OLDER[5]].map((town) => ({ town, sorts: true })))]);
old.forEach((i, k) => {
  assert.deepEqual(is(k, n2[k]), is(k, chrome.out[i]), `${name(jobs[i].town)}: Chrome's old town, cut again in Node from its list`);
  assert.deepEqual(is(k, c2.out[k]), is(k, node[i]), `${name(jobs[i].town)}: Node's old town, cut again in Chrome from its list`);
});
stored.forEach((s, k) => { const { lots, print } = n2[old.length + k]; assert.deepEqual([lots, print], [s.lots, s.print], `${name(s.town)}: the old town kept from ${s.from}, from its list`); });
const moved = old.filter((i) => chrome.out[i].drawn !== node[i].drawn).length;
console.log(`same-town: ${old.length} old towns cut again from their lists, each in the other (${moved} of them differ between the two without), and ${stored.length} kept ones (${since()})`);
assert.deepEqual(sorts, [0, 0, 0], "a maths call made from inside a sort: use TM.sortBy (src/citygen/maths.mjs)");
console.log("same-town: PASS");
