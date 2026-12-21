// HOW LONG A CLICK TAKES (owner, 2026-12-21: "the UI clicking feels slow and delayed"). Part of the PC benchmark,
// on with --pcbench-cam=clicks (tools/bench.ps1 -Clicks). A script calling el.click() would miss the wait before the
// page hears of the click, so the clicks are the PC's own: the page names a spot, Godot turns it into screen pixels
// (bench.gd "bench-click"), and the launcher moves the mouse there, presses it and writes down when (<run>.clicks.csv).
// All times are unix ms, so the two halves join by id (tools/bench-report.mjs):
//   up -> click   the click reaching the page        up -> first   the first change painted
//   up -> done    what was asked for is painted
// "Painted" is the page's own frame. The web view's hand-over to the screen comes after it and is not in the number.
import { useStore } from "@/state/store";

type Target = { kind: string; name: string; ready?: () => Promise<void>; find: () => Element | null; done: () => boolean };
type Click = Record<string, string | number | null>;
type Tools = {
  send: (m: object) => void;
  seg: (name: string, body: () => Promise<Record<string, unknown>>) => Promise<unknown>;
  calm: () => void;
  say: (s: string) => void;
};

const st = () => useStore.getState();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const unix = () => Math.round((performance.timeOrigin + performance.now()) * 10) / 10;
/** when the next frame was drawn, and whether `check` held as it was */
const frame = (check: () => boolean = () => true) => new Promise<{ at: number; ok: boolean }>((r) => requestAnimationFrame(() => {
  const ok = check();
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); r({ at: unix(), ok }); };
  c.port2.postMessage(0);
}));

const HEARD_MS = 15000, DONE_MS = 15000;
let nextId = 0;

async function clickOn(t: Target, state: string, tools: Tools): Promise<Click> {
  await t.ready?.();
  const rec: Click = { id: ++nextId, state, kind: t.kind, name: t.name, page: st().page, down: null, up: null, click: null, first: null, done: null, note: null };
  const el = t.find();
  if (!el) return { ...rec, note: "not on screen" };
  const b = el === document.body ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : el.getBoundingClientRect();
  const x = b.left + b.width / 2, y = b.top + b.height / 2;
  const top = document.elementFromPoint(x, y);
  if (el !== document.body && !(top && el.contains(top))) return { ...rec, note: "covered" };

  let heard: () => void = () => {};
  const arrived = new Promise<void>((r) => { heard = r; });
  let first: Promise<number> | null = null;
  const seen = new MutationObserver(() => { first ??= frame().then((f) => f.at); });
  const on = (e: Event) => {
    if (!e.isTrusted) return;
    if (e.type === "pointerdown") rec.down ??= unix();
    else if (e.type === "pointerup") rec.up ??= unix();
    else if (rec.click === null) {
      rec.click = unix();
      // from here on, so what the hover changed is not taken for the answer
      seen.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      heard();
    }
  };
  const TYPES = ["pointerdown", "pointerup", "click"];
  for (const k of TYPES) window.addEventListener(k, on, { capture: true, passive: true });
  // The wait is random and the launcher's: a click asked for by the page would otherwise never start while the
  // city is frozen, and those are the slow ones.
  tools.send({ t: "bench-click", id: rec.id, x: x / innerWidth, y: y / innerHeight, wait: Math.round(Math.random() * 700) });
  await Promise.race([arrived, sleep(HEARD_MS)]);
  if (rec.click === null) rec.note = "never arrived";
  else {
    const until = performance.now() + DONE_MS;
    let f = await frame(t.done);
    while (!f.ok && performance.now() < until) f = await frame(t.done);
    if (f.ok) rec.done = f.at; else rec.note = "no answer";
    if (first) rec.first = await first;
  }
  seen.disconnect();
  for (const k of TYPES) window.removeEventListener(k, on, { capture: true });
  await sleep(500);
  return rec;
}

