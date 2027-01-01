// WALK MODE, the page's half. The web view has the mouse and the keyboard, so it takes the cursor (the browser's
// pointer lock) and tells Godot how far the player looked and which keys are down. Godot (hero.gd) does the rest.
//   page -> Godot  {t:"walk",on}  {t:"look",x,y} (radians)  {t:"walkKeys",keys,here,desk}  {t:"walkHold",on}  {t:"walkUse"}  {t:"walkView"}  {t:"walkRide"}  {t:"walkReset"}
//   Godot -> page  {t:"walk",on}  {t:"open",bbl}  {t:"ride",ask,on,mph,pad}
import { useStore } from "@/state/store";

type Send = (m: object) => void;
let send: Send = () => {};

/** What the page shows of it (ui/WalkHud.tsx). `held`: the mouse looks around and there is no cursor. */
/** `map`: the big map is open. `desk`: that, or a page or a card, has the cursor and the keys. `ask`: what F does here ("Get in"). `driving`: the player is in a car. `pad`: and has the controller in hand, and whose. */
export interface WalkState { on: boolean; held: boolean; map: boolean; desk: boolean; ask: string; driving: boolean; pad: "" | "xbox" | "sony" }
let state: WalkState = { on: false, held: false, map: false, desk: false, ask: "", driving: false, pad: "" };
const subs = new Set<() => void>();
const put = (s: Partial<WalkState>) => {
  state = { ...state, ...s };
  subs.forEach((f) => f());
};
export const walk = {
  get: () => state,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};

// THE PLAYER'S OWN: how fast the view turns, and which way up is. Kept on this computer.
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const keep = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
export const LOOK_MIN = 0.25, LOOK_MAX = 3;
const speed = () => Math.min(LOOK_MAX, Math.max(LOOK_MIN, Number(read("bw:walk-look")) || 1));
let lookSpeed = speed();
let lookInvert = read("bw:walk-invert") === "on";
export const lookSettings = {
  speed: () => lookSpeed,
  invert: () => lookInvert,
  setSpeed: (v: number) => { lookSpeed = Math.min(LOOK_MAX, Math.max(LOOK_MIN, v)); keep("bw:walk-look", String(lookSpeed)); },
  setInvert: (v: boolean) => { lookInvert = v; keep("bw:walk-invert", v ? "on" : "off"); },
};
/** The keys are shown on the first visit only, and a car's in the first car. */
const SEEN = { walk: "bw:walk-keys-seen", drive: "bw:drive-keys-seen", pad: "bw:drive-pad-seen" };
export const keysSeen = (which: keyof typeof SEEN) => read(SEEN[which]) === "yes";
export const sawKeys = (which: keyof typeof SEEN) => keep(SEEN[which], "yes");

/** How fast the car goes. Apart from the rest, so that only the figure on the screen is drawn again as it changes. */
let mph = 0;
const gauges = new Set<() => void>();
export const gauge = {
  get: () => mph,
  subscribe: (f: () => void) => { gauges.add(f); return () => { gauges.delete(f); }; },
};
/** Godot says what the player can get into, or that they drive and how fast. */
export function setRide(m: { ask?: string; on?: boolean; mph?: number; pad?: WalkState["pad"] }) {
  if ((m.ask ?? "") !== state.ask || !!m.on !== state.driving || (m.pad ?? "") !== state.pad) put({ ask: m.ask ?? "", driving: !!m.on, pad: m.pad ?? "" });
  if (mph !== (m.mph ?? 0)) { mph = m.mph ?? 0; gauges.forEach((f) => f()); }
}

const RADIANS = 0.0022;   // a mouse count, at speed 1
const MOVES = /^(Key[WASD]|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Space|ShiftLeft|ShiftRight|ControlLeft|ControlRight)$/;

/** Something of the game's own is open over the city: the cursor belongs to it. */
export function deskOpen(): boolean {
  const s = useStore.getState();
  if (state.map) return true;
  if ((s.page !== "none" && !s.mapOnly) || s.selectedBBL || s.paletteOpen) return true;
  return Array.from(document.querySelectorAll(".modal-backdrop, .delivery-ceremony")).some((el) => el.getClientRects().length > 0);
}

let locked = false;          // the browser has the cursor for us
let wantLock = 0;            // the request being tried (0 none)
let freedAt = -1e9;          // when Escape last gave the cursor back
let byUs = false;            // we let go of it, not the player
let entering = false;        // walking has begun and the cursor is not ours yet
let edge: number | undefined;
let lastX = 0, lastY = 0;
const keys = new Set<string>();

