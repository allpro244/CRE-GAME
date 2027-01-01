// PROTOTYPE (branch claude/street-block-prototype only): the game's panels as a
// transparent web layer over the Godot city. Godot's WebView (godot_wry) injects
// `window.ipc`; with it present the game skips its own map and talks to Godot:
//   page → Godot  window.ipc.postMessage(JSON)  {t:"ui",over} {t:"sel",bbl,site,nbrs} {t:"lens",lens} {t:"owned",bbls,status} {t:"ready"}
//                 {t:"sky",month,weather,precipitation,overcast,snow} (the month's weather, cityVisualState)
//                 {t:"graphics",q} (Settings → Graphics: low … ultra)
//                 {t:"lensdata",lens,ramp,step,vals,rest,alpha} (the active lens, lot by lot: lensItems.ts)
//   Godot → page  document "message" CustomEvent, detail = JSON  {t:"click"|"dbl"|"hover", bbl}
import { godotMessage } from "./message";
import { nativeReadsSubscribe, nativeReadsVersion } from "@/iface/runtime";
import { useStore, type DesignPreview } from "@/state/store";
import type { GeneratedCity } from "@/citygen/index.mjs";
import { cityPayload } from "./cityPayload";
import { setCityDrawer, setRise } from "@/state/cityRise";
import { assembledSites, deskItem, dynItems, type LotRings } from "./dynItems";
import { finishItems } from "./finishes";
import { lifeSync, resetLife } from "./lifeItems";
import { lensData } from "./lensItems";
import { projection, type Proj } from "./projection";
import { cityVisualState } from "@/map/cityVisuals";
import { selMessage } from "./selMessage";
import { afterPaint } from "@/ui/afterPaint";
import { watchDeskFits } from "@/ui/deskMeasure";
import { setCityBuildSource, type CityBuildState } from "@/ui/cityBuild";
import { ownedMessage } from "./ownedMessage";
import { marksMessage, namesMessage } from "./mapMarks";
import type { Stands } from "./masonDesign";
import { openLooked, setRide, setWalking, showBigMap, startWalk, walk } from "./walk";
import { keepTown, stoodAt } from "./walkMap";
import { drop, dropSaid, pickUp } from "./walkDrop";
import { newLook } from "@/ui/look";
import { BENCH, benchTap, benchTime, runBench } from "./bench";

type Ipc = { postMessage: (s: string) => void };

// DEV BRIDGE (prototypes/street-block/tools/godot-web.mjs): where the desktop web view cannot
// run (godot_wry on Linux), ?godot=ws://127.0.0.1:PORT carries the same messages over a
// WebSocket to the Godot shell started with --ws-bridge=PORT. Godot's replies arrive as the
// same document "message" events the web view raises.
const devWs = ((): Ipc | undefined => {
  if (typeof window === "undefined") return undefined;
  const url = new URLSearchParams(location.search).get("godot");
  if (!url || !url.startsWith("ws://127.0.0.1:")) return undefined;
  const ws = new WebSocket(url);
  const queue: string[] = [];
  ws.onopen = () => { for (const q of queue.splice(0)) ws.send(q); };
  ws.onmessage = (e) => document.dispatchEvent(new CustomEvent("message", { detail: String(e.data) }));
  const post = (s: string) => { if (ws.readyState === WebSocket.OPEN) ws.send(s); else queue.push(s); };
  (window as unknown as { __godotDev?: unknown }).__godotDev = post;   // the harness asks for frames
  return { postMessage: post };
})();
// END DEV BRIDGE

const ipc = (): Ipc | undefined => (window as unknown as { ipc?: Ipc }).ipc ?? devWs;

/** True inside the Godot shell (or with ?godot for testing in a browser). */
export const GODOT = typeof window !== "undefined" &&
  (!!ipc() || new URLSearchParams(location.search).has("godot"));

const send = (m: object) => {
  const s = JSON.stringify(m);
  if (BENCH) benchTap(m as { t?: string }, s.length);   // the PC benchmark counts every message (bench.ts)
  ipc()?.postMessage(s);
  const { t, items } = m as { t: string; items?: Item[] };
  if (items && t in worn) { worn[t] = items; wornSubs.forEach((f) => f()); }
};

/** The program closes (only the Godot shell can: a page in a browser has no such button). */
export const quitProgram = () => send({ t: "quit" });

