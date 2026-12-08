// WHAT ONE AUTOSAVE COSTS IN A REAL BROWSER — IndexedDB is not in Node.
//
// Takes a grown campaign cached by tools/save-size.mjs (--cache, structured-
// clone bytes), hands it to headless Chrome/Edge as the store holds it, and
// times what saveGame does: the synchronous `put` (the structured clone the
// page's thread pays) and the whole write until the transaction commits.
//
//   node tools/save-write-probe.mjs <state.v8> [--runs 5]
//   BW_CHROME=/usr/bin/google-chrome node tools/save-write-probe.mjs …
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import v8 from "node:v8";

const argv = process.argv.slice(2);
const file = argv[0];
const runs = Number(argv[argv.indexOf("--runs") + 1] || 5) || 5;
const CHROME = process.env.BW_CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/chromium", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((p) => existsSync(p));
if (!file || !CHROME) { console.log("usage: node tools/save-write-probe.mjs <state.v8>  (needs Chrome: BW_CHROME)"); process.exit(2); }

// The state as JSON with typed columns as base64 — the same spelling exportSaveText uses.
const state = v8.deserialize(readFileSync(file));
const body = JSON.stringify(state, (_k, val) => (ArrayBuffer.isView(val)
  ? { __ta: val.constructor.name, b64: Buffer.from(val.buffer, val.byteOffset, val.byteLength).toString("base64") }
  : val));
const page = `<!doctype html><script>
const TA = { Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array, Uint8ClampedArray };
window.probe = async (runs) => {
  const text = await (await fetch("/state.json")).text();
  const s = JSON.parse(text, (_k, v) => {
    if (v && typeof v === "object" && typeof v.__ta === "string") { const b = atob(v.b64); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new TA[v.__ta](u.buffer); }
    return v;
  });
  const db = await new Promise((ok, no) => { const r = indexedDB.open("probe", 1); r.onupgradeneeded = () => r.result.createObjectStore("saves"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const out = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now(); let sync = 0;
    await new Promise((ok, no) => {
      const t = db.transaction("saves", "readwrite");
      const t1 = performance.now();
      t.objectStore("saves").put({ state: s, savedAt: Date.now() }, "auto");
      sync = performance.now() - t1;
      t.oncomplete = ok; t.onabort = () => no(t.error);
    });
    out.push({ sync: Math.round(sync), total: Math.round(performance.now() - t0) });
  }
  let t = performance.now(); structuredClone(s); const clone = Math.round(performance.now() - t);
  // The Saves list as listSaves read it before save.ts kept a meta store: a
  // cursor over every save, each one's whole campaign read back to show its
  // month. An autosave, five yearly rewind points and one named save: seven.
  for (let i = 1; i < 7; i++) await new Promise((ok) => { const t = db.transaction("saves", "readwrite"); t.objectStore("saves").put({ state: s, savedAt: Date.now() }, "slot" + i); t.oncomplete = ok; });
  t = performance.now();
  const months = await new Promise((ok) => { const ms = []; const r = db.transaction("saves").objectStore("saves").openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return ok(ms); ms.push(c.value.state.month); c.continue(); }; });
  const listAll = Math.round(performance.now() - t);
  return { out, clone, listAll, listed: months.length, mb: +(text.length / 1e6).toFixed(2) };
};
</script>`;
const server = createServer((req, res) => {
  if (req.url === "/state.json") { res.writeHead(200, { "content-type": "application/json" }); res.end(body); return; }
  res.writeHead(200, { "content-type": "text/html" }); res.end(page);
}).listen(0);
const httpPort = server.address().port;
const port = 9300 + Math.floor((Date.now() / 7 + process.pid * 37) % 600);
const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", `--user-data-dir=${mkdtempSync(join(tmpdir(), "saveprobe-"))}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (code, msg) => { console.log(msg); chrome.kill(); server.close(); process.exit(code); };
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch { /* not up */ } if (!wsUrl) await sleep(150); }
if (!wsUrl) done(1, "browser did not start");
const ws = new WebSocket(wsUrl);
await new Promise((res) => { ws.onopen = res; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } };
const send = (method, params = {}) => new Promise((res) => { const n = ++id; pending.set(n, (m) => res(m.result ?? m)); ws.send(JSON.stringify({ id: n, method, params })); });
await send("Runtime.enable");
await send("Page.navigate", { url: `http://127.0.0.1:${httpPort}/` });
for (let i = 0; i < 40; i++) { const r = await send("Runtime.evaluate", { expression: "typeof window.probe", returnByValue: true }); if (r.result?.value === "function") break; await sleep(150); }
const r = await send("Runtime.evaluate", { expression: `window.probe(${runs})`, awaitPromise: true, returnByValue: true });
const v = r.result?.value;
if (!v) done(1, `probe failed: ${JSON.stringify(r).slice(0, 400)}`);
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
done(0, `save ${v.mb} MB as JSON · structuredClone ${v.clone} ms · put (page thread) median ${med(v.out.map((o) => o.sync))} ms · write to commit median ${med(v.out.map((o) => o.total))} ms · reading ${v.listed} saves whole for the list ${v.listAll} ms · runs ${JSON.stringify(v.out)}`);
