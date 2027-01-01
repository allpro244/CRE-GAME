import { useSyncExternalStore } from "react";

/**
 * THE LOOK: "new" (Late Edition, docs/studio-look/DIRECTIONS.md) or "before". Kept per viewer like light and dark
 * (theme.ts), never in a save. The new one is `data-look="new"` on <html>, and every rule of it is in ui/system/late.css
 * under that mark: with "before" there is no mark, so the page is drawn as it was (test/look-switch.mjs).
 */
export type LookPref = "new" | "before";
const KEY = "bw:look";
const heard = new Set<() => void>();

export function lookPref(): LookPref {
  try { if (localStorage.getItem(KEY) === "before") return "before"; } catch { /* storage blocked */ }
  return "new";
}

export function applyLook(p: LookPref = lookPref()): void {
  const root = document.documentElement;
  if (p === "new") root.setAttribute("data-look", "new");
  else root.removeAttribute("data-look");
  heard.forEach((f) => f());
}

export function setLookPref(p: LookPref): void {
  try { localStorage.setItem(KEY, p); } catch { /* storage blocked */ }
  applyLook(p);
}

/** What stands on the page now, for the few places where the two looks draw something different. */
export const newLook = () => document.documentElement.getAttribute("data-look") === "new";
export const onLook = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const useNewLook = () => useSyncExternalStore(onLook, newLook);