// WHAT A BUILDING THAT STANDS WEARS: its works, wear and grade, empty shops, opening bunting, a job in it. The desk copies
// them from the city (desk_preview.gd _standing), so its picture is as old as the lists the city was last sent.
type Item = { bbl: string };
const worn: Record<string, Item[] | undefined> = { finishes: undefined, vacancy: undefined, dyn: undefined };
const wornSubs = new Set<() => void>();
export const onWorn = (f: () => void) => { wornSubs.add(f); return () => { wornSubs.delete(f); }; };
let wornOf = "", wornFrom: unknown[] = [], wornText = "";
/** All of it in one string, which changes when the building's picture does. */
export function wornBy(bbl: string): string {
  const lists = Object.values(worn);
  if (bbl !== wornOf || lists.some((l, i) => l !== wornFrom[i])) {
    wornOf = bbl;
    wornFrom = lists;
    wornText = JSON.stringify(lists.map((l) => l?.find((it) => it.bbl === bbl) ?? 0));
  }
  return wornText;
}
/** A message to Godot (src/godot/engineClient.ts sends the native engine's calls through it). */
export const godotSend = send;

let lotRings: LotRings | undefined;
let deskId = 0;
let cachedScheme = "", cachedSkin = "";
/** `k`: the piece of the leases under the pointer (0 none). `same`: the picture the page has still holds, and none came. */
interface DeskReply { jpeg?: string; k?: number; same?: boolean; more?: boolean; looks?: [number, number] }
const deskReplies = new Map<number, (r: DeskReply) => void>();
/** Which way each building's street front looks, east and north, once Godot has drawn it (desk_preview.gd _face). */
const looks = new Map<string, [number, number]>();
const lookers = new Set<() => void>();
export const looksOf = (bbl: string) => looks.get(bbl);
export const onLooks = (tell: () => void) => { lookers.add(tell); return () => { lookers.delete(tell); }; };
export function closeDeskPreview() {
  cachedScheme = cachedSkin = "";
  deskReplies.clear();
  send({ t: "deskClose" });
}
/** Who holds what on the walls of a building that stands (Godot lease_skin.gd): the page's table (ui/panels/file/leaseTable.ts),
 *  whether all of it shows or only what is lit, and the hatches' two colours. */
export interface DeskSkin { n: number; segs: unknown[]; all: boolean; line: string; pale: string }
export interface DeskView {
  az: number; el: number; zoom: number; pan: number; width: number; height: number; tier?: [number, number];
  /** look at one part of the building (its street front, a piece of its wall, its roof), from a person's height across
   *  the street (`el` 0 is level, more looks up), and without the buildings around it */
  part?: "street" | "wall" | "top"; walk?: boolean; hood?: boolean;
  /** the lot before anything is chosen for it, seen with this much room above it (metres), and with nothing on it (`bare`) */
  lot?: number; bare?: boolean;
  /** the view's own size on the page, which the hatches are drawn to */
  across?: number; down?: number;
  /** the pointer's place on the picture (0 to 1), or what is lit from elsewhere; and what is picked */
  at?: [number, number]; hot?: number; pick?: number;
}

export function requestDeskPreview(p: DesignPreview, view: DeskView,
  callback: (jpeg: string | null, r: DeskReply) => void, skin?: DeskSkin): () => void {
  const id = ++deskId;
  const game = useStore.getState().game;
  const site = assembledSites(game?.merged, lotRings).get(p.bbl);
  // (a building that stands is drawn anew when what it wears changes, not for each month)
  const key = JSON.stringify([p, game?.citySeed, p.stands ? wornBy(p.bbl) : game?.month, site]);
  if (!lotRings?.has(p.bbl) || !game) {
    queueMicrotask(() => callback(null, {}));
    return () => {};
  }
  const item = key === cachedScheme ? undefined : deskItem(p, lotRings, game.citySeed ?? 1, game.month, site);
  const skinKey = skin ? JSON.stringify(skin) : "";
  deskReplies.set(id, (r) => {
    const drawn = !!(r.jpeg || r.same);
    cachedScheme = drawn ? key : "";
    cachedSkin = drawn ? skinKey : "";
    const was = looks.get(p.bbl);
    if (r.looks && (was?.[0] !== r.looks[0] || was[1] !== r.looks[1])) {
      looks.set(p.bbl, r.looks);
      lookers.forEach((tell) => tell());
    }
    callback(r.jpeg || null, r);
  });
  send({ t: "deskPreview", id, item, view, skin: skinKey === cachedSkin ? undefined : skin ?? null });
  return () => { deskReplies.delete(id); };
}

