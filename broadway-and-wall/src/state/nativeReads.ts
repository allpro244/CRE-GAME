/**
 * THE SCREENS' READS ON THE NATIVE ENGINE, THE PAGE'S SIDE (TS_RETIRE_PLAN.md step 2b, reads; iface/runtime.ts
 * nativeReadsFill). With the flag on (`?native-reads=1`, localStorage `bw-native-reads` = "1") and the native engine
 * there, the page asks it for the reads the screens want each time the game's state changes (a month, an action)
 * and after a render that missed; a screen that calls `useNativeReads()` renders again when the answers land. Off,
 * or with no native engine, nothing here runs and every read answers in TypeScript as before.
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { withReadStatus, ifaceState, nativeReadsFill, nativeReadsFiller, nativeReadsOn, nativeReadsSubscribe, nativeReadsTown, nativeReadsVersion, nativeReadsWanted, readsMissed, type NativeLane } from "@/iface/runtime";
import { nativeHeld, nativeLaneTown } from "@/state/nativeMonth";
import { actionWaiting } from "@/state/nativeActions";
import { saveResuming } from "@/state/nativeLoad";
import { nativeEngine } from "@/godot/engineClient";
import { useStore } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";

const LANE: NativeLane = {
  town: (parcels, adjacency, cuts) => nativeLaneTown(parcels, adjacency, cuts, (c, a, b, n) => nativeEngine.call(c, a, b, n)),
  held: () => nativeHeld.get(),
  setHeld: (s) => nativeHeld.set(s),
  revision: () => nativeHeld.revision(),
};

let running: Promise<number> | null = null;
let again: GameState | null = null;
/** fills in a row that brought nothing though a screen is waiting (the state did not get across, the engine was away) */
let empty = 0;
/** A month is playing on lane 0 (state/simClient.ts, when no month was ready ahead). */
let monthOnLane = false;
/**
 * A MONTH ON LANE 0 HAS THE LANE TO ITSELF. A fill puts the state on screen back on the lane; sent between the month
 * and the reading of its state, it threw the month away and the date never moved (2x Play ran slower than 1x, and
 * Advance pressed right after a decision did nothing). A fill under way lands first; one asked for meanwhile waits.
 */
export async function holdReadsForMonth<T>(play: () => Promise<T>): Promise<T> {
  monthOnLane = true;
  try {
    while (running) await running;
    return await play();
  } finally {
    monthOnLane = false;
    // once the store holds the month's state: a fill for the month before it is then dropped, not played
    setTimeout(() => { const next = again; if (next && !running && !monthOnLane) { again = null; fill(next); } }, 0);
  }
}
// A Year/Skip owns lane 0 until its final snapshot. Drain a fill already in
// flight before starting, then answer new requests on the published state.
export function pendingNativeReads() { return running; }
/** One fill at a time; a fill asked for while one runs runs after it, on the latest state asked. */
function fill(s: GameState): void {
  if (running || monthOnLane) { again = s; return; }
  // an action, or a save being opened, has the lane: the two would keep putting their states back over each other's
  if (actionWaiting() || saveResuming()) { setTimeout(() => fill(s), 50); return; }
  const { parcels, adjacency, game } = useStore.getState();
  if (!parcels || game !== s || useStore.getState().advancing) return;
  running = nativeReadsFill(s, parcels, (adjacency ?? null) as Record<string, string[]> | null,
    (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read), LANE);
  void running.catch(() => 0).then((n) => {
    running = null;
    empty = n > 0 ? 0 : empty + 1;
    const next = again; again = null;
    if (next) fill(next);
    else later();
  });
}

/** A SCREEN THAT WAITS IS ANSWERED: whatever kept a fill from its reads, they are asked for once more a moment later. */
let due = 0;
function later(): void {
  if (due || !nativeReadsWanted() || empty > 20) return;
  due = window.setTimeout(() => {
    due = 0;
    const { game, advancing } = useStore.getState();
    if (!running && !monthOnLane && game && !advancing && nativeReadsWanted() && nativeEngine.ready()) fill(game);
    else if (!running) later();
  }, 200 + 50 * empty);
}

