import { useEffect } from "react";
import { openingSave, useStore } from "@/state/store";
import { newLook, onLook } from "@/ui/look";
import { GODOT, besideNow, onBeside, sendSound } from "@/godot/bridge";
import type { GameState } from "@/shared/engineTypes";

/**
 * THE DESK HAS A VOICE — quietly. Every sound here is synthesised on the spot
 * (no files ship), plays only on a moment the player earned or needs to hear
 * (a milestone, a delivery, a sale, a year closing, an error), and never on
 * the month tick itself. Off in Settings; the preference lives in
 * localStorage, not the save. That is the look before; the new look's sounds
 * are recordings, and are below.
 */
const KEY = "bw:sound";
export function soundOn(): boolean {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return false; }
}
export function setSoundOn(v: boolean) {
  try { localStorage.setItem(KEY, v ? "on" : "off"); } catch { /* private mode */ }
  tellGodot();
}

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) { try { ctx = new AC(); } catch { return null; } }
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

/** One soft bell partial: sine with a quick attack and an exponential tail. */
function note(a: AudioContext, freq: number, at: number, dur: number, gain: number, type: OscillatorType = "sine") {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, a.currentTime + at);
  g.gain.setValueAtTime(0.0001, a.currentTime + at);
  g.gain.exponentialRampToValueAtTime(gain, a.currentTime + at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + dur);
  o.connect(g).connect(a.destination);
  o.start(a.currentTime + at);
  o.stop(a.currentTime + at + dur + 0.05);
}

export type Cue = "milestone" | "delivery" | "sale" | "year" | "error" | "pause";
const VOL = 0.06;
export function play(cue: Cue) {
  if (!soundOn()) return;
  const a = audio();
  if (!a) return;
  switch (cue) {
    case "milestone": // a rising major arpeggio
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(a, f, i * 0.09, 0.9, VOL));
      break;
    case "delivery": // a two-bell ring with an octave shimmer
      note(a, 392, 0, 1.6, VOL * 1.1); note(a, 784, 0.01, 1.2, VOL * 0.4);
      note(a, 523.25, 0.22, 1.6, VOL); note(a, 1046.5, 0.23, 1.0, VOL * 0.35);
      break;
    case "sale": // the till: two bright pings
      note(a, 1318.5, 0, 0.35, VOL * 0.9, "triangle"); note(a, 1760, 0.11, 0.6, VOL * 0.9, "triangle");
      break;
    case "year": // a soft settled chord
      [261.63, 329.63, 392].forEach((f) => note(a, f, 0, 1.4, VOL * 0.55));
      break;
    case "pause":
      note(a, 440, 0, 0.25, VOL * 0.6); note(a, 330, 0.12, 0.35, VOL * 0.6);
      break;
    case "error":
      note(a, 164.8, 0, 0.3, VOL * 0.9, "triangle");
      break;
  }
}

/* ---------- the new look: real sounds, a town and music, played by Godot (godot/sound.gd, docs/studio-look/SOUND_PLAN.md) ---------- */

export type Short = "signed" | "left" | "needs" | "sale" | "loss" | "opened" | "front" | "milestone" | "year" | "taken" | "shock" | "over" | "error";
/** A month brings one sound, the one that matters most. */
const RANK: Record<Short, number> = { over: 10, taken: 9, shock: 8, front: 7, opened: 6, milestone: 6, loss: 5, sale: 5, signed: 4, left: 3, needs: 2, year: 1, error: 0 };
/** The page alone in a browser, for testing: the nearest of the sounds above. */
const ALONE: Partial<Record<Short, Cue>> = { front: "delivery", opened: "delivery", milestone: "milestone", sale: "sale", year: "year", needs: "pause", error: "error" };
const ring = (id: Short) => { if (GODOT) sendSound({ t: "cue", id }); else if (ALONE[id]) play(ALONE[id]); };
/** Buildings that opened this month, and whose card has not rung yet. */
const fresh = new Set<string>();
let due: Short | null = null, landedAt = -9e9, errorAt = -9e9, last = { at: -9e9, rank: 0 };
export function cue(id: Short) {
  if (!newLook() || !soundOn()) return;
  const now = performance.now();
  if (id === "error") { if (now - errorAt > 400) { errorAt = now; ring(id); } return; }
  // (the card of a building that opened speaks for its month, and comes once the town shows it)
  if (fresh.size && id !== "opened" && RANK[id] < RANK.front) return;
  if (now - last.at < 2000 && RANK[id] <= last.rank) return;
  if (due) { if (RANK[id] > RANK[due]) due = id; return; }
  due = id;
  // (what a month brought is told over a few frames: the first to speak waits for the rest)
  setTimeout(() => { last = { at: performance.now(), rank: RANK[due!] }; ring(due!); due = null; }, now - landedAt < 1500 ? 350 : 40);
}

/** The card of a building that opened: once, and not for one a save opens with, nor after photo mode. */
export function openedCue(id: "front" | "opened", bbl: string) {
  const first = fresh.delete(bbl);
  if (first) cue(id);
}

