// WALK MODE'S MOUSE AND KEYS (src/godot/walk.ts), pressed for real in headless Chrome: the cursor is taken and given
// back, Escape frees it and then leaves, a panel gets the cursor and hands it back, and no key stays down once the
// window has lost the keyboard. The page here is walk.ts and a stand-in for the store; no game, no Godot.
//
//   node test/page-walk.mjs          # ~6 s; BW_CHROME=<path> to pick a browser
//
// Exit 0 clean, 1 on a failure, 2 when no browser.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pw = "/opt/pw-browsers";
const CHROME = process.env.BW_CHROME ?? [
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ...(existsSync(pw) ? readdirSync(pw).filter((d) => /^chromium-\d+$/.test(d)).flatMap((d) => [join(pw, d, "chrome-linux64", "chrome"), join(pw, d, "chrome-linux", "chrome")]) : []),
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p) => existsSync(p));
if (!CHROME) { console.log("page-walk: no Chrome found; set BW_CHROME"); process.exit(2); }

const code = (await build({
  stdin: { resolveDir: APP, loader: "ts", contents: `
    import { startWalk, setWalking, setRide, gauge, openLooked, lookSettings, showBigMap, walk } from "@/godot/walk";
    import { keepTown, streetNames, where, stoodAt } from "@/godot/walkMap";
    import { pickUp, drop, dropSaid } from "@/godot/walkDrop";
    import { useStore } from "@/state/store";
    const w = window as any;
    w.sent = [];
    startWalk((m) => { w.sent.push(m); if ((m as any).t === "walk") setWalking((m as any).on); }, (el) => !!el?.closest("#panel"));
    const over = (el: Element | null) => !!el?.closest("#panel, #man");
    document.getElementById("man")!.addEventListener("pointerdown", (e) => pickUp(e, (m) => w.sent.push(m), over));
    Object.assign(w, { keepTown, streetNames, where, stoodAt, showBigMap, drop, dropSaid, setRide, gauge, setWalking, openLooked, lookSettings, walk, useStore });` },
  bundle: true, write: false, format: "iife", platform: "browser", alias: { "@": join(APP, "src") },
  plugins: [{ name: "store", setup(b) {
    b.onResolve({ filter: /^@\/state\/store$/ }, () => ({ path: "store", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: `
      let s = { page: "none", mapOnly: false, selectedBBL: null, paletteOpen: false,
        select: (b) => put({ selectedBBL: b }), setPage: (p) => put({ page: p }) };
      const subs = [];
      const put = (p) => { const was = s; s = { ...s, ...p }; subs.forEach((f) => f(s, was)); document.getElementById("panel").hidden = !s.selectedBBL; };
      export const useStore = { getState: () => s, subscribe: (f) => { subs.push(f); } };` }));
  } }],
})).outputFiles[0].text;
const server = createServer((q, r) => {
  const js = q.url === "/w.js";
  r.writeHead(200, { "content-type": js ? "text/javascript" : "text/html" });
  r.end(js ? code : `<!doctype html><body style="margin:0;height:100vh"><div id=panel hidden style="position:fixed;left:0;top:0;width:200px;height:200px"><input id=field></div><button id=man style="position:fixed;right:0;bottom:0;width:60px;height:60px">man</button><script src=/w.js></script>`);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));