let started = false;
/** Start filling (the app calls this once): nothing happens unless the flag is on and the native engine is there. */
export function startNativeReads(): void {
  if (started || !nativeReadsOn()) return;
  started = true;
  const on = () => nativeEngine.ready();
  nativeReadsFiller((s) => { if (on()) fill(s); later(); });
  const town = (st: ReturnType<typeof useStore.getState>) => {
    if (st.parcels) nativeReadsTown(st.parcels, (st.adjacency ?? null) as Record<string, string[]> | null, () => useStore.getState().game?.cutOrder?.length ?? 0);
  };
  town(useStore.getState());
  // the state on screen: a read that takes no state (its arguments a lender, an econ, a record of the state's) is
  // read on it; without this every such read answered in TypeScript ("no state")
  ifaceState(useStore.getState().game);
  useStore.subscribe((st, prev) => {
    if (st.game !== prev.game) ifaceState(st.game);
    if (st.parcels !== prev.parcels || st.adjacency !== prev.adjacency) town(st);
    if (on() && st.game && (st.game !== prev.game || (prev.advancing && !st.advancing))) fill(st.game);
  });
}

/**
 * `read`, once the engine has answered all of it. A read is answered a moment after it is first asked: outside a screen,
 * which draws again, its first value is last month's or an empty one. The month's message was written from those and never
 * appeared. Undefined when `live` says the state asked about has left the screen first.
 */
export function settleReads<T>(read: () => T, live: () => boolean): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    let off = () => {}, over = false;
    const go = () => {
      if (over) return;
      try {
        const got = live() ? withReadStatus(read) : null;
        if (got?.pending) return;
        over = true;
        resolve(got?.value);
      } catch (e) { over = true; reject(e); }
      off();
    };
    const gone = useStore.subscribe(go), filled = nativeReadsSubscribe(go);
    off = () => { gone(); filled(); };
    go();
  });
}

/**
 * What a click works out from the engine, done once the engine has answered: `read` asked inside the click itself gives an
 * empty value the first time (a counter opened at $0, a goal due in month 0). Nothing happens if the game moves on first.
 */
export function readThen<T>(read: () => T, then: (v: T) => void): void {
  const at = useStore.getState().game;
  void settleReads(read, () => useStore.getState().game === at).then((v) => { if (v !== undefined) then(v); });
}

/** A screen that reads through the cache: renders again when a fill lands. Returns the cache's version (a memo key). */
export function useNativeReads(): number {
  const [v, bump] = useReducer((x: number) => x + 1, 0);
  const drawn = nativeReadsVersion();
  useEffect(() => {
    if (!nativeReadsOn()) return;
    const off = nativeReadsSubscribe(bump);
    // (a fill that landed between this screen's first drawing and now)
    if (nativeReadsVersion() !== drawn) bump();
    return off;
  }, []);    // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

/**
 * A CARD THAT OPENS BY ITSELF WAITS FOR ITS FIGURES. The card gives what it returns the name of what it is about and puts
 * the answer on its outer element as `data-waiting`: true until one drawing of the card, with everything in it, has asked
 * nothing the engine has not answered, and undefined from then on for as long as it is about the same thing. A waiting
 * card's buttons are not there to press: cards opened on "Sign, $0" and "Net proceeds $0", live, for about a second. For
 * its first half second it is not drawn either ("soon", hud.css): most cards are ready by then, and an empty white box
 * flashed over the town before each of them. Later than that ("late") it says Loading (index.css). The card calls
 * useNativeReads too, so an answer draws it again.
 */
const CARD_LATE_MS = 500;
export function useCardWait(): (about: string) => "soon" | "late" | undefined {
  const before = readsMissed(), about = useRef<string | null>(null), [done, setDone] = useState<string | null>(null);
  const [late, setLate] = useState<string | null>(null), clock = useRef<{ what: string; t: ReturnType<typeof setTimeout> } | null>(null);
  about.current = null;
  // (after every drawing: what is in the card has drawn, and asked, by now)
  useLayoutEffect(() => { if (about.current !== null && done !== about.current && readsMissed() === before) setDone(about.current); });
  useEffect(() => {
    const what = about.current;
    if (what === null || done === what || clock.current?.what === what) return;
    if (clock.current) clearTimeout(clock.current.t);
    clock.current = { what, t: setTimeout(() => setLate(what), CARD_LATE_MS) };
  });
  useEffect(() => () => { if (clock.current) clearTimeout(clock.current.t); clock.current = null; }, []);
  // a read the engine refuses is never answered: with nothing left on the way, the card opens as it is
  useEffect(() => {
    const t = setInterval(() => { if (about.current !== null && !nativeReadsWanted()) setDone(about.current); }, 1000);
    return () => clearInterval(t);
  }, []);
  return (what) => { about.current = what; return done === what ? undefined : late === what ? "late" : "soon"; };
}
