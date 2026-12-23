// HOW LONG A CLICK TAKES (owner, 2026-12-21: "the UI clicking feels slow and delayed"). Part of the PC benchmark,
// on with --pcbench-cam=clicks (and in the one benchmark, tools/bench.ps1). A script calling el.click() would miss the wait before the
// page hears of the click, so the clicks are the PC's own: the page names a spot, Godot turns it into screen pixels
// (bench.gd "bench-click"), and the launcher moves the mouse there, presses it and writes down when (<run>.clicks.csv).
// All times are unix ms, so the two halves join by id (tools/bench-report.mjs). For every click:
//   down, up   the button pressed and let go (the launcher's clock; pressed: the web view's own, if there is none)
//   click      the page received it
//   first      the first visible change painted: the control's pressed look, or anything the click changed
//   shown      what was asked for is up, with or without its numbers
//   done       finished: it is up, no engine answer is outstanding, and it has stopped changing
// "Painted" is the page's own frame. The web view's hand-over to the screen comes after it and is not in the number.
// A click that opens nothing says which control and why (`note`), and the test goes on to the next one.
import { nativeReadsStats } from "@/iface/runtime";
import { pendingNativeReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import { godotMessage } from "./message";
import { overUi } from "./bridge";

type Point = { x: number; y: number };
type Target = {
  kind: string; name: string;
  /** before the click: put the game where a player would be */
  ready?: () => Promise<void>;
  find: () => Element | null;
  /** a place on the map rather than a control */
  at?: () => Point | null;
  done: () => boolean;
  /** clicked while a month or a year runs: the wait the launcher takes, ms */
  wait?: () => number;
  /** as the click is asked for: start the month it is to land in */
  asked?: () => void;
};
export type Click = Record<string, string | number | null>;
type Tools = {
  send: (m: object) => void;
  seg: (name: string, body: () => Promise<Record<string, unknown>>) => Promise<unknown>;
  calm: () => void;
  say: (s: string) => void;
  /** only these parts (--pcbench-q); all of them when empty */
  only: string[];
  /** no click starts after this (performance.now()) */
  until: number;
  /** what is measured so far to the file, now and then */
  save: () => void;
};

const st = () => useStore.getState();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const unix = (at = performance.now()) => Math.round((performance.timeOrigin + at) * 10) / 10;
/** resolves once the next frame has been handed over, with when */
const painted = () => new Promise<number>((r) => requestAnimationFrame(() => {
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); r(performance.now()); };
  c.port2.postMessage(0);
}));

const HEARD_MS = 12000, DONE_MS = 15000, QUIET_MS = 250;
const text = (e: Element | null) => (e?.textContent ?? "").replace(/\s+/g, " ").trim();
/** an element in words, for a click that went wrong */
const called = (e: Element | null) => {
  if (!e) return "nothing";
  const cls = (e.getAttribute("class") ?? "").trim().split(/\s+/).slice(0, 2).join(".");
  const own = e.getAttribute("aria-label") ?? text(e).slice(0, 24);
  return `${e.tagName.toLowerCase()}${cls ? `.${cls}` : ""}${own ? ` "${own}"` : ""}`.replace(/[|\r\n]/g, " ");
};
/** a control's own look: what a press changes without the page's code */
const look = (e: Element | null): string => {
  if (!e || e === document.body) return "";
  const c = getComputedStyle(e);
  // (a table's row is painted by its cells)
  return (e.tagName === "TR" ? look(e.firstElementChild) : "") + [c.backgroundColor, c.backgroundImage, c.color, c.borderColor, c.boxShadow, c.transform, c.filter, c.opacity, c.outlineColor].join("|");
};

/** where to press a control: its middle, or another part of it that nothing covers */
function spotOf(el: Element): Point | string {
  if ((el as HTMLButtonElement).disabled) return "switched off";
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  const b = el.getBoundingClientRect();
  if (!(b.width > 0 && b.height > 0)) return "has no size";
  let over: Element | null = null;
  for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75], [0.1, 0.5], [0.9, 0.5]]) {
    const x = b.left + b.width * fx, y = b.top + b.height * fy;
    if (x < 1 || y < 1 || x > innerWidth - 1 || y > innerHeight - 1) continue;
    const top = document.elementFromPoint(x, y);
    // not on a control inside it: that press would be the other control's
    if (top && (top === el || (el.contains(top) && top.closest("button, a, input, select") === el.closest("button, a, input, select")))) return { x, y };
    over ??= top;
  }
  return over ? `covered by ${called(over)}` : "off the screen";
}