/** One picture on the Build desk's cards (ui/kit/cardPictures.ts): the scheme on its own lot, and what of it to show. */
export interface DeskCard {
  scheme: DesignPreview;
  view: { az: number; el: number; zoom: number; width: number; height: number; part?: "street" | "wall" | "top" };
  /** the picture, null for none, and what the scheme stands as (a design that does not fit its lot leaves the walls) */
  done: (jpeg: string | null, as: Stands | undefined) => void;
}
let cardId = 0;
const cardReplies = new Map<number, DeskCard["done"]>();
export function closeDeskCards() {
  cardReplies.clear();
  send({ t: "deskCardsClose" });
}
/** Godot draws them one after another (desk_preview.gd deal). A new hand takes the place of what is left of the last one;
 *  the picture under way then is finished, and still comes. */
export function requestDeskCards(cards: DeskCard[]) {
  const game = useStore.getState().game;
  const [under] = cardReplies;
  cardReplies.clear();
  if (under) cardReplies.set(...under);
  const sites = assembledSites(game?.merged, lotRings);
  const hand = cards.flatMap(({ scheme, view, done }) => {
    if (!game || !lotRings?.has(scheme.bbl)) { queueMicrotask(() => done(null, undefined)); return []; }
    const id = ++cardId;
    cardReplies.set(id, done);
    return [{ id, item: deskItem(scheme, lotRings, game.citySeed ?? 1, game.month, sites.get(scheme.bbl)), view }];
  });
  send({ t: "deskCards", cards: hand });
}

// WATCHING A BUILDING SITE (shell.gd _watch_site): Godot's camera goes round it until the player takes it back, and says so
// ({t:"siteWatch",bbl}). `lapse`: a finished building goes up again before them, from the hole to the opening.
let siteOn: string | null = null;
const siteSubs = new Set<() => void>();
let filming = false;
export const siteWatch = {
  get: () => siteOn,
  /** The building is going up again before them, from when they asked for it. */
  filming: () => filming,
  subscribe: (f: () => void) => { siteSubs.add(f); return () => { siteSubs.delete(f); }; },
  // (a moment later: the panel or card it was pressed on goes first, and the flight to the building)
  start: (bbl: string, lapse = false) => { filming = lapse; window.setTimeout(() => send({ t: "siteWatch", bbl, lapse, off: panelOffset() }), 80); },
  stop: () => send({ t: "siteWatch", bbl: null }),
};

/** A building beside its page (shell.gd _stand): it stands in the town left free right of `left` and under `top`, fractions
 *  of the window; null gives the map its own view back. */
let beside: [string, number, number] | null = null;
const stand = (bbl: string | null, left = 0, top = 0, band = 0) => {
  const [l, t, b] = [left, top, band].map((x) => Math.round(x * 1000) / 1000);
  send({ t: "stand", bbl, left: l, top: t, band: b, cut: window.matchMedia("(prefers-reduced-motion: reduce)").matches });
};
export const standBeside = (bbl: string | null, left = 0, top = 0) => {
  const was = !!beside;
  beside = bbl ? [bbl, left, top] : null;
  if (was !== !!beside) besideSubs.forEach((f) => f());
  if (!fronted) stand(bbl, left, top);
};
export const besideNow = () => !!beside;
const besideSubs = new Set<() => void>();
export const onBeside = (f: () => void) => { besideSubs.add(f); return () => { besideSubs.delete(f); }; };

/** The town's sound, the music and the short ones (ui/Sounds.tsx, sound.gd). */
export const sendSound = (m: { t: "sound" | "cue" } & Record<string, unknown>) => send(m);

/** A building that opened (ui/FrontPage.tsx), shown before whatever page is open, which has its own back afterwards. Under a
 *  page across the top, `band` of the window's height, its outline comes back: a picture of the window, white where it is,
 *  or none where it cannot be shown (on a walk). */
