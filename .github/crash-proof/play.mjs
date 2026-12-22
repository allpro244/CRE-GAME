// TEMPORARY, never merged: talks to the packaged game's page through its web view's debugging port.
//   node play.mjs <step>...   ready | town | months:N | desk:page | act | panic | notice:S | none:S | click | close | crash | shot:name | say:js
import { writeFileSync } from "node:fs";
const T0 = Date.now(), say = (...a) => console.log(`  [${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const S = "window.__bw.getState()";
let ws, id = 0, bad = 0; const waits = new Map();
async function connect() {
  for (let i = 0; i < 90; i++) {
    try {
      const l = await (await fetch("http://127.0.0.1:9222/json")).json();
      const t = l.find((x) => x.type === "page" && x.url.includes("index.html")) ?? l.find((x) => x.type === "page");
      if (t) {
        ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waits.get(m.id)?.(m); waits.delete(m.id); }
          if (m.method === "Runtime.exceptionThrown") say("PAGE ERROR", JSON.stringify(m.params.exceptionDetails).slice(0, 400)); };
        const r = await Promise.race([js(`typeof window.__bw`), sleep(5000)]);
        if (r === "object" || r === "function") return;
        ws.close();
      }
    } catch { /* not up yet */ }
    await sleep(1000);
  }
  throw Error("no page on 9222");
}
const cdp = (method, params = {}, ms = 180000) => new Promise((res, rej) => {
  const n = ++id, k = setTimeout(() => rej(Error(`no answer in ${ms / 1000} s: ${method}`)), ms);
  waits.set(n, (m) => { clearTimeout(k); m.error ? rej(Error(JSON.stringify(m.error))) : res(m.result); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const js = async (expression, ms) => {
  const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, ms);
  if (r.exceptionDetails) throw Error("page: " + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 500));
  return r.result.value;
};
const until = async (e, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(e).catch(() => false)) return true; await sleep(300); } return false; };
const ok = (yes, what) => { if (!yes) bad++; say(yes ? "OK" : "NOT SO", what); };
const step = {
  async ready() { ok(await until(`${S}.phase !== "boot"`, 60000), `the page is up: phase ${await js(`${S}.phase`)}`); },
  async town() {
    await js(`${S}.startRun("somewhere", "hamlet", "village", 5000000, {}, 12345), 1`);
    ok(await until(`${S}.phase === "playing" && !!${S}.game`, 120000), `a town is open: ${await js(`${S}.phase + " " + (${S}.loadError ?? "") + " month " + ${S}.game?.month`)}`);
    await js(`${S}.setAlertsOff?.(true), 1`); await sleep(4000);
  },
  async months(n) {
    for (let i = 0; i < +n; i++) { const m = await js(`${S}.game.month`); await js(`${S}.advance({ quiet: true })`, 60000).catch((e) => say(String(e.message).slice(0, 200))); say("month", m, "to", await js(`${S}.game.month`), await js(`${S}.toast?.text ?? ""`)); }
  },
  async desk(p) { await js(`${S}.setPage("${p}"), 1`); await sleep(500); },
  async act() { for (let i = 0; i < 24 && !(await js(`${S}.game.listings.length`)); i++) await js(`${S}.advance({ quiet: true })`, 60000); say("month", await js(`${S}.game.month`), "bought", await js(`(async () => { const g = ${S}.game, x = [...g.listings].sort((a, b) => a.ask - b.ask)[0]; if (!x) return "nothing listed"; await ${S}.buy(x.bbl, "cash", 0, Math.round(x.ask * 1.5)); return x.bbl + ", owned " + Object.keys(${S}.game.holdings).length; })()`)); },
  // a read of the shipped engine whose arguments are wrong: its own code panics
  async panic() { await js(`window.ipc.postMessage(JSON.stringify({ t: "eng", id: 990001, call: "iface_call", a: "availability", b: "[]", n: 0, read: true })), 1`); say("sent a read with no arguments to the engine"); },
  async notice(s) { const yes = await until(`!!document.querySelector(".toast-report")`, +s * 1000); ok(yes, `the page says: ${yes ? await js(`document.querySelector(".toast-report").innerText.replace(/\\n/g, " | ")`) : "nothing"}`); },
  async none(s) { const yes = await until(`!!document.querySelector(".toast-report")`, +s * 1000); ok(!yes, "no word of a report on the page"); },
  async click() { await js(`document.querySelector(".toast-report .btn").click(), 1`); await sleep(6000); },
  async close() { await js(`document.querySelector(".toast-report-x").click(), 1`); await sleep(500); ok(!(await js(`!!document.querySelector(".toast-report")`)), "the message is closed"); },
  async crash() { cdp("Page.crash").catch(() => {}); await sleep(1500); say("asked the browser to crash the page"); },
  async shot(n) { writeFileSync(`C:\\proof\\got\\${n}.png`, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).data, "base64")); },
  async wait(s) { await sleep(+s * 1000); },
};
try {
  await connect(); await cdp("Runtime.enable");
  for (const a of process.argv.slice(2)) { const [n, ...v] = a.split(":"); await step[n](v.join(":")); }
} catch (e) { say("NOT SO", String(e.message ?? e)); bad++; }
process.exit(bad ? 1 : 0);