// what else the page was doing, to say why a click was slow
const tasks: { s: number; d: number }[] = [];
const inputs: { name: string; s: number; d: number }[] = [];
function watch(): void {
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) tasks.push({ s: e.startTime, d: e.duration }); }).observe({ type: "longtask" }); } catch { /* not timed here */ }
  // the browser's own reading of the same click: the press to the next frame after it
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) inputs.push({ name: e.name, s: e.startTime, d: e.duration }); })
      .observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
  } catch { /* not timed here */ }
}
// a panel that failed while the click was opening it (ui/ReadsBoundary.tsx says so on the console)
const faults: { at: number; text: string }[] = [];
function watchFaults(): void {
  const was = console.error;
  console.error = (...a: unknown[]) => { if (String(a[0]).startsWith("screen fault")) faults.push({ at: performance.now(), text: String((a[1] as Error)?.message ?? a[1]).slice(0, 120) }); was(...a); };
}
/** engine answers outstanding (none are asked for while a year runs, so there the wanted ones count) */
const reading = () => pendingNativeReads() !== null || (st().advancing && nativeReadsStats().wanted > 0);

/** a change of the interface's own, not the map's signs following the camera as it glides to a building (godot/Overlays.tsx) */
const mine = (m: MutationRecord) => !(m.target.nodeType === 1 ? m.target as Element : m.target.parentElement)?.closest(".godot-chips");
/** the interface at rest: no engine answer outstanding and nothing changing by itself */
async function rest(maxMs: number): Promise<void> {
  const t0 = performance.now();
  let last = t0;
  const mo = new MutationObserver((ms) => { if (ms.some(mine)) last = performance.now(); });
  mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  while (performance.now() - t0 < maxMs && (performance.now() - last < QUIET_MS || reading())) await sleep(25);
  mo.disconnect();
}