const profile = mkdtempSync(join(tmpdir(), "bw-walk-"));
const port = 9800 + Math.floor(Math.random() * 90);
const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--window-size=1000,700",
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, `http://127.0.0.1:${server.address().port}/`], { stdio: "ignore" });
const done = (exit, msg) => {
  console.log(msg);
  chrome.kill(); server.close();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ }
  process.exit(exit);
};
let url;
for (let i = 0; i < 400 && !url; i++) {
  try { url = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch { /* not up */ }
  if (!url) await sleep(150);
}
if (!url) done(2, "page-walk: the browser never opened its DevTools port");
const ws = new WebSocket(url);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const waits = new Map();
ws.onmessage = (m) => { const r = JSON.parse(m.data); waits.get(r.id)?.(r); waits.delete(r.id); };
const cdp = (method, params = {}) => new Promise((res) => { waits.set(++id, res); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => {
  const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "page error");
  return r.result?.result?.value;
};
const until = async (expression, what) => {
  for (let i = 0; i < 80; i++) { if (await js(expression)) return; await sleep(50); }
  assert.fail(what);
};
const CODES = { KeyM: ["m", 77], KeyW: ["w", 87], KeyD: ["d", 68], KeyE: ["e", 69], KeyV: ["v", 86], KeyF: ["f", 70], KeyR: ["r", 82], KeyB: ["b", 66], Escape: ["Escape", 27], Space: [" ", 32] };
const key = async (code, up = true) => {
  const p = { code, key: CODES[code][0], windowsVirtualKeyCode: CODES[code][1] };
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...p });
  if (up) await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...p });
};
const mouse = (type, x, y, more = {}) => cdp("Input.dispatchMouseEvent", { type, x, y, ...more });
const click = async (x, y, button = "left") => { for (const t of ["mousePressed", "mouseReleased"]) await mouse(t, x, y, { button, clickCount: 1 }); };
const sent = (t) => js(`sent.filter((m) => m.t === ${JSON.stringify(t)})`);
const last = async (t) => (await sent(t)).at(-1);
const held = "walk.get().held", locked = "!!document.pointerLockElement";

