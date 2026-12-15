// PROTOTYPE (branch claude/street-block-prototype only): the game's panels as a
// transparent web layer over the Godot city. Godot's WebView (godot_wry) injects
// `window.ipc`; with it present the game skips its own map and talks to Godot:
//   page → Godot  window.ipc.postMessage(JSON)  {t:"ui",over} {t:"sel",bbl} {t:"lens",lens} {t:"owned",bbls} {t:"ready"}
//                 {t:"sky",month,weather,precipitation,overcast,snow} (the month's weather, cityVisualState)
//   Godot → page  document "message" CustomEvent, detail = JSON  {t:"click"|"dbl"|"hover", bbl}
import { useStore } from "@/state/store";
import { cityPayload } from "./cityPayload";
import { dynItems } from "./dynItems";
import { lifeSync } from "./lifeItems";
import { landmarks } from "./landmarks";
import { cityVisualState } from "@/map/cityVisuals";
import type { BuildingVolume } from "@/map/volume";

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

const send = (m: object) => ipc()?.postMessage(JSON.stringify(m));

// HERO: walk mode (the third-person hero, godot/hero.gd). Godot owns the state and reports
// it ({t:"walk",on}) whether F2 or the map's Walk button changed it; the button asks.
let walkOn = false;
const walkSubs = new Set<() => void>();
export const godotWalk = {
  get: () => walkOn,
  subscribe: (f: () => void) => { walkSubs.add(f); return () => { walkSubs.delete(f); }; },
  set: (on: boolean) => send({ t: "walk", on }),
};
function setWalkState(on: boolean) {
  if (on === walkOn) return;
  walkOn = on;
  walkSubs.forEach((f) => f());
}
// END HERO

/** The pointer is "over the UI" when the element under it is not the bare page. */
function overUi(el: Element | null): boolean {
  if (!el) return false;
  if (el === document.documentElement || el === document.body) return false;
  if (el.id === "root" || el.classList.contains("app")) return false;
  return true;
}

let started = false;
(window as unknown as { __bw?: unknown }).__bw = useStore; // debugging handle (prototype)
export function startGodotBridge() {
  if (started || !GODOT) return;
  started = true;
  document.documentElement.classList.add("godot-shell");

  let lastOver: boolean | null = null;
  const track = (e: PointerEvent | MouseEvent) => {
    const over = overUi(document.elementFromPoint(e.clientX, e.clientY));
    if (over !== lastOver) { lastOver = over; send({ t: "ui", over }); }
  };
  window.addEventListener("pointermove", track, { capture: true, passive: true });
  window.addEventListener("pointerdown", track, { capture: true, passive: true });
  // Typing in a field must not drive the camera.
  const focusMsg = () => {
    const a = document.activeElement as HTMLElement | null;
    const typing = !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable);
    send({ t: "typing", on: typing });
  };
  document.addEventListener("focusin", focusMsg);
  document.addEventListener("focusout", () => setTimeout(focusMsg, 0));

  // HERO (walk mode, godot/hero.gd): while the hero is on the street, WASD/Space/Shift/
  // Ctrl move it, so the game's own hotkeys (Space = play/pause, letters, digits) stand
  // down — benched in the capture phase before the desks' window listeners see them.
  // Typing in a field is untouched. Godot reports {t:"walk",on} when F2 toggles it.
  window.addEventListener("keydown", (e) => {
    if (!walkOn || e.metaKey || e.ctrlKey || e.altKey) return;
    const a = e.target as HTMLElement | null;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
    if (e.code === "Space" || /^Key[A-Z]$/.test(e.code) || /^Digit[0-9]$/.test(e.code)) {
      e.preventDefault(); e.stopPropagation();
    }
  }, { capture: true });
  // END HERO

  document.addEventListener("message", (ev) => {
    let m: { t?: string; bbl?: string | null; on?: boolean } = {};
    try {
      const d = (ev as CustomEvent).detail;
      m = typeof d === "string" ? JSON.parse(d) : d;
    } catch { return; }
    if (m.t === "walk") { setWalkState(!!m.on); return; }   // HERO: hotkey bench above, Walk button
    const st = useStore.getState();
    if (st.phase !== "playing") return;
    if (m.t === "click") { if (m.bbl) st.focus(m.bbl, true); else st.select(null); }
    else if (m.t === "dbl" && m.bbl) st.openProperty(m.bbl, "summary");
    else if (m.t === "hover") st.hover(m.bbl ?? null);
  });

  let ownedKey = "";
  let dynKey = "";
  let skyKey = "";
  let citySent: unknown = null;
  const sync = (s: ReturnType<typeof useStore.getState>, p?: ReturnType<typeof useStore.getState>) => {
    if (!p || s.selectedBBL !== p.selectedBBL) send({ t: "sel", bbl: s.selectedBBL ?? null });
    if (!p || s.flyTo !== p.flyTo) { if (s.flyTo) send({ t: "fly", bbl: s.flyTo.bbl }); }
    if (!p || s.lens !== p.lens) send({ t: "lens", lens: s.lens });
    // the city itself: sent whole when it is generated or grows; Godot builds it
    if (s.city && s.city !== citySent) {
      citySent = s.city;
      const t0 = performance.now();
      const city = cityPayload(s.city);
      try {
        (city as unknown as { landmarks: unknown }).landmarks = landmarks(s.city.buildings3d as BuildingVolume[], city.source.origin, s.city.seed);
      } catch (e) { console.warn("godot: landmarks failed", e); }
      send({ t: "city", city });
      console.log(`godot: city sent in ${Math.round(performance.now() - t0)} ms`);
    }
    if (s.game && (!p || s.game !== p.game)) {
      const items = dynItems(s.game);
      const dk = JSON.stringify(items);
      if (dk !== dynKey) { dynKey = dk; send({ t: "dyn", items }); }
      const owned = Object.keys(s.game.holdings ?? {});
      const k = owned.join(",");
      if (k !== ownedKey) { ownedKey = k; send({ t: "owned", bbls: owned }); }
      // the light: this month's weather and snow, as the map's own sky reads it
      const v = cityVisualState(s.game);
      const sky = { t: "sky", month: ((Math.floor(s.game.month) % 12) + 12) % 12 + 1, weather: v.weather, precipitation: v.precipitation, overcast: v.overcast, snow: v.snowCover };
      const sk = JSON.stringify(sky);
      if (sk !== skyKey) { skyKey = sk; send(sky); }
    }
  };
  useStore.subscribe((s, p) => sync(s, p));
  useStore.subscribe((s, p) => lifeSync(s.game, p?.game, send));

  // Godot builds whatever town the game makes; the test run is Somewhere, city size, village, seed 12345.
  const begin = () => {
    const st = useStore.getState();
    if (st.phase === "playing" || st.phase === "generating") return;
    const q = new URLSearchParams(location.search);   // ?dev=metropolis&seed=7 for testing other towns
    void st.startRun("somewhere", q.get("size") ?? "city", q.get("dev") ?? "village", undefined, undefined, Number(q.get("seed") ?? 12345)).then(() => {
      sync(useStore.getState());
      send({ t: "ready" });
    });
  };
  // bootMenu runs first and may land on the menu; start the run once it settles.
  const unsub = useStore.subscribe((s) => { if (s.phase === "menu") { unsub(); begin(); } });
  setTimeout(begin, 1500);
}
