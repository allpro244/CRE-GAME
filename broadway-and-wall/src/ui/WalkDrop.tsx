import { useRef, useSyncExternalStore, type PointerEvent as RPointerEvent } from "react";
import { GODOT, godotWalk, liftWalker } from "@/godot/bridge";
import { useStore } from "@/state/store";
import { drop } from "@/godot/walkDrop";

/** The little person: standing in the map's bar, hanging by a hand from the pointer while they are carried. */
export function Walker({ hang = false }: { hang?: boolean }) {
  return (
    <svg className="walker" viewBox="0 0 24 34" aria-hidden="true">
      <circle cx="12" cy="6.5" r="4" />
      {hang
        ? <path d="M12 1.2 L14.6 1.2 L16.6 13 L15.2 21.5 L16.4 32 L13.4 32 L12 23.5 L9.4 32 L6.4 32 L8.6 21.5 L7.6 15.5 L5.2 21 L2.8 20 L6.4 12 Q7.4 11 9 11 L14.2 11 Z" />
        : <path d="M8.4 11.5 L15.6 11.5 Q17.4 11.5 17.8 13.2 L19.2 20.4 L16.9 20.9 L15.7 15.6 L15.7 32 L12.8 32 L12 22.6 L11.2 32 L8.3 32 L8.3 15.6 L7.1 20.9 L4.8 20.4 L6.2 13.2 Q6.6 11.5 8.4 11.5 Z" />}
    </svg>
  );
}

/** In the map's bar: pick them up and put them down where you want to stand. */
export function WalkerButton() {
  const on = useSyncExternalStore(drop.subscribe, () => drop.get().on);
  return (
    <button type="button" className={"map-controls-btn walker-btn" + (on ? " on" : "")} title="Drag onto a street"
      onPointerDown={(e: RPointerEvent) => { if (e.button === 0) { e.preventDefault(); liftWalker(e); } }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); liftWalker({ clientX: window.innerWidth / 2, clientY: window.innerHeight / 2 }, true); } }}>
      <span className="map-controls-ico"><Walker /></span>
      <span className="map-controls-label">Street view</span>
    </button>
  );
}

/** On a building or a lot: stand in front of it. */
/** Off the page and onto the pavement in front of it. */
export function walkTo(bbl: string): void {
  const s = useStore.getState();
  s.select(null);
  if (s.page !== "none") s.setPage("none");
  godotWalk.to(s.game?.merged?.[bbl] ?? bbl);
}
export function WalkHere({ bbl, className = "btn btn-sm" }: { bbl: string; className?: string }) {
  if (!GODOT) return null;
  return <button type="button" className={className} onClick={() => walkTo(bbl)}>Street view</button>;
}

/** The person on the pointer, with the name of the place under them. */
export default function WalkDrop() {
  const s = useSyncExternalStore(drop.subscribe, drop.get);
  const lean = useRef({ x: 0, a: 0 });
  if (!s.on) { lean.current = { x: 0, a: 0 }; return null; }
  // they swing a little behind the hand
  const l = lean.current;
  l.a = Math.max(-28, Math.min(28, l.a * 0.7 + (l.x ? (l.x - s.x) * 1.2 : 0)));
  l.x = s.x;
  return (
    <div className={"walk-drop" + (s.ok ? " ok" : s.ok === false ? " no" : "")} style={{ transform: `translate(${s.x}px, ${s.y}px)` }}>
      <div className="walk-drop-man" style={{ transform: `rotate(${l.a.toFixed(1)}deg)` }}><Walker hang /></div>
      {s.ok !== undefined && (s.label || !s.ok) && <div className="walk-drop-name">{s.ok ? s.label : "Cannot stand here"}</div>}
    </div>
  );
}