try {
  await cdp("Page.bringToFront");
  await until("document.readyState === 'complete' && !!window.walk", "the page never started");
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 500, y: 350 });
  await click(500, 350);

  // in: the cursor is taken with no click, and moving the mouse looks, with no button held
  await js("setWalking(true)");
  await until(`${held} && ${locked}`, "walking did not take the cursor");
  await js("sent.length = 0");
  await mouse("mouseMoved", 560, 350);
  await mouse("mouseMoved", 560, 310);
  await until("sent.filter((m) => m.t === 'look').length >= 2", "moving the mouse did not look around");
  const looks = await sent("look");
  assert.ok(looks.some((m) => m.x < 0), "mouse right turns right");
  assert.ok(looks.some((m) => m.y > 0), "mouse up looks up");
  await js("lookSettings.setInvert(true); sent.length = 0");
  await mouse("mouseMoved", 560, 270);
  await until("sent.some((m) => m.t === 'look' && m.y < 0)", "inverted, mouse up looks down");
  await js("lookSettings.setInvert(false)");
  assert.equal(await js("localStorage.getItem('bw:walk-invert')"), "off", "the setting is kept");

  // keys: down and up, and the desk's letters open nothing
  await js("window.pages = 0; window.addEventListener('keydown', () => { pages++; }); 0");
  await key("KeyW", false); await key("KeyD", false);
  assert.deepEqual((await last("walkKeys")).keys, ["KeyW", "KeyD"]);
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyD", key: "d", windowsVirtualKeyCode: 68 });
  assert.deepEqual((await last("walkKeys")).keys, ["KeyW"]);
  await key("KeyB");
  assert.equal(await js("pages"), 0, "a letter reached the desk's shortcuts");
  await mouse("mousePressed", 560, 270, { button: "right", clickCount: 1 });
  assert.deepEqual((await last("walkKeys")).keys, ["KeyW", "MouseRight"]);

  // the window loses the keyboard: every key is let go, the cursor is free, nothing turns
  await js("window.dispatchEvent(new Event('blur'))");
  assert.deepEqual((await last("walkKeys")).keys, [], "a key stayed down after the window lost the keyboard");
  await until(`!${held} && !${locked}`, "the cursor was kept after the window lost the keyboard");
  await js("sent.length = 0");
  await mouse("mouseMoved", 500, 300);
  assert.equal((await sent("look")).length, 0, "the view turned with the cursor free");
  await mouse("mouseReleased", 500, 300, { button: "right", clickCount: 1 });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w", windowsVirtualKeyCode: 87 });

  // a click on the city takes it back
  await click(500, 350);
  await until(`${held} && ${locked}`, "a click on the city did not take the cursor");

  // a panel opens: the cursor is the panel's, and so are its keys. It shuts: the cursor is taken back
  await key("KeyW", false);
  await js("sent.length = 0; openLooked('1000010001')");
  await until(`!${held} && !${locked}`, "a panel did not free the cursor");
  assert.deepEqual((await last("walkKeys")).keys, [], "a key stayed down when a panel opened");
  await until("sent.filter((m) => m.t === 'walkKeys').at(-1).desk === true", "Godot was not told that a panel is open, and a controller would drive on behind it");
  await js("sent.length = 0");
  await key("KeyW"); await click(60, 60);
  assert.equal((await sent("walkKeys")).length, 0, "the panel's keys walked");
  assert.ok(!await js(held), "a click on the panel took the cursor");
  await js("useStore.getState().select(null)");
  await until(`${held} && ${locked}`, "shutting the panel did not take the cursor back");
  await until("sent.filter((m) => m.t === 'walkKeys').at(-1)?.desk === false", "Godot was not told that the panel shut");

  // asking for the building, and the other view
  await js("sent.length = 0"); await key("KeyE"); await key("KeyV");
  assert.equal((await sent("walkUse")).length, 1); assert.equal((await sent("walkView")).length, 1);

  // into a car and back on the road; what Godot says of it, and the speed by itself
  await js("sent.length = 0"); await key("KeyF"); await key("KeyR");
  assert.equal((await sent("walkRide")).length, 1); assert.equal((await sent("walkReset")).length, 1);
  await js("window.drawn = 0; walk.subscribe(() => window.drawn++); setRide({ ask: 'Get in' })");
  assert.equal(await js("walk.get().ask"), "Get in");
  await js("setRide({ on: true, mph: 31 })");
  assert.deepEqual(await js("[walk.get().ask, walk.get().driving, gauge.get(), drawn]"), ["", true, 31, 2]);
  await js("setRide({ on: true, mph: 32 })");
  assert.deepEqual(await js("[gauge.get(), drawn]"), [32, 2], "the speed alone drew everything again");
  await js("setRide({ on: true, mph: 32, pad: 'sony' })");
  assert.deepEqual(await js("[walk.get().pad, drawn]"), ["sony", 3], "the controller in hand is not known");
  await js("setRide({})");
  assert.deepEqual(await js("[walk.get().driving, gauge.get()]"), [false, 0]);

  // Escape frees it, and the second one leaves
  await key("Escape");
  await until(`!${held} && !${locked}`, "Escape did not free the cursor");
  assert.ok(await js("walk.get().on"), "the first Escape left walk mode");
  await sleep(400);
  await key("Escape");
  await until("!walk.get().on", "the second Escape did not leave walk mode");
  assert.equal((await last("walk")).on, false);
  await js("sent.length = 0"); await key("KeyW");
  assert.equal((await sent("walkKeys")).length, 0, "the map's keys walked");
  // THE PERSON DRAGGED ONTO THE MAP: held, they follow; let go over the city, they are put down there
  const drops = async () => (await sent("drop")).map((m) => m.k).filter((k) => k !== "pan");
  const W = await js("innerWidth"), H = await js("innerHeight"), man = [W - 30, H - 30], left = { button: "left", clickCount: 1 };
  await js("sent.length = 0");
  await mouse("mouseMoved", ...man); await mouse("mousePressed", ...man, left);
  await mouse("mouseMoved", 500, 300, { button: "left", buttons: 1 });
  await until("drop.get().on && drop.get().over", "the person is not on the pointer");
  await js("dropSaid({ ok: true, label: '12 Elm St' })");
  assert.equal(await js("drop.get().label"), "12 Elm St");
  await mouse("mouseReleased", 500, 300, left);
  await until("!drop.get().on", "letting go did not put them down");
  assert.deepEqual((await drops()).slice(-2), ["down", "end"]);
  const down = (await sent("drop")).find((m) => m.k === "down");
  assert.ok(Math.abs(down.x - 500 / W) < 0.001 && Math.abs(down.y - 300 / H) < 0.001, "put down where they were let go");
  // let go over a panel, or Escape: put back, and nobody walks
  for (const how of ["panel", "Escape", "blur"]) {
    await js("useStore.getState().select('1'); sent.length = 0");
    await mouse("mouseMoved", ...man); await mouse("mousePressed", ...man, left);
    await mouse("mouseMoved", 500, 300, { button: "left", buttons: 1 });
    if (how === "Escape") await key("Escape");
    if (how === "blur") await js("window.dispatchEvent(new Event('blur'))");
    if (how === "panel") await mouse("mouseMoved", 60, 60, { button: "left", buttons: 1 });
    await mouse("mouseReleased", ...(how === "panel" ? [60, 60] : [500, 300]), left);
    await until("!drop.get().on", `${how}: they stayed on the pointer`);
    assert.ok(!(await drops()).includes("down"), `${how}: they were put down`);
    await js("useStore.getState().select(null)");
  }
  // pressed and let go: carried. A drag then moves the map, the window's edge slides it, a click puts them down
  await js("sent.length = 0");
  await click(...man);
  await mouse("mouseMoved", 500, 300);
  assert.ok(await js("drop.get().on"), "a press on the icon does not pick them up");
  await mouse("mousePressed", 500, 300, left); await mouse("mouseMoved", 540, 300, { button: "left", buttons: 1 }); await mouse("mouseReleased", 540, 300, left);
  assert.deepEqual([...new Set((await sent("ptr")).map((m) => m.k))], ["down", "move", "up"], "the map is dragged with them in hand");
  assert.ok(await js("drop.get().on"), "dragging the map put them down");
  await mouse("mouseMoved", 5, 400);
  assert.equal((await last("drop")).x, -1, "the window's edge slides the map");
  await mouse("mouseMoved", 500, 300); await click(500, 300);
  assert.deepEqual((await drops()).slice(-2), ["down", "end"]);
  // THE CORNER MAP: M opens the big one and gives the cursor back; M, Escape or a press on the city shuts it
  await js("setWalking(true)"); await until("walk.get().held", "the cursor was not taken");
  for (const how of ["KeyM", "Escape", "press"]) {
    await key("KeyM"); await until("walk.get().map && !walk.get().held", "M does not open the map");
    if (how === "press") await click(500, 300); else await key(how);
    await until("!walk.get().map && walk.get().held && walk.get().on", `${how} does not shut the map and take the cursor back`);
  }
  // the town it draws, and each street named once, on the street
  const street = await js(`(() => {
    const lot = (bbl, n, x, y) => ({ bbl, address: n, cls: "office", ring: [[x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10]] });
    keepTown({ parcels: [lot("1", "10 Elm St", 0, 10), lot("2", "20 Elm St", 60, 10), lot("3", "5 Oak Ave", 110, 40), lot("4", "9 Oak Ave", 110, 70)],
      ground: { land: [{ r: [[-50, -50, 200, -50, 200, 150, -50, 150]], t: [] }] },
      lines: { centerline0: [[[-20, 0], [100, 0]], [[100, 0], [100, 120]]] } });
    return where.town();
  })()`);
  assert.deepEqual(street.box, [-50, -50, 200, 150]);
  assert.deepEqual(street.streets.map((s) => [s.name, s.x, s.y]).sort(), [["Elm St", 40, 0], ["Oak Ave", 100, 60]]);
  await js("stoodAt({ x: 5, y: 6, yaw: 1, label: '10 Elm St' }); stoodAt({ x: 7 })");
  assert.deepEqual(await js("where.get()"), { x: 7, y: 6, yaw: 1, label: "10 Elm St" });
  await js("setWalking(false)");
  done(0, "page-walk: the cursor is taken and given back, Escape frees then leaves, and no key stays down");
} catch (e) {
  done(1, `page-walk: FAIL ${e.message}`);
}
