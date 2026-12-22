// TEMPORARY, never merged: plays the packaged Windows game for years through its web view's debugging port, buying as it
// goes, and writes one line a month and a fuller one a year. node play.mjs <mode months|skip|auto> <economy seed> <years> <out.jsonl>
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const [mode, seed, years, out] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5]];
const T0 = Date.now(), say = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0)}s]`, ...a);
const row = (o) => appendFileSync(out, JSON.stringify({ at: Math.round((Date.now() - T0) / 1000), ...o }) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, dead = null, stuck = 0; const waits = new Map();
async function connect() {
  for (let i = 0; i < 90; i++) {
    try {
      const l = await (await fetch("http://127.0.0.1:9222/json")).json();
      const t = l.find((x) => x.type === "page");
      if (t) { ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* not up yet */ }
    await sleep(1000);
  }
  if (!ws) throw Error("no web view on 9222");
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waits.get(m.id)?.(m); waits.delete(m.id); return; }
    if (m.method === "Inspector.targetCrashed") { dead = "the page's process crashed"; say(dead); }
    if (m.method === "Inspector.detached") { dead ??= `detached: ${m.params?.reason}`; say(dead); }
    if (m.method === "Runtime.exceptionThrown") say("PAGE ERROR", JSON.stringify(m.params.exceptionDetails).slice(0, 700));
    if (m.method === "Runtime.consoleAPICalled" && /error|warn/.test(m.params.type)) say("console", JSON.stringify(m.params.args.map((a) => a.value ?? a.description)).slice(0, 500));
  };
  ws.onclose = () => { dead ??= "the debugging socket closed"; say(dead); };
}
const cdp = (method, params = {}, ms = 180000) => new Promise((res, rej) => {
  if (dead) return rej(Error(dead));
  const n = ++id, t = setInterval(() => { if (dead) { clearInterval(t); rej(Error(dead)); } }, 500);
  const k = setTimeout(() => { clearInterval(t); waits.delete(n); rej(Error(`no answer in ${ms / 1000} s: ${method}`)); }, ms);
  waits.set(n, (m) => { clearInterval(t); clearTimeout(k); m.error ? rej(Error(JSON.stringify(m.error))) : res(m.result); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const js = async (expression, ms) => {
  const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, ms);
  if (r.exceptionDetails) throw Error("page: " + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 500));
  return r.result.value;
};
const procs = () => {
  try {
    const o = execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='GodotPanelsTest.exe' or Name='msedgewebview2.exe'\" | ForEach-Object { \"$($_.Name) $([int]($_.PrivatePageCount/1MB)) $([int]($_.WorkingSetSize/1MB)) $($_.ThreadCount)\" }; \"free $([int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1024))\""], { encoding: "utf8", timeout: 60000 });
    const g = {}, w = [];
    for (const l of o.trim().split(/\r?\n/)) { const [n, a, b, c] = l.split(" "); if (n === "free") g.free = +a; else if (n[0] === "G") Object.assign(g, { game: +a, game_ws: +b, threads: +c }); else w.push(+a); }
    return { ...g, page: Math.max(0, ...w), web: w.reduce((x, y) => x + y, 0) };
  } catch (e) { return { procs_err: String(e).slice(0, 120) }; }
};
const S = "window.__bw.getState()";
const heapMB = async () => Math.round(((await cdp("Performance.getMetrics")).metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? 0) / 1048576);
async function year(m) {
  const sizes = await js(`(() => { const g = ${S}.game; const o = {}; let t = 0; for (const k in g) { const n = (JSON.stringify(g[k]) ?? "").length; t += n; if (n > 200000) o[k] = +(n / 1e6).toFixed(2); }
    const e = {}; for (const k in g.econ) { const n = (JSON.stringify(g.econ[k]) ?? "").length; if (n > 200000) e[k] = +(n / 1e6).toFixed(2); }
    return { state_mchars: +(t / 1e6).toFixed(1), fields: o, econ: e, owned: Object.keys(g.holdings).length, cash: Math.round(g.cash / 1e6), over: !!g.gameOver, autosave: ${S}.autosave }; })()`).catch((e) => ({ sizes_err: String(e).slice(0, 200) }));
  const before = await heapMB().catch(() => null);
  await cdp("HeapProfiler.collectGarbage").catch(() => {});
  const r = { year: m / 12, month: m, heap: before, heap_kept: await heapMB().catch(() => null), ...procs(), ...sizes };
  row(r); say("YEAR", JSON.stringify(r));
}
try {
  await connect();
  for (const d of ["Runtime.enable", "Performance.enable", "Inspector.enable"]) await cdp(d);
  await js(`(async () => { const t = Date.now(); while ((!window.__bw || ${S}.phase === "boot") && Date.now() - t < 90000) await new Promise((r) => setTimeout(r, 200)); return ${S}.phase; })()`);
  // the economy's seed is rolled by the page: this run's own, once
  await js(`(() => { const was = crypto.getRandomValues.bind(crypto); let used = false; crypto.getRandomValues = (a) => { if (!used && a instanceof Uint32Array && a.length === 1) { used = true; a[0] = ${seed}; return a; } return was(a); }; })()`);
  const t = Date.now();
  await js(`${S}.startRun("somewhere", "giant", "metropolis", 5000000000, { sandbox: true }, 20261216).then(() => ${S}.phase + " " + (${S}.loadError ?? ""))`, 600000).then((x) => say("opened", x, `${Math.round((Date.now() - t) / 1000)} s`));
  await js(`(() => { const s = ${S}; s.setAlertsOff(true); s.autoLeaseNew?.(true); })()`);
  await sleep(45000);   // the city builds on Godot's side
  await year(0);
  let m = 0, lastYear = 0;
  const pages = ["portfolio", "market", "leasing", "capital", "city", "none"];
  while (m < years * 12) {
    const t0 = Date.now();
    // two buildings a quarter until sixty, for cash; a building sold now and then; its screens opened each year
    if (m % 3 === 0) await js(`(async () => { const s = ${S}, g = s.game, own = Object.keys(g.holdings).length; if (own >= 60) return own;
      const l = [...g.listings].filter((x) => !g.holdings[x.bbl]).sort((a, b) => a.ask - b.ask).slice(${(m / 3) % 5}, ${(m / 3) % 5} + 2);
      for (const x of l) await ${S}.buy(x.bbl, "cash", 0, Math.round(x.ask * 1.5)); return Object.keys(${S}.game.holdings).length; })()`, 240000);
    if (mode === "months") await js(`${S}.advance({ quiet: true })`, 240000);
    else if (mode === "skip") await js(`(async () => { const s = ${S}; (${m} % 48 < 12 ? s.advanceYear : s.advanceUntil)(); const w = (f, n) => new Promise((r) => { const t = Date.now(); const k = () => (f() || Date.now() - t > n ? r() : setTimeout(k, 50)); k(); }); await w(() => ${S}.advancing, 5000); await w(() => !${S}.advancing, 600000); })()`, 660000);
    else await js(`(async () => { const g = ${S}.game.month; ${S}.setAutoplay(2); const t = Date.now(); while (${S}.game.month < g + 3 && Date.now() - t < 240000) { await new Promise((r) => setTimeout(r, 100)); const s = ${S}; if (!s.autoplay) { window.__bw.setState({ yearReviewY: null, yearReviewOpen: false, deliveryCeremony: null, milestoneFlash: null }); s.setAutoplay(2); } } ${S}.setAutoplay(0); })()`, 300000);
    const now = await js(`${S}.game.month`);
    row({ month: now, ms: Date.now() - t0, heap: await heapMB() });
    if (now === m) { say("THE MONTH DID NOT COME BACK", m, JSON.stringify(await js(`({ ticking: ${S}.ticking, advancing: ${S}.advancing, over: ${S}.game.gameOver, err: ${S}.loadError })`))); stuck++; if (stuck > 4) throw Error(`stuck at month ${m}`); } else stuck = 0;
    m = now;
    if (Math.floor(m / 12) > lastYear) { lastYear = Math.floor(m / 12); await year(m); if (lastYear % 2 === 0) for (const p of pages) { await js(`${S}.setPage("${p}")`); await sleep(700); } }
  }
  say("REACHED", m); row({ reached: m });
} catch (e) { say("ENDED", String(e.message ?? e)); row({ ended: String(e.message ?? e), ...procs() }); }
process.exit(0);
