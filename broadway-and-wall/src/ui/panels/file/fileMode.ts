/**
 * WHICH PROPERTY FILE OPENS. The classic file is the default; the new one is
 * an experiment (owner, 2026-12-02) behind this switch. A view preference, not
 * a fact about the campaign, so it is kept per browser and never in the save.
 *
 * `?file=new` (or `?file=classic`) in the address sets it for this tab; the
 * button on the file sets it for this browser, which is the way in inside
 * Unreal, where the address is fixed.
 */
import { create } from "zustand";

export type FileMode = "classic" | "new";

function initial(): FileMode {
  try {
    const q = new URLSearchParams(location.search).get("file") ?? sessionStorage.getItem("bw:file");
    if (q === "new" || q === "classic") { sessionStorage.setItem("bw:file", q); return q; }
  } catch { /* no location */ }
  try { return localStorage.getItem("bw:file") === "new" ? "new" : "classic"; } catch { return "classic"; }
}

export const useFileMode = create<{ mode: FileMode; setMode: (m: FileMode) => void }>((set) => ({
  mode: initial(),
  setMode: (mode) => {
    try { localStorage.setItem("bw:file", mode); sessionStorage.setItem("bw:file", mode); } catch { /* storage blocked */ }
    set({ mode });
  },
}));