const sendKeys = () => send({ t: "walkKeys", keys: [...keys], here: document.hasFocus(), desk: state.desk });
const dropKeys = () => { if (keys.size) keys.clear(); sendKeys(); };

function hold(on: boolean) {
  if (on === state.held) return;
  document.documentElement.classList.toggle("walk-held", on);
  if (!on) {
    window.clearInterval(edge);
    dropKeys();
  }
  put({ held: on });
  send({ t: "walkHold", on });
}

/** Take the cursor. A browser that will not lock it (no click yet, or Escape a moment ago) is asked again for a little
 *  while; until it does, the cursor is only hidden and the view turns with it, on and on at the window's edge. */
export function capture() {
  if (!state.on || !document.hasFocus()) return;
  entering = false;
  hold(true);
  if (locked) return;
  const mine = ++wantLock;
  const ask = (left: number) => {
    if (mine !== wantLock || !state.held || locked) return;
    const again = () => { if (left > 0) window.setTimeout(() => ask(left - 1), 250); };
    try {
      const p = document.documentElement.requestPointerLock({ unadjustedMovement: true } as never) as unknown as Promise<void> | undefined;
      p?.catch?.((e: DOMException) => {
        if (e.name !== "NotSupportedError") { again(); return; }
        const q = document.documentElement.requestPointerLock() as unknown as Promise<void> | undefined;
        q?.catch?.(again);
      });
    } catch { again(); }
  };
  ask(8);
  window.clearInterval(edge);
  edge = window.setInterval(() => {
    if (locked || !state.held) return;
    const x = lastX <= 1 ? -1 : lastX >= window.innerWidth - 2 ? 1 : 0;
    const y = lastY <= 1 ? -1 : lastY >= window.innerHeight - 2 ? 1 : 0;
    if (x || y) turn(x * 16, y * 10);
  }, 16);
}

/** Give the cursor back. */
export function release() {
  wantLock++;
  if (locked) { byUs = true; document.exitPointerLock(); }
  hold(false);
}

/** The big map: the cursor is the player's while it is open. */
export function showBigMap(on: boolean) {
  if (on === state.map || (on && !state.on)) return;
  put({ map: on });
  if (on) { release(); deskTakes(true); } else if (!deskOpen()) capture();
}

/** Something opened or shut over the street. A car does not drive on with a key that was down when a card opened, nor with a controller. */
function deskTakes(on: boolean) {
  const was = state.desk;
  if (on !== was) put({ desk: on });
  if (on && state.driving) dropKeys();
  else if (on !== was && state.on) sendKeys();
}

export function leaveWalk() { release(); send({ t: "walk", on: false }); }

function turn(dx: number, dy: number) {
  const k = RADIANS * lookSpeed;
  send({ t: "look", x: -dx * k, y: (lookInvert ? dy : -dy) * k });
}

/** Godot says whether the player is walking. */
export function setWalking(on: boolean) {
  if (on === state.on) return;
  put({ on, map: false });
  setRide({});
  dropKeys();
  entering = on;
  if (on) {
    const s = useStore.getState();
    if (deskOpen()) { s.select(null); if (s.page !== "none") s.setPage("none"); }
    capture();
  } else release();
}

/** The building the player looked at and asked for: the panel a click on the map opens, without the flight there. */
export function openLooked(bbl: string | null) {
  if (bbl) useStore.getState().select(bbl);
}

const typing = (t: EventTarget | null) => {
  const a = t as HTMLElement | null;
  return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable);
};