const text = (e: Element | null) => (e?.textContent ?? "").trim();
const viewOf = (page: string) => {
  const v = document.querySelector(`.page-view[data-page="${page}"]`);
  // the view itself is display: contents and has no box: its children do
  return !!v && Array.from(v.children).some((e) => e.getClientRects().length > 0);
};
const tabs = () => Array.from(document.querySelectorAll<HTMLElement>(".desk-tabs .desk-tab"));

/** each desk opened from the city, then each of its tabs, then the desk closed */
async function desks(state: string, tools: Tools, add: (c: Click) => void, withTabs: boolean, go: () => boolean): Promise<void> {
  const n = document.querySelectorAll(".rail-item").length;
  for (let i = 0; i < n && go(); i++) {
    const item = () => document.querySelectorAll<HTMLElement>(".rail-item")[i] ?? null;
    const name = text(item()?.querySelector(".rail-label") ?? null);
    add(await clickOn({
      kind: "open a desk", name, find: item,
      ready: async () => { tools.calm(); await sleep(400); },
      done: () => st().page !== "none" && viewOf(st().page),
    }, state, tools));
    if (!withTabs) continue;
    for (const label of tabs().filter((e) => e.getAttribute("aria-selected") !== "true").map(text)) {
      if (!go()) return;
      const tab = () => tabs().find((e) => text(e) === label) ?? null;
      add(await clickOn({
        kind: "switch a tab", name: `${name} / ${label}`, find: tab,
        done: () => tab()?.getAttribute("aria-selected") === "true" && viewOf(st().page),
      }, state, tools));
    }
    add(await clickOn({
      kind: "close a desk", name, find: () => document.querySelector(".page-close"),
      done: () => st().page === "none",
    }, state, tools));
  }
}

/** a building in the city: the page passes the press to Godot, which answers with the building */
async function buildings(state: string, tools: Tools, add: (c: Click) => void): Promise<void> {
  const s = st();
  const picks = Object.entries(s.parcels ?? {})
    .map(([bbl, p]) => [bbl, Number((p as { assessed?: number }).assessed ?? 0)] as const)
    .sort((a, b) => b[1] - a[1]).slice(0, 3);
  for (const [bbl] of picks) {
    add(await clickOn({
      kind: "click a building", name: bbl, find: () => document.body,
      ready: async () => { tools.calm(); st().focus(bbl, true); await sleep(2500); st().select(null); await sleep(500); },
      done: () => !!st().selectedBBL && !!document.querySelector(".glance"),
    }, state, tools));
  }
}

export async function runClicks(tools: Tools): Promise<Click[]> {
  const clicks: Click[] = [];
  const add = (c: Click) => {
    clicks.push(c);
    const last = clicks.slice(-3);
    // the launcher is not clicking (or the game is not in front): stop, rather than wait 15 s for each
    if (last.length === 3 && last.every((k) => k.note === "never arrived")) throw Error("No clicks reached the page. Keep the game in front.");
  };
  const run = (state: string, body: () => Promise<void>) => tools.seg(`clicks:${state}`, async () => {
    const n0 = clicks.length;
    await body();
    return { clicks: clicks.length - n0 };
  });
  // kept on the results as it goes, so an interrupted run still has them
  Object.assign((window as unknown as { __bench: object }).__bench, { clicks });
  for (const q of ["high", "ultra", "low"]) {
    tools.say(`clicks at ${q}`);
    tools.send({ t: "graphics", q });
    await sleep(3000);
    await run(q, async () => {
      await desks(q, tools, add, q === "high", () => true);
      await buildings(q, tools, add);
    });
  }
  tools.say("clicks while a year runs");
  tools.send({ t: "graphics", q: "high" });
  tools.calm();
  await sleep(3000);
  await run("month running", async () => {
    st().advanceYear();
    await sleep(500);
    const t0 = performance.now();
    await desks("month running", tools, add, true, () => st().advancing && performance.now() - t0 < 75000);
  });
  return clicks;
}