let fronted = false, outline: { bbl: string; mask: string; l: number; r: number; top: number } | null = null;
const outlineSubs = new Set<() => void>();
export const frontView = {
  get: () => outline,
  subscribe: (f: () => void) => { outlineSubs.add(f); return () => { outlineSubs.delete(f); }; },
  show: (bbl: string | null, at: { left?: number; top?: number; band?: number } = {}) => {
    fronted = !!bbl;
    outline = null;
    outlineSubs.forEach((f) => f());
    if (bbl) stand(bbl, at.left, at.top, at.band);
    else if (beside) stand(...beside);
    else stand(null);
  },
};

/** Walk mode (walk.ts; godot/hero.gd): Godot owns the state and reports it, whoever changed it; a button asks. */
export const godotWalk = {
  get: () => walk.get().on,
  subscribe: walk.subscribe,
  set: (on: boolean) => send({ t: "walk", on }),
  /** Stand in front of this building or lot. */
  to: (bbl: string) => send({ t: "walkTo", bbl }),
  /** Or at a place, metres east and north; Godot says {t:"went"} when there is somewhere to stand. */
  toPlace: (x: number, y: number) => send({ t: "walkTo", x, y }),
};
/** The person is picked up from the map's bar (walkDrop.ts); `carried`: with no button held, from the keyboard. */
export const liftWalker = (at: { clientX: number; clientY: number }, carried = false) => {
  useStore.getState().hover(null);
  pickUp(at, send, overUi, carried);
};

/** The pointer is "over the UI" when the element under it is not the bare page. */
export function overUi(el: Element | null): boolean {
  if (!el) return false;
  if (el === document.documentElement || el === document.body) return false;
  if (el.id === "root" || el.classList.contains("app")) return false;
  return true;
}

/** How far (a fraction of the window's width) to push a framed lot to the right so it sits in
 *  the middle of the city left uncovered by the panels: measured, as the old map measured it
 *  (MapView flyTo), by walking in from each edge along three rows until a pixel is the bare page. */
function panelOffset(): number {
  const W = window.innerWidth, H = window.innerHeight;
  const covered = (fromRight: boolean) => {
    let most = 0;
    for (const fy of [0.3, 0.5, 0.7]) {
      const y = H * fy;
      let d = 0;
      for (; d < W * 0.55; d += 12) {
        const x = fromRight ? W - 2 - d : 2 + d;
        if (!overUi(document.elementFromPoint(x, y))) break;
      }
      most = Math.max(most, d);
    }
    return most;
  };
  return Math.round(((covered(false) - covered(true)) / 2 / W) * 1000) / 1000;
}

