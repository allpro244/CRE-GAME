import { useEffect, useState, useSyncExternalStore } from "react";
import { keysSeen, sawKeys, walk } from "@/godot/walk";

/** What walk mode puts on the screen: a dot in the middle, and on the first visit its keys, which fade by themselves. */
const KEYS: readonly [string, string][] = [
  ["W A S D", "Move"], ["Shift", "Run"], ["Space", "Jump"], ["Right mouse", "Swing"], ["V", "View"], ["E", "Open building"], ["M", "Map"], ["Esc", "Leave"],
];
const SHOWN_MS = 9000;

export default function WalkHud() {
  const { on, held } = useSyncExternalStore(walk.subscribe, walk.get);
  if (!on) return null;
  return (
    <>
      {held && <div className="walk-dot" aria-hidden="true" />}
      <WalkKeys />
    </>
  );
}

function WalkKeys() {
  const [show, setShow] = useState(() => !keysSeen());
  useEffect(() => {
    if (!show) return;
    sawKeys();
    const t = setTimeout(() => setShow(false), SHOWN_MS);
    return () => clearTimeout(t);
  }, [show]);
  if (!show) return null;
  return (
    <div className="walk-keys" role="note" aria-label="Keys" style={{ animationDuration: `${SHOWN_MS}ms` }}>
      {KEYS.map(([k, v]) => <span key={k}><kbd>{k}</kbd>{v}</span>)}
    </div>
  );
}