/** How loud, 0 to 100. Kept per viewer, as the switch is. */
export interface Levels { all: number; music: number; city: number; notices: number; behind: boolean }
const LEVELS = "bw:sound-levels", FIRST: Levels = { all: 80, music: 60, city: 70, notices: 70, behind: false };
export function soundLevels(): Levels {
  try { return { ...FIRST, ...(JSON.parse(localStorage.getItem(LEVELS) ?? "{}") as Partial<Levels>) }; } catch { return FIRST; }
}
export function setSoundLevels(l: Levels) {
  try { localStorage.setItem(LEVELS, JSON.stringify(l)); } catch { /* private mode */ }
  tellGodot();
}
let told = "", pageFront = true;
/** What the town should sound like just now. Said again only when it changed. */
function tellGodot() {
  if (!GODOT) return;
  const s = useStore.getState(), phase = s.game?.econ.phase;
  const now = {
    on: newLook() && soundOn(), ...soundLevels(), front: pageFront,
    scene: s.phase === "playing" ? "play" : s.phase === "menu" ? "title" : "",
    mood: phase === "expansion" || phase === "peak" ? "good" : phase === "recession" || phase === "depression" ? "hard" : "even",
    hush: s.phase === "playing" && s.page !== "none" && !besideNow(),
  };
  const words = JSON.stringify(now);
  if (words !== told) { told = words; sendSound({ t: "sound", ...now }); }
}

type Said = ReturnType<typeof useStore.getState>;
/** The same game, a little later: not another one, nor one opened again. */
const onward = (a: GameState | null, b: GameState | null): b is GameState => !!a && !!b && a !== b && a.seed === b.seed && b.month >= a.month;
function hear(s: Said, p: Said) {
  const was = p.game, g = s.game;
  if (!openingSave() && onward(was, g)) {
    if (g.month > was!.month) {
      landedAt = performance.now();
      fresh.clear();
      // (the month is down and a card asks for an answer)
      setTimeout(() => { if ([...document.querySelectorAll(".app > :is(.modal-layer-decision, .modal-layer-default)")].some((e) => e.getClientRects().length)) cue("needs"); }, 300);
    }
    if (g.gameOver && !was!.gameOver) cue("over");
    if (g.alerts !== was!.alerts) for (const a of g.alerts ?? []) {
      if (was!.alerts?.some((b) => b.id === a.id)) continue;
      if (a.kind === "swan") cue(a.tone === "bad" ? "shock" : "year");
      if (a.kind === "delivered" && a.bbl && !s.alertsOff && !s.mutedAlerts.includes("delivered")) fresh.add(a.bbl);
    }
    if (g.holdings !== was!.holdings && Object.keys(g.holdings).some((b) => !was!.holdings[b])) cue("signed");
    const aim = was!.goal, now = g.goal;
    if (aim && now && aim.setM === now.setM && aim.doneM === undefined && aim.failedM === undefined) {
      if (now.doneM !== undefined) cue("milestone"); else if (now.failedM !== undefined) cue("left");
    }
  }
  if (s.milestoneFlash && s.milestoneFlash !== p.milestoneFlash) cue("milestone");
  if (s.moneyCards !== p.moneyCards && s.moneyCards.some((c) => c.kind === "taken" && !p.moneyCards.some((x) => x.key === c.key))) cue("taken");
  if (s.exitCards.length > p.exitCards.length) {
    const sold = g?.exits[s.exitCards.at(-1)!.i];
    cue(sold?.forced ? "taken" : sold && sold.gain < 0 ? "loss" : "sale");
  }
  if (!s.yearReviewOpen && s.yearReviewY !== null && s.yearReviewY !== p.yearReviewY) cue("year");
  if (p.autoplay && !s.autoplay && s.toast !== p.toast && s.toast?.text.startsWith("Paused")) cue("needs");
  if (s.toast && s.toast !== p.toast && s.toast.kind === "err") cue("error");
}

/** Listens to the store and rings on the moments above. Renders nothing. */
export default function Sounds() {
  useEffect(() => {
    pageFront = document.hasFocus();
    tellGodot();
    let soon: ReturnType<typeof setTimeout> | undefined;
    const later = () => { clearTimeout(soon); soon = setTimeout(tellGodot, 60); };     // (a page finds its place first)
    const offs = [onLook(tellGodot), onBeside(later), useStore.subscribe((s, p) => {
      if (s.phase !== p.phase || s.page !== p.page || s.selectedBBL !== p.selectedBBL || s.game?.econ.phase !== p.game?.econ.phase) later();
      if (newLook() && s.phase === "playing" && p.phase === "playing") hear(s, p);
    })];
    // the web view is a window of its own inside the game's: with the keyboard here Godot takes its own for left
    const front = (e: Event) => { const now = e.type !== "blur"; if (now !== pageFront) { pageFront = now; tellGodot(); } };
    // (the window's own focus and blur: caught on the way down, every button's would count as well)
    const on = [["focus", false], ["blur", false], ["pointerdown", true], ["keydown", true]] as const;
    on.forEach(([t, down]) => window.addEventListener(t, front, down));
    return () => { clearTimeout(soon); offs.forEach((f) => f()); on.forEach(([t, down]) => window.removeEventListener(t, front, down)); };
  }, []);
  useEffect(() => useStore.subscribe((s, p) => {
    if (newLook() || s.phase !== "playing" || p.phase !== "playing") return;
    if (s.milestoneFlash && s.milestoneFlash !== p.milestoneFlash) play("milestone");
    else if (s.deliveryCeremony && s.deliveryCeremony !== p.deliveryCeremony && !s.deliveryCeremony.rival) play("delivery");
    else if (s.exitCards.length > p.exitCards.length) play("sale");
    else if (!s.yearReviewOpen && s.yearReviewY !== null && s.yearReviewY !== p.yearReviewY) play("year");
    else if (p.autoplay && !s.autoplay && s.toast?.text.startsWith("Paused")) play("pause");
    else if (s.toast && s.toast !== p.toast && s.toast.kind === "err") play("error");
  }), []);
  return null;
}