let started = false;
// debugging handle (prototype): read when asked, so the import order of a one-file build (bridge.ts can run
// before the store's module has) never leaves it empty
Object.defineProperty(window, "__bw", { get: () => useStore, configurable: true });
export function startGodotBridge() {
  if (started || !GODOT) return;
  started = true;
  document.documentElement.classList.add("godot-shell");

  startWalk(send, overUi);   // (first: while the player walks the mouse and the keys are its own)

  let lastOver: boolean | null = null;
  const track = (e: PointerEvent | MouseEvent) => {
    const over = overUi(document.elementFromPoint(e.clientX, e.clientY));
    if (over !== lastOver) { lastOver = over; send({ t: "ui", over }); quiet(useStore.getState()); }
  };
  window.addEventListener("pointermove", track, { capture: true, passive: true });
  window.addEventListener("pointerdown", track, { capture: true, passive: true });

  // The mouse over the city, sent to Godot by the page itself: {t:"ptr",k,x,y,b} with x and y as
  // fractions of the window. The web view's own forwarding of mouse events is not relied on (on
  // Windows a drag never reached the camera). A press on the bare page starts a drag that runs
  // until the button is let go, wherever the pointer goes meanwhile.
  let held = 0;   // buttons pressed on the city (bit 1 left, bit 2 right)
  const ptr = (k: string, e: MouseEvent, extra: object = {}) =>
    send({ t: "ptr", k, x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight, ...extra });
  const btn = (b: number) => (b === 0 ? 1 : b === 2 ? 2 : 0);
  window.addEventListener("pointerdown", (e) => {
    const b = btn(e.button);
    if (!b || overUi(document.elementFromPoint(e.clientX, e.clientY))) return;
    if (b === 1 && drop.get().on) return;   // (the click puts the person down, walkDrop.ts)
    held |= b;
    ptr("down", e, { b });
  }, { capture: true, passive: true });
  window.addEventListener("pointerup", (e) => {
    const b = btn(e.button);
    if (!(held & b)) return;
    held &= ~b;
    ptr("up", e, { b });
    quiet(useStore.getState());
  }, { capture: true, passive: true });
  window.addEventListener("pointermove", (e) => {
    if (held || !overUi(document.elementFromPoint(e.clientX, e.clientY))) ptr("move", e);
  }, { capture: true, passive: true });
  window.addEventListener("selectstart", (e) => { if (held) e.preventDefault(); }, { capture: true });   // (a drag over the city marks no words)
  window.addEventListener("blur", () => { held = 0; send({ t: "ptr", k: "cancel" }); });
  window.addEventListener("wheel", (e) => {
    if (overUi(document.elementFromPoint(e.clientX, e.clientY))) return;
    ptr("wheel", e, { dy: Math.sign(e.deltaY) });
  }, { capture: true, passive: true });
  window.addEventListener("dblclick", (e) => {
    if (!drop.get().on && !overUi(document.elementFromPoint(e.clientX, e.clientY))) ptr("dbl", e);
  }, { capture: true, passive: true });
  // The browser the panels run in stays out of sight: its own menu only where there is text to cut and paste, and none of
  // its keys (reload, find, print, zoom, downloads, its developer tools).
  window.addEventListener("contextmenu", (e) => {
    if (!(e.target as Element | null)?.closest?.("input:not([type=range],[type=checkbox],[type=radio]), textarea, [contenteditable]")) e.preventDefault();
  }, { capture: true });
  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (/^f(3|5|7|12)$/.test(k) || ((e.ctrlKey || e.metaKey) && !e.altKey && (/^[rpfgjuo0=+_-]$/.test(k)))) e.preventDefault();
  }, { capture: true });
  // Typing in a field must not drive the camera.
  const focusMsg = () => {
    const a = document.activeElement as HTMLElement | null;
    const typing = !!(a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable));   // (a drawing's handle has no isContentEditable)
    send({ t: "typing", on: typing });
  };
  document.addEventListener("focusin", focusMsg);
  document.addEventListener("focusout", () => setTimeout(focusMsg, 0));

  // The native window may not receive keys while a WebView2 field has focus.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "F11") return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) send({ t: "toggleFullscreen" });
  }, { capture: true });

  document.addEventListener("message", (ev) => {
    const m: { t?: string; mode?: string; bbl?: string | null; on?: boolean } | null = godotMessage(ev);
    if (!m) return;
    // F11 is handled by Godot. Keep the setting and next launch in sync.
    if (m.t === "display" && (m.mode === "fullscreen" || m.mode === "windowed")) {
      const state = useStore.getState();
      if (state.display !== m.mode) state.setDisplay(m.mode);
      return;
    }
    if (m.t === "deskFrame") {
      const { id, ...r } = m as DeskReply & { id: number };
      const reply = deskReplies.get(id);
      deskReplies.delete(id);
      reply?.(r);
      return;
    }
    if (m.t === "deskCard") {
      const { id, jpeg, as } = m as { id: number; jpeg?: string; as?: Stands };
      const done = cardReplies.get(id);
      for (const k of cardReplies.keys()) if (k <= id) cardReplies.delete(k);     // (in order: one passed over never comes)
      done?.(jpeg || null, as);
      return;
    }
    if (m.t === "siteWatch") { siteOn = m.bbl ?? null; if (!siteOn) filming = false; siteSubs.forEach((f) => f()); return; }
    if (m.t === "lapse-over") { filming = false; siteSubs.forEach((f) => f()); return; }
    if (m.t === "outline") { if (fronted) { outline = m as typeof outline; outlineSubs.forEach((f) => f()); } return; }
    if (m.t === "walk") { setWalking(!!m.on); return; }
    if (m.t === "ride") { setRide(m as Parameters<typeof setRide>[0]); return; }
    if (m.t === "walkAt") { stoodAt(m as { x?: number; y?: number; yaw?: number; label?: string }); return; }
    if (m.t === "went") { showBigMap(false); return; }
    if (m.t === "drop") { dropSaid(m as { ok?: boolean; label?: string }); return; }
    if (m.t === "open") { openLooked(m.bbl ?? null); return; }
    if (m.t === "proj") { projection.update(m as unknown as Proj); return; }   // the overlays' places on screen
    // Godot's frame rate, once a second; the store only hears it while the readout is on
    // (an unconditional setFps re-rendered the top bar every second, as on the old map)
    if (m.t === "city-rising") {
      const { town, deal } = m as { town?: [string, number, number]; deal?: number };
      if (String(town) !== String(heardTown)) { heardTown = town; heardMs = performance.now(); }
      setRise({ ...(town ? { town: { at: town[0], done: town[1], of: town[2] } } : {}), ...(deal !== undefined ? { dealt: deal / 1000 } : {}) });
      return;
    }
    if (m.t === "city-up") { cityBuild = { phase: "drawn" }; setRise({ up: true }); wentUp?.(); return; }
    if (m.t === "fps") { const s0 = useStore.getState(); if (s0.fpsOn) s0.setFps(Math.round(Number((m as { v?: number }).v ?? 0))); return; }
    const st = useStore.getState();
    if (st.phase !== "playing") return;
    // (the new look has no veil beside a page: bare ground there puts the page away, as the veil did)
    if (m.t === "click") { if (m.bbl) st.focus(m.bbl, true); else if (newLook() && st.page !== "none") st.setPage("none"); else st.select(null); }
    else if (m.t === "dbl" && m.bbl) st.openProperty(m.bbl, "summary");
    else if (m.t === "hover") st.hover(drop.get().on ? null : m.bbl ?? null);   // (the person held over it has their own label)
  });

  let ownedKey = "", marksKey = "", namesKey = "";
  let origin: [number, number] | null = null;
  let selKey = "";
  let dynKey = "";
  let lensKey = "";
  let skyKey = "";
  let citySent: unknown = null;
  // the Performance panel's city line (cityBuild.ts): Godot draws the city; the desk's fits are
  // worked out from the lots (deskMeasure.ts), since no map layer draws its preview here
  let cityBuild: CityBuildState | undefined;
  setCityBuildSource(() => cityBuild);
  watchDeskFits();

  let finishKey = "", finishVer = -1;
  let lensVer = -1, selVer = -1;
  const sendCity = (c: GeneratedCity) => {
    citySent = c;
    const t0 = performance.now();
    const city = benchTime("city", () => cityPayload(c));
    origin = city.source.origin;
    keepTown(city);
    cachedScheme = cachedSkin = "";
    lotRings = new Map(city.parcels.map((pp) => [pp.bbl, pp.ring as [number, number][]]));   // the player's forms are solved on these (dynItems)
    send({ t: "city", city });
    finishKey = ""; dynKey = ""; namesKey = "";
    resetLife();   // Godot drops the old signs with the old city: the next sync sends them whole
    cityBuild = { phase: "building" };   // Godot says when it is up ("city-up")
    projection.reset();
    console.log(`godot: city sent in ${Math.round(performance.now() - t0)} ms`);
  };
  // a new game's town goes to Godot as soon as it is cut (state/cityRise.ts), and play begins once it stands
  let wentUp: (() => void) | null = null, heardMs = 0, heardTown: [string, number, number] | undefined;
  setCityDrawer({
    offer: sendCity,
    up: () => new Promise<void>((resolve) => {
      heardMs = performance.now();
      // nothing more of it up for a minute: let the player in rather than hold the start screen for ever
      const watch = window.setInterval(() => { if (performance.now() - heardMs > 60000) { console.warn("godot: the city has stopped going up"); wentUp?.(); } }, 5000);
      wentUp = () => { window.clearInterval(watch); wentUp = null; resolve(); };
      send({ t: "city-up?" });
    }),
  });
  const sync = (s: ReturnType<typeof useStore.getState>, p?: ReturnType<typeof useStore.getState>) => {
    // the selection: the whole assembled site (siteDeeds) and the lots touching it, as MapView
    // outlines them; resent when the site or the adjacency changes under it, or the engine's answer about it comes in
    // (the first click on a building marked nothing)
    if (!p || s.selectedBBL !== p.selectedBBL || s.adjacency !== p.adjacency || s.game?.merged !== p.game?.merged || selVer !== nativeReadsVersion()) {
      selVer = nativeReadsVersion();
      const msg = benchTime("sel", () => selMessage(s.game, s.adjacency, s.selectedBBL));
      const k = benchTime("sel", () => JSON.stringify(msg));
      if (k !== selKey) { selKey = k; send(msg); }
    }
    // a flight leaves room for the open panel: the lot lands in the middle of what is left
    if (!p || s.flyTo !== p.flyTo) { if (s.flyTo) send({ t: "fly", bbl: s.flyTo.bbl, off: panelOffset() }); }
    // "show book on map": the whole book (or one firm's, under the map's firm filter) in frame
    if (p && s.fitBook !== p.fitBook && s.game) {
      const firm = s.mapFilter === "firm" ? s.game.rivals.find((r) => r.id === s.mapFirm) : undefined;
      const bbls = (firm ? firm.bbls : Object.keys(s.game.holdings)).filter((b) => !s.game!.merged?.[b]);
      if (bbls.length) send({ t: "fit", bbls, off: panelOffset() });
    }
    if (!p || s.lens !== p.lens || s.demandTransit !== p.demandTransit) {
      send({ t: "lens", lens: s.lens === "demandSites" ? "demand" : s.lens, transit: s.demandTransit });
    }
    if (p && s.game && s.parcels && (s.mapFilter !== p.mapFilter || s.mapFirm !== p.mapFirm || s.lens !== p.lens)) {
      const mm = marksMessage(s.game, s.parcels, s.mapFilter, s.mapFirm, s.lens === "listings");
      const mk = JSON.stringify(mm);
      if (mk !== marksKey) { marksKey = mk; send(mm); }
    }
    // the place names: the bar's Names switch, and the civic works' names (parks, stations, bridges)
    if (origin && (!p || s.placeNames !== p.placeNames || s.game?.lines !== p.game?.lines)) {
      const nm = namesMessage(s.game, s.parcels, s.city, origin, s.placeNames);
      const nk = JSON.stringify(nm);
      if (nk !== namesKey) { namesKey = nk; send(nm); }
    }
    // step 4 (light): the Graphics setting picks Godot's look (city.gd apply_graphics)
    if (p && (s.graphics !== p.graphics || s.graphicsOverrides !== p.graphicsOverrides)) {
      send({ t: "graphics", q: s.graphics, overrides: BENCH ? {} : s.graphicsOverrides });
    }
    // the Display setting: windowed or fullscreen (shell.gd set_display)
    if (p && s.display !== p.display) send({ t: "display", mode: s.display });
    // the active lens's colours, lot by lot (lensItems.ts), only when they change
    if (!p || s.lens !== p.lens || s.game !== p.game || s.parcels !== p.parcels || lensVer !== nativeReadsVersion()) {
      lensVer = nativeReadsVersion();
      const ld = benchTime("lensdata", () => lensData(s.game, s.parcels, s.lens));
      const lk = benchTime("lensdata", () => (ld ? JSON.stringify(ld) : "none"));
      if (lk !== lensKey) { lensKey = lk; send(ld ?? { t: "lensdata", lens: "none", ramp: [], step: true, vals: {}, rest: null, alpha: 0 }); }
    }
    // the city itself: sent whole when it is generated or grows; Godot builds it
    if (s.city && s.city !== citySent) sendCity(s.city);
    if (s.city && namesKey === "" && origin) {
      const nm = namesMessage(s.game, s.parcels, s.city, origin, s.placeNames);
      namesKey = JSON.stringify(nm); send(nm);
    }
    if (s.game && s.parcels && (!p || s.game !== p.game || s.parcels !== p.parcels || s.city !== p.city || finishVer !== nativeReadsVersion())) {
      finishVer = nativeReadsVersion();
      const items = finishItems(s.game, s.parcels);
      const key = JSON.stringify(items);
      if (key !== finishKey) { finishKey = key; send({ t: "finishes", items }); }
    }
    if (s.game && (!p || s.game !== p.game || s.city !== p.city || s.ownedMark !== p.ownedMark)) {
      const items = benchTime("dyn", () => dynItems(s.game!, lotRings));
      const dk = benchTime("dyn", () => JSON.stringify(items));
      if (dk !== dynKey) { dynKey = dk; send({ t: "dyn", items, of: `${s.game.citySeed ?? 0}-${s.game.seed}` }); }   // (of: the campaign, whose towers' looks Godot remembers)
      // your buildings, gilded (the map bar's Mine), each deed's state on its parapet
      const om = benchTime("owned", () => ownedMessage(s.game!, s.ownedMark));
      const k = benchTime("owned", () => JSON.stringify(om));
      if (k !== ownedKey) { ownedKey = k; send(om); }
      // the map's pins and filter (mapMarks.ts): what is for sale, and Book / Cranes / one firm
      if (s.parcels) {
        const mm = benchTime("marks", () => marksMessage(s.game!, s.parcels!, s.mapFilter, s.mapFirm, s.lens === "listings"));
        const mk = benchTime("marks", () => JSON.stringify(mm));
        if (mk !== marksKey) { marksKey = mk; send(mm); }
      }
      // the light: this month's weather and snow, as the map's own sky reads it
      const v = benchTime("sky", () => cityVisualState(s.game!));
      const sky = { t: "sky", month: ((Math.floor(s.game.month) % 12) + 12) % 12 + 1, weather: v.weather, precipitation: v.precipitation, overcast: v.overcast, snow: v.snowCover };
      const sk = JSON.stringify(sky);
      if (sk !== skyKey) { skyKey = sk; send(sky); }
    }
  };
  projection.attach(send);
  // A DESK OVER THE CITY, OR THE CLOCK RUNNING, PAUSES ITS ANIMATION (the old map's rule):
  // traffic and crowds stop and only city drawing slows. The shell keeps polling for input
  // and engine replies at display rate. Photo frame hides Godot's captions with the chrome.
  // The new look leaves the town in sight beside a page: it wakes while the pointer is on it, and rests again over the page.
  let pauseSent: boolean | null = null, photoSent: boolean | null = null;
  const quiet = (s: ReturnType<typeof useStore.getState>) => {
    const pause = (s.page !== "none" && !(newLook() && (lastOver === false || held))) || s.ticking || s.advancing || !!s.autoplay;
    if (pause !== pauseSent) { pauseSent = pause; send({ t: "pause", on: pause }); }
    if (s.photoFrame !== photoSent) { photoSent = s.photoFrame; send({ t: "photo", on: s.photoFrame }); }
  };
  useStore.subscribe((s) => quiet(s));
  quiet(useStore.getState());
  // THE SAVED GRAPHICS AND DISPLAY, once as the page opens and so before any town: `sync` only hears of changes, and
  // Godot would keep its own look (Max) whatever the menu shows. The benchmark sets its own levels.
  if (!BENCH) {
    const s = useStore.getState();
    send({ t: "graphics", q: s.graphics, overrides: s.graphicsOverrides });
    send({ t: "display", mode: s.display });
  }
  useStore.subscribe((s, p) => benchTime("sync(all)", () => sync(s, p)));
  // the engine's answers land after the lens was painted at its empty values: paint it again
  nativeReadsSubscribe(() => { const s = useStore.getState(); sync(s, s); });
  // The signs come from every street roll in town, which the page reads from the month's text only here
  // (iface/runtime.ts decodeNativeState): they go once the month is on screen, not inside the click.
  let lifeOf = useStore.getState().game, lifeDue = false;
  useStore.subscribe((s, p) => {
    if (s.game === p.game || lifeDue) return;
    lifeDue = true;
    afterPaint(() => {
      lifeDue = false;
      const was = lifeOf;
      lifeOf = useStore.getState().game;
      benchTime("life(signs,vacancy,market)", () => lifeSync(lifeOf, was, send));
    });
  });

  // The start flow is the game's own (menu, new game, continue, save slots): Godot draws
  // whatever town the run is in. It hears each phase (its status text clears once play
  // starts), and on the way back to the menu it lets the town go: the next run's town, even
  // the same one, is sent whole.
  let phaseSent = "";
  const phase = (s: ReturnType<typeof useStore.getState>) => {
    if (s.phase === phaseSent) return;
    phaseSent = s.phase;
    send({ t: "phase", phase: s.phase });
    if (s.phase === "playing") send({ t: "ready" });   // (the shell before the phase message)
    // (on the first menu too: a page reloaded over a shell still showing the last town)
    if (s.phase === "menu") {
      send({ t: "clear" });
      citySent = null; ownedKey = ""; marksKey = ""; namesKey = ""; origin = null; dynKey = ""; skyKey = "";
      projection.reset();
    }
  };
  useStore.subscribe((s) => phase(s));
  phase(useStore.getState());
  runBench(send);   // only with ?bench=1 ("Broadway and Wall.exe" -- --pcbench): bench.ts
}