/** the part that makes the same decisions with the whole book owned (its clicks count as "50 owned") */
export const DECIDE = "50 owned: decisions";
let nextId = 0;
const opened = new Set<string>();
async function clickOn(t: Target, state: string, tools: Tools): Promise<Click> {
  await t.ready?.();
  if (!t.asked) await rest(6000);
  const s0 = st();
  const rec: Click = {
    id: ++nextId, state, kind: t.kind, name: t.name, page: s0.page, owned: Object.keys(s0.game?.holdings ?? {}).length,
    again: opened.has(`${t.kind}|${t.name}`) ? 1 : 0,
    pressed: null, down: null, up: null, click: null, first: null, shown: null, done: null, note: null,
  };
  opened.add(`${t.kind}|${t.name}`);
  const el = t.at ? document.body : t.find();
  if (!el) return { ...rec, note: `not on screen (page: ${s0.page}${document.querySelector(".map-fault-card") ? ", a screen fault is showing" : ""})` };
  const spot = t.at ? t.at() ?? "no building in view to press" : spotOf(el);
  if (typeof spot === "string") return { ...rec, note: spot };

  let heard: () => void = () => {};
  const arrived = new Promise<void>((r) => { heard = r; });
  // the look of the control with the mouse on it, kept up to the press, so the hover is not taken for the answer
  let before = "", pressing = true;
  const follow = () => { if (pressing && rec.down === null) { before = look(el); requestAnimationFrame(follow); } };
  requestAnimationFrame(follow);
  // what the press changed: seen as it changes, timed when it is painted
  let first: Promise<number> | null = null, lastChange = 0;
  const change = () => { first ??= painted(); };
  // what is still changing long after the press, by element, for a click that never comes to rest
  const restless = new Map<string, number>();
  const seen = new MutationObserver((ms) => {
    const own = ms.filter(mine);
    if (!own.length) return;
    change(); lastChange = performance.now();
    if (rec.shown !== null && lastChange + performance.timeOrigin > Number(rec.shown) + 3000) for (const m of own) {
      const k = called(m.target.nodeType === 1 ? m.target as Element : m.target.parentElement);
      restless.set(k, (restless.get(k) ?? 0) + 1);
    }
  });
  let landed: Element | null = null;
  const on = (e: Event) => {
    if (!e.isTrusted) return;
    if (e.type === "pointerdown") {
      if (rec.down !== null) return;
      rec.down = unix(); rec.pressed = unix(e.timeStamp);
      seen.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      const pressedLook = () => {
        if (first || !pressing) return;
        if (look(el) !== before) change(); else requestAnimationFrame(pressedLook);
      };
      if (!t.at) requestAnimationFrame(pressedLook);
    } else if (e.type === "pointerup") rec.up ??= unix();
    else if (rec.click === null) { rec.click = unix(); landed = e.target as Element; heard(); }
  };
  const TYPES = ["pointerdown", "pointerup", "click"];
  for (const k of TYPES) window.addEventListener(k, on, { capture: true, passive: true });
  const r0 = nativeReadsStats();
  // The wait is random and the launcher's: a click asked for by the page would otherwise never start while the
  // city is frozen, and those are the slow ones.
  tools.send({ t: "bench-click", id: rec.id, x: spot.x / innerWidth, y: spot.y / innerHeight, wait: Math.round(t.wait ? t.wait() : Math.random() * 200) });
  t.asked?.();
  await Promise.race([arrived, sleep(HEARD_MS)]);
  pressing = false;
  if (rec.click === null) rec.note = rec.down === null ? "the mouse press never reached the page" : "pressed, but the page never got the click";
  else if (!t.at && landed && !el.contains(landed) && el.isConnected) rec.note = `landed on ${called(landed)}`;
  else {
    const t0 = performance.now();
    let shown = 0, quietFrom = 0;
    for (;;) {
      const at = await painted();
      const up = t.done();
      if (!up) { shown = 0; quietFrom = 0; }
      else {
        if (!shown) { shown = at; rec.shown = unix(at); }
        // the frame that shows the last change is the one to time
        if (reading() || !quietFrom || lastChange > quietFrom) quietFrom = at;
        if (at - quietFrom > QUIET_MS && !reading()) { rec.done = unix(Math.max(shown, quietFrom)); break; }
      }
      if (at - t0 > DONE_MS) {
        const n = nativeReadsStats().wanted;
        rec.note = !up ? (first ? "arrived, but what it should open never came up" : "arrived, but nothing changed")
          : reading() ? `up, but still waiting for ${n} engine answer${n === 1 ? "" : "s"}` : `up, but never stopped changing: ${[...restless].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k}, ${Math.round(v / (DONE_MS / 1000 - 3))} times a second`).join("; ")}`;
        if (st().advancing) rec.note += " (a year is running)";
        break;
      }
    }
    if (first) rec.first = unix(await first);
  }
  seen.disconnect();
  for (const k of TYPES) window.removeEventListener(k, on, { capture: true });
  // why it took that long
  const r1 = nativeReadsStats(), from = Number(rec.down ?? unix()) - performance.timeOrigin, to = performance.now();
  const lt = tasks.filter((x) => x.s + x.d > from && x.s < to);
  rec.busy = Math.round(lt.reduce((a, x) => a + x.d, 0));
  rec.longest = Math.round(Math.max(0, ...lt.map((x) => x.d)));
  const failed = faults.filter((x) => x.at > from && x.at < to);
  rec.faults = failed.length;
  if (failed.length && rec.note) rec.note += `; the panel failed ${failed.length}x: ${failed[0].text}`;
  rec.waves = r1.version - r0.version;
  rec.answers = r1.filled - r0.filled;
  await sleep(60);
  const ev = inputs.find((x) => x.name === "click" && x.s >= from - 5);
  rec.next_frame = ev ? Math.round(ev.d) : null;
  return rec;
}

const shows = (e: Element | null) => !!e && e.getClientRects().length > 0;
const viewOf = (page: string) => {
  const v = document.querySelector(`.page-view[data-page="${page}"]`);
  // the view itself is display: contents and has no box: its children do
  return !!v && Array.from(v.children).some(shows);
};
const all = (sel: string) => Array.from(document.querySelectorAll<HTMLElement>(sel)).filter(shows);
const deskItems = () => all(".siderail-scroll .rail-item");
const tabs = () => all(".desk-tabs .desk-tab");
const file = () => viewOf("property");

export async function runClicks(tools: Tools): Promise<Click[]> {
  const clicks: Click[] = [];
  watch(); watchFaults();
  // a decision card opens over everything when a month brings a letter: its page has the same letter
  useStore.setState({ popupsOff: true });   // (for this run only: not written to the player's settings)
  // kept on the results as it goes, so an interrupted run still has them
  Object.assign((window as unknown as { __bench: object }).__bench, { clicks });
  // a session kept open for a probe of its own (tools/clicks-web.mjs --steps --only=hold)
  if (tools.only.includes("hold")) {
    Object.assign((window as unknown as { __bench: object }).__bench, { buy: (n: number) => buy(n, tools, clicks) });
    tools.say("holding");
    await new Promise(() => {});
  }
  let lost = 0;
  const again = (c: Click) => { c.retried = 1; c.note = `${c.note}: pressed again`; clicks.push(c); };
  // the clicks on a quiet page leave this much of the time for those made while months run
  let reserve = 0;
  const press = async (state: string, t: Target) => {
    if (performance.now() + reserve > tools.until) throw Error(`time ran out in "${state}" after ${clicks.length} clicks`);
    if (!st().advancing && !st().ticking) tools.save();
    let c = await clickOn(t, state, tools);
    // the launcher missed one (another window in front): once more before it counts as lost
    if (c.down === null && /never reached/.test(String(c.note))) { again(c); c = await clickOn(t, state, tools); }
    // a letter the owner must answer came up with the month and took the screen, as the game means it to: answered, and once more
    if (/modal-layer-decision/.test(String(c.note))) { again(c); await monthOver(); await lettersOff(); c = await clickOn(t, state, tools); }
    clicks.push(c);
    if (c.note) tools.say(`${state}: ${c.kind} ${c.name}: ${c.note}`);
    lost = /never reached/.test(String(c.note)) ? lost + 1 : 0;
    if (lost >= 3) throw Error("No clicks reached the page. Keep the game in front and leave the mouse alone.");
    return c;
  };
  let cut = "";
  const part = async (state: string, body: () => Promise<void>, keep = 0) => {
    if (tools.only.length && !tools.only.includes(state)) return;
    tools.say(`clicks: ${state}`);
    reserve = keep;
    await tools.seg(`clicks:${state}`, async () => {
      const n = clicks.length;
      try { await body(); } catch (e) { if (!/^time ran out/.test(String((e as Error).message))) throw e; cut ||= (e as Error).message; }
      return { clicks: clicks.length - n };
    });
  };
  const graphics = async (q: string) => { tools.send({ t: "graphics", q }); await sleep(3000); };
  const cityFirst = async () => { tools.calm(); if (st().selectedBBL) st().select(null); await sleep(150); };

  /** each desk from the city, each of its tabs, then closed */
  const desks = async (state: string, withTabs: boolean) => {
    for (const name of deskItems().map((e) => text(e.querySelector(".rail-label")))) {
      const item = () => deskItems().find((e) => text(e.querySelector(".rail-label")) === name) ?? null;
      await press(state, { kind: "open a desk", name, find: item, ready: cityFirst, done: () => st().page !== "none" && viewOf(st().page) });
      if (withTabs) for (const label of tabs().filter((e) => e.getAttribute("aria-selected") !== "true").map(text)) {
        const tab = () => tabs().find((e) => text(e) === label) ?? null;
        await press(state, { kind: "switch a tab", name: `${name} / ${label}`, find: tab, done: () => tab()?.getAttribute("aria-selected") === "true" && viewOf(st().page) });
      }
      await press(state, { kind: "close a desk", name, find: () => all(".page-close")[0] ?? null, done: () => st().page === "none" });
    }
  };
  /** buildings on the map: Godot names spots where a press really finds one (bench.gd "bench-spots") */
  const buildings = async (state: string, n: number, open: boolean) => {
    await cityFirst();
    await sleep(600);
    const spots = await askSpots(tools);
    const free = spots.filter((p) => !overUi(document.elementFromPoint(p.x * innerWidth, p.y * innerHeight)));
    if (!free.length) { clicks.push({ id: ++nextId, state, kind: "click a building", name: "any", page: st().page, note: `no building in view to press (${spots.length} spots from Godot)` }); return; }
    const used = new Set<string>();
    for (const p of free) {
      if (used.size >= n) break;
      if (used.has(p.bbl)) continue;
      used.add(p.bbl);
      await press(state, {
        kind: "click a building", name: p.bbl, find: () => document.body, at: () => ({ x: p.x * innerWidth, y: p.y * innerHeight }),
        // the card's flight moves the camera: back to where the spots were taken
        ready: async () => { await cityFirst(); if (used.size > 1) { tools.send({ t: "bench-view", on: true }); await sleep(400); } },
        done: () => !!st().selectedBBL && all(".glance").length > 0,
      });
      if (!open || used.size > 1) continue;
      await press(state, { kind: "open its file", name: p.bbl, find: () => all(".glance-acts .btn").find((b) => text(b) === "Open building") ?? null, done: file });
      await press(state, { kind: "close a file", name: p.bbl, find: () => all(".page-close")[0] ?? null, done: () => st().page === "none" });
    }
    tools.send({ t: "bench-view", on: false });
  };
  /** a row of the Market's list: a building for sale, its file */
  const forSale = async (state: string, n: number) => {
    for (let i = 0; i < n; i++) {
      const row = () => all('.page-view[data-page="market"] tr[data-bbl]').filter((e) => !e.classList.contains("row-mine"))[i] ?? null;
      await press(state, { kind: "open a building for sale", name: `Market row ${i + 1}`, find: row, ready: async () => { await cityFirst(); st().setPage("market"); await sleep(300); }, done: file });
    }
    await press(state, { kind: "close a file", name: "for sale", find: () => all(".page-close")[0] ?? null, done: () => st().page === "none" });
  };
  /** a building you own: from the Portfolio's list, then each answer on its file */
  const owned = async (state: string) => {
    const row = () => all('.page-view[data-page="portfolio"] .tbl-book tbody tr').find((e) => e.onclick !== undefined && e.children.length > 4) ?? null;
    await press(state, { kind: "open an owned building", name: "Portfolio row", find: row, ready: async () => { await cityFirst(); st().setPage("portfolio"); await sleep(300); }, done: file });
    for (const q of all(".pf-vital-btn").map((e) => text(e.querySelector(".pf-vital-q > span")))) {
      const vital = () => all(".pf-vital-btn").find((e) => text(e.querySelector(".pf-vital-q > span")) === q) ?? null;
      await press(state, { kind: "open a part of the file", name: q, find: vital, done: () => vital()?.getAttribute("aria-pressed") === "true" });
    }
    await press(state, { kind: "close a file", name: "owned", find: () => all(".page-close")[0] ?? null, done: () => st().page === "none" });
  };
  /** the Build desk on an empty lot you own; the second lot, where one was bought, takes the second use (the first keeps its scheme) */
  const build = async (state: string) => {
    const s = st();
    const lots = Object.keys(s.game?.holdings ?? {}).filter((b) => s.parcels?.[b]?.class === "land" && !s.game?.developments[b]).slice(0, 2);
    if (!lots.length) { clicks.push({ id: ++nextId, state, kind: "open the Build desk", name: "an empty lot", page: s.page, note: "no empty lot was bought" }); return; }
    const vital = () => all(".pf-vital-btn").find((e) => /^Best size/.test(text(e.querySelector(".pf-vital-q")))) ?? null;
    // (the open desk is laid out without a box of its own, which `all` takes for not shown)
    const studio = () => !!document.querySelector(".pf-studio"), cards = () => all(".pf-usepick-card");
    for (const [i, lot] of lots.entries()) {
      await press(state, { kind: "open the Build desk", name: lot, find: vital, ready: async () => { await cityFirst(); st().openProperty(lot, "summary"); for (let k = 0; k < 40 && !vital(); k++) await sleep(100); await sleep(300); if (studio()) { vital()?.click(); await sleep(300); } }, done: studio });
      const n = Math.min(i, cards().length - 1); // a lot zoned for one use offers one card
      await press(state, { kind: "pick a use to build", name: `use ${n + 1}`, find: () => cards()[n] ?? null, done: () => cards().length === 0 && !!document.querySelector(".pf-studio:not(.pf-usepick)") });
    }
    await cityFirst();
  };

  /**
   * THE DECISIONS (owner, 2026-12-21: these are the slow ones): the press that sends each, where a player makes it. A
   * building is listed and its ask set in its file; a letter is answered on the card that takes the screen; a bid is
   * answered in the file. What leads up to the press (opening the box, picking a price) is done without the mouse and
   * not timed. The months between, for the letters and bids to come, are not either.
   */
  const decisions = async (state: string, each: number) => {
    const g = () => st().game!;
    const land = (b: string) => st().parcels?.[b]?.class === "land";
    const btn = (at: string, re: RegExp) => all(`${at} button`).find((b) => re.test(text(b)) && !(b as HTMLButtonElement).disabled) ?? null;
    const FILE = '.page-view[data-page="property"]', CARD = ".modal-layer-decision";
    const poke = async (find: () => HTMLElement | null) => { for (let i = 0; i < 40; i++) { const e = find(); if (e) { e.click(); await sleep(150); return; } await sleep(100); } };
    const skipped = (kind: string, why: string) => { clicks.push({ id: ++nextId, state, kind, name: "any", page: st().page, note: why }); tools.say(`${state}: ${kind}: ${why}`); };
    const selling = async (bbl: string) => { await cityFirst(); st().openProperty(bbl, "deal"); await sleep(600); };
    const sale = (bbl: string) => g().holdings[bbl]?.sale;

    const mine = Object.keys(g().holdings).filter((b) => !land(b) && !sale(b)).slice(0, each);
    for (const bbl of mine) await press(state, { kind: "list a building", name: bbl, ready: () => selling(bbl), find: () => btn(FILE, /^List at/),
      done: () => !!sale(bbl) && !!btn(FILE, /^Change the asking price/) });
    for (const bbl of mine.filter((b) => sale(b))) {
      let was = 0;
      await press(state, { kind: "set the ask", name: bbl,
        ready: async () => { await selling(bbl); await poke(() => btn(FILE, /^Change the asking price/)); await poke(() => btn(FILE, /^−5%$/)); was = sale(bbl)?.ask ?? 0; },
        find: () => btn(FILE, /^(Cut|Raise) the price/), done: () => (sale(bbl)?.ask ?? was) !== was && !!btn(FILE, /^Change the asking price/) });
    }
    await cityFirst();

    // a marketed building's bids come in after two months, with every letter on auto-lease meanwhile
    const bidsOn = (bbl: string) => (sale(bbl)?.bids ?? []).map((b, i) => ({ b, i })).filter((x) => !x.b.dropped);
    for (let i = 0; i < 4 && !mine.every((b) => bidsOn(b).length); i++) { await st().advance(); await lettersOff(); await sleep(300); }
    const bid = async (bbl: string) => { await selling(bbl); await poke(() => all(`${FILE} .pf-bid:not(.pf-dim) .pf-bid-main`)[0] ?? null); };
    const wanted = mine.filter((b) => bidsOn(b).length);
    if (!wanted.length) for (const kind of ["counter a bid", "accept a bid"]) skipped(kind, "no bid came in the months waited");
    for (const bbl of wanted) {
      let was = "";
      const now = () => JSON.stringify(sale(bbl) ?? null);
      await press(state, { kind: "counter a bid", name: bbl, ready: async () => { await bid(bbl); await poke(() => btn(FILE, /^Counter…$/)); was = now(); },
        find: () => btn(FILE, /^Send counter/), done: () => now() !== was && !btn(FILE, /^Send counter/) });
    }
    for (const bbl of wanted.filter((b) => bidsOn(b).length)) {
      let was = "";
      // (signed, a lower price or gone: the buyer checks its numbers first, and each is its answer)
      await press(state, { kind: "accept a bid", name: bbl, ready: async () => { await bid(bbl); await poke(() => btn(`${FILE} .pf-bid`, /^Accept/)); was = JSON.stringify(sale(bbl) ?? null); },
        find: () => btn(CARD, /^Sign contract/), done: () => JSON.stringify(sale(bbl) ?? null) !== was && !document.querySelector(CARD) });
    }
    await cityFirst();

    // then the letters come to the player
    const let_ = Object.keys(g().holdings).filter((b) => !land(b));
    await (st().autoLease(let_, false) as unknown as Promise<void>);
    const card = () => text(document.querySelector(CARD));
    for (const [kind, re] of [["sign a lease", /^(Sign|Borrow .* and sign)/], ["counter a tenant", /^Send counter$/]] as [string, RegExp][]) {
      for (let i = 0; i < each; i++) {
        let was = "", n = "";
        // (a letter comes when a tenant does: months go by until one takes the screen)
        for (let m = 0; m < 5 && !document.querySelector(CARD); m++) { await st().advance(); await sleep(400); }
        if (!document.querySelector(CARD)) { skipped(kind, "no letter came in five months"); break; }
        await press(state, { kind, name: `letter ${i + 1}`,
          ready: async () => {
            if (kind === "counter a tenant") {
              // a final letter cannot be countered: it is passed over
              for (let k = 0; k < 6 && document.querySelector(CARD) && !btn(CARD, /^Counter…$/); k++) { await poke(() => btn(CARD, /^Decline$/)); await sleep(600); }
              await poke(() => btn(CARD, /^Counter…$/));
              // ask one step more rent: a counter that changes nothing cannot be sent
              const rent = document.querySelector<HTMLInputElement>(`${CARD} input[type="range"]`);
              if (rent) {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(rent, String(Number(rent.value) + Number(rent.step)));
                rent.dispatchEvent(new Event("input", { bubbles: true }));
                await sleep(200);
              }
            }
            was = card(); n = JSON.stringify(g().lois);
          },
          find: () => btn(CARD, re), done: () => JSON.stringify(g().lois) !== n && card() !== was });
        // their answer, when it comes as a card of its own
        if (document.querySelector(CARD) && !btn(CARD, /^Decline$/)) await poke(() => all(`${CARD} .btn`)[0] ?? null);
        await sleep(300);
      }
    }
    await lettersOff();
    await (st().autoLease(let_.filter((b) => g().holdings[b]), true) as unknown as Promise<void>);

    await cityFirst();
  };
  /** one that goes wrong is written down and the clicks after it still run */
  const decide = async (state: string) => {
    try { await decisions(state, 2); } catch (e) {
      const why = String((e as Error)?.message ?? e);
      if (/^(time ran out|No clicks reached)/.test(why)) throw e;
      clicks.push({ id: ++nextId, state, kind: "decisions", name: "the rest of them", page: st().page, note: why });
    }
  };

  await graphics("high");
  await part("none owned", async () => { await desks("none owned", true); await forSale("none owned", 2); await buildings("none owned", 3, true); });
  const BOOK = "50 owned", FEW = "10 owned";
  if (!tools.only.length || tools.only.includes(FEW)) await buy(10, tools, clicks, 6);
  await part(FEW, () => decide(FEW), 270000);
  if (!tools.only.length || tools.only.some((k) => k !== "none owned" && k !== FEW)) await buy(50, tools, clicks);
  await part(DECIDE, () => decide(BOOK), 130000);
  await part(BOOK, async () => { await desks(BOOK, true); await owned(BOOK); await forSale(BOOK, 2); await build(BOOK); await buildings(BOOK, 3, true); }, 60000);
  await part("Ultra", async () => { await graphics("ultra"); await desks("Ultra", false); await buildings("Ultra", 4, false); await graphics("high"); });
  await part("a month running", async () => {
    // how long a month takes here, so the presses land all through it and on the moment it arrives
    await lettersOff(); await cityFirst(); await rest(6000);
    const t0 = performance.now();
    await st().advance();
    const month = performance.now() - t0;
    const at = [0.2, 0.9, 1, 0.5, 0.95, 1.05];
    let i = 0;
    for (const name of deskItems().map((e) => text(e.querySelector(".rail-label")))) {
      const share = at[i++ % at.length];
      await press("a month running", {
        kind: "open a desk", name, find: () => deskItems().find((e) => text(e.querySelector(".rail-label")) === name) ?? null,
        ready: async () => { await monthOver(); await lettersOff(); await cityFirst(); await rest(6000); },
        asked: () => { void st().advance(); }, wait: () => Math.max(0, month * share - 80),
        done: () => st().page !== "none" && viewOf(st().page),
      });
    }
    await monthOver();
  });
  await part("a year running", async () => {
    for (const name of deskItems().map((e) => text(e.querySelector(".rail-label")))) {
      await press("a year running", {
        kind: "open a desk", name, find: () => deskItems().find((e) => text(e.querySelector(".rail-label")) === name) ?? null,
        ready: async () => { if (!st().advancing) await lettersOff(); if (st().page !== "none") st().setPage("none"); await sleep(300); },
        // (a year ends early at a decision: another is started for the next press)
        asked: () => { if (!st().advancing) st().advanceYear(); }, wait: () => 400 + Math.random() * 600,
        done: () => st().page !== "none" && viewOf(st().page),
      });
    }
    const t0 = performance.now();
    while (st().advancing && performance.now() - t0 < 240000 && performance.now() < tools.until) await sleep(200);
  });
  if (cut) throw Error(cut);
  return clicks;
}

const monthOver = async () => { for (let i = 0; i < 600 && (st().ticking || st().advancing); i++) await sleep(50); };
/** a lease too big for auto-lease is still the owner's to answer, on a card over the page: it is turned down */
const lettersOff = async () => {
  for (let i = 0; i < 20 && document.querySelector(".modal-layer-decision"); i++) {
    const l = st().game?.lois.find((x) => x.awaitM === undefined && (x.referred || !st().game?.holdings[x.bbl]?.autoLease));
    if (l) await (st().respondLoi(l.id, "decline") as unknown as Promise<void>);
    (document.querySelector(".modal-layer-decision [data-esc]") as HTMLElement | null)?.click();
    await sleep(200);
  }
};

type Spot = Point & { bbl: string };
async function askSpots(tools: Tools): Promise<Spot[]> {
  return new Promise((r) => {
    const on = (ev: Event) => {
      const m = godotMessage(ev) as { t: string; spots?: Spot[] } | null;
      if (m?.t !== "bench-spots") return;
      document.removeEventListener("message", on); r(m.spots ?? []);
    };
    document.addEventListener("message", on);
    setTimeout(() => { document.removeEventListener("message", on); r([]); }, 15000);
    tools.send({ t: "bench-spots" });
  });
}

/**
 * the cheapest buildings on the market, bought for cash at the ask, until the firm owns `n` (an empty lot among them); the
 * first `let_` of them are workplaces with room for several tenants, as the cheapest bring no leasing letters
 */
async function buy(n: number, tools: Tools, clicks: Click[], let_ = 0): Promise<void> {
  tools.say(`buying ${n} buildings`);
  const owned = () => Object.keys(st().game?.holdings ?? {}).length;
  const land = (b: string) => st().parcels?.[b]?.class === "land";
  for (let round = 0; round < 12 && owned() < n; round++) {
    const s = st();
    const list = [...(s.game?.listings ?? [])].filter((l) => !s.game?.holdings[l.bbl]).sort((a, b) => a.ask - b.ask);
    const lots = list.filter((l) => land(l.bbl)).slice(0, 2);
    const roomy = list.filter((l) => { const p = s.parcels?.[l.bbl]; return !!p && ["office", "retail", "industrial", "mixed"].includes(p.class) && p.bldgArea >= 40000 && l.ask <= 150e6; }).slice(0, let_);
    for (const l of [...roomy, ...lots, ...list.filter((x) => !land(x.bbl))]) {
      if (owned() >= n) break;
      await (s.buy(l.bbl, "cash", 0, Math.round(l.ask * 1.5)) as unknown as Promise<void>);
    }
    if (owned() < n) await st().advance();
  }
  // EVERY LETTER TAKES THE SCREEN unless its building is on auto-lease (owner, 2026-12-12), and stops the clock with it:
  // the 50 go on auto-lease, as they would for a player who owned them
  const g = st().game;
  if (g) await (st().autoLease(Object.keys(g.holdings).filter((b) => !land(b)), true) as unknown as Promise<void>);
  st().autoLeaseNew(true);
  tools.say(`owns ${owned()} buildings`);
  if (owned() < n) clicks.push({ id: ++nextId, state: `${n} owned`, kind: "buy", name: `${n} buildings`, page: st().page, note: `only ${owned()} could be bought` });
}
