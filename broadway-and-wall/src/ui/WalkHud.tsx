import { useEffect, useState, useSyncExternalStore } from "react";
import { keysSeen, sawKeys, walk } from "@/godot/walk";

/** What walk mode puts on the screen: a dot in the middle, the line to get into a car, and on the first visit the keys,
 *  which fade by themselves. In a car: its own keys, the first time. */
const KEYS: readonly [string, string][] = [
  ["W A S D", "Move"], ["Shift", "Run"], ["Space", "Jump"], ["Right mouse", "Swing"], ["V", "View"], ["E", "Open building"], ["M", "Map"], ["Esc", "Leave"],
];
const CAR_KEYS: readonly [string, string][] = [
  ["W", "Gas"], ["S", "Brake"], ["A D", "Steer"], ["Space", "Handbrake"], ["V", "View"], ["R", "Reset car"], ["F", "Get out"],
];
const PAD_KEYS: readonly [string, string][] = [
  ["Right trigger", "Gas"], ["Left trigger", "Brake"], ["Left stick", "Steer"], ["A", "Handbrake"], ["X", "View"], ["D-pad up", "Reset car"], ["Y", "Get out"],
];
const SONY: Record<string, string> = { A: "Cross", X: "Square", Y: "Triangle" };
const SHOWN = { walk: KEYS, drive: CAR_KEYS, pad: PAD_KEYS };
const SHOWN_MS = 9000;

export default function WalkHud() {
  const { on, held, desk, ask, driving, pad } = useSyncExternalStore(walk.subscribe, walk.get);
  if (!on) return null;
  const of = !driving ? "walk" : pad ? "pad" : "drive";
  return (
    <>
      {held && !driving && <div className="walk-dot" aria-hidden="true" />}
      {ask && !desk && <div className="walk-ask"><kbd>{pad === "sony" ? SONY.Y : pad ? "Y" : "F"}</kbd>{ask}</div>}
      <WalkKeys key={of} of={of} sony={pad === "sony"} />
    </>
  );
}

function WalkKeys({ of, sony }: { of: keyof typeof SHOWN; sony: boolean }) {
  const [show, setShow] = useState(() => !keysSeen(of));
  useEffect(() => {
    if (!show) return;
    sawKeys(of);
    const t = setTimeout(() => setShow(false), SHOWN_MS);
    return () => clearTimeout(t);
  }, [show, of]);
  if (!show) return null;
  return (
    <div className="walk-keys" role="note" aria-label="Keys" style={{ animationDuration: `${SHOWN_MS}ms` }}>
      {SHOWN[of].map(([k, v]) => <span key={k}><kbd>{(sony && of === "pad" && SONY[k]) || k}</kbd>{v}</span>)}
    </div>
  );
}