/** `overUi`: whether an element is a panel (bridge.ts), so a press on it is not a press on the city. */
export function startWalk(to: Send, overUi: (el: Element | null) => boolean) {
  send = to;
  const eat = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };

  document.addEventListener("pointerlockchange", () => {
    const was = locked;
    locked = !!document.pointerLockElement;
    if (was && !locked) {
      // Escape, or another window: the cursor is free until the city is clicked
      if (!byUs) { freedAt = performance.now(); hold(false); }
      byUs = false;
    }
    if (locked && !state.held) { byUs = true; document.exitPointerLock(); }   // (granted after it was given up)
  });
  // (a panel opened or shut: a card can open by itself when a month closes, so the page is looked at, not the click)
  let desk = false;
  window.setInterval(() => {
    if (!state.on) { desk = false; deskTakes(false); return; }
    const now = deskOpen();
    if (now === desk) return;
    desk = now;
    deskTakes(now);
    if (now) release(); else capture();
  }, 100);
  useStore.subscribe((s, p) => {
    if (state.held && (s.selectedBBL !== p.selectedBBL || s.page !== p.page) && deskOpen()) { desk = true; release(); deskTakes(true); }
  });

  window.addEventListener("pointermove", (e) => {
    lastX = e.clientX; lastY = e.clientY;
    if (!state.held) return;
    e.stopImmediatePropagation();
    // (Chrome on Windows now and then reports one move of half a screen that never happened)
    if (Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return;
    if (e.movementX || e.movementY) turn(e.movementX, e.movementY);
  }, { capture: true });
  window.addEventListener("pointerdown", (e) => {
    if (!state.on) return;
    if (state.held) {
      eat(e);
      send({ t: "walkSkip" });      // (the flight down, if they are still in it)
      if (!locked) capture();       // (this press may be the click the browser was waiting for)
      if (e.button === 2) { keys.add("MouseRight"); sendKeys(); }
      return;
    }
    if (overUi(document.elementFromPoint(e.clientX, e.clientY))) return;
    // a press on the city takes the cursor again, and shuts what was open over it
    eat(e);
    if (state.map) { showBigMap(false); return; }
    const s = useStore.getState();
    if (s.selectedBBL || s.page !== "none") { s.select(null); if (s.page !== "none") s.setPage("none"); }
    capture();
  }, { capture: true });
  window.addEventListener("pointerup", (e) => {
    if (e.button === 2 && keys.delete("MouseRight")) sendKeys();
    if (state.held) e.stopImmediatePropagation();
  }, { capture: true });
  for (const kind of ["click", "dblclick", "mousedown", "mouseup", "contextmenu"]) {
    window.addEventListener(kind, (e) => { if (state.held) eat(e); }, { capture: true });
  }

  window.addEventListener("wheel", (e) => {
    if (!state.held) return;
    e.stopImmediatePropagation();
    send({ t: "ptr", k: "wheel", x: 0.5, y: 0.5, dy: Math.sign(e.deltaY) });
  }, { capture: true, passive: true });

  window.addEventListener("keydown", (e) => {
    if (!state.on || typing(e.target)) return;
    if (e.code === "KeyM" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!state.map && !state.held && deskOpen()) return;      // (a panel is open: the letter is its own)
      eat(e);
      if (!e.repeat) showBigMap(!state.map);
      return;
    }
    if (e.key === "Escape") {
      if (state.map) { eat(e); freedAt = performance.now(); showBigMap(false); return; }
      if (state.held) { eat(e); freedAt = performance.now(); release(); return; }
      if (deskOpen()) return;                                   // the panel's own Escape shuts it
      eat(e);
      if (!e.repeat && performance.now() - freedAt > 300) leaveWalk();   // (not the press that freed the cursor)
      return;
    }
    if (e.metaKey || e.altKey) return;
    if (!state.held && deskOpen()) return;                      // the desk has the keys
    if (MOVES.test(e.code)) {
      eat(e);
      if (!keys.has(e.code)) { keys.add(e.code); sendKeys(); }
      return;
    }
    if (e.ctrlKey && !keys.has("ControlLeft") && !keys.has("ControlRight")) return;
    const act = { KeyE: "walkUse", KeyV: "walkView", KeyF: "walkRide", KeyR: "walkReset" }[e.code];
    if (act) { eat(e); if (!e.repeat) send({ t: act }); return; }
    // the clock's keys still work; the desks' letters would open a page by accident
    if (state.held && /^(Key[A-Z]|Digit[0-9])$/.test(e.code) && !/^Key[GYN]$/.test(e.code)) eat(e);
  }, { capture: true });
  window.addEventListener("keyup", (e) => { if (keys.delete(e.code)) sendKeys(); }, { capture: true });
  // no key stays down, and nothing keeps turning, once another window has the keyboard
  const away = () => { if (state.on) { release(); dropKeys(); } };
  window.addEventListener("blur", away);
  window.addEventListener("focus", () => {
    if (!state.on) return;
    sendKeys();
    if (entering && !deskOpen()) capture();      // (F2 pressed in Godot's own window)
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) away(); });
  document.addEventListener("focusin", (e) => { if (typing(e.target)) dropKeys(); });
}
