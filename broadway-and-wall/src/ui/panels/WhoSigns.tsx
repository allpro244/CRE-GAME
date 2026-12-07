/**
 * WHO SIGNS AT THIS BUILDING — the one control (owner, 2026-12-07: "confused
 * on how to see what is signing leases vs what not").
 *
 * Three switches used to decide it, on three screens: the building's
 * auto-lease, the firm's agent, and "I sign here". This shows the answer the
 * engine acts on (leasing.ts whoSigns) and sets it with one choice.
 */
import type { ParcelRecord } from "@/data/types";
import type { GameState, Holding } from "@/engine/types";
import { whoSigns } from "@/engine/leasing";
import { useStore } from "@/state/store";
import "@/ui/cleanup-leasing.css";

export function SignerChip({ game, rec, h, bare }: { game: GameState; rec: ParcelRecord; h: Holding; bare?: boolean }) {
  const w = whoSigns(game, rec, h);
  return <span className={`signer-chip signer-${w.who}`} title={w.why}>{bare ? "" : "Signs: "}{w.label}</span>;
}

export function WhoSignsControl({ game, rec, h, small }: { game: GameState; rec: ParcelRecord; h: Holding; small?: boolean }) {
  const w = whoSigns(game, rec, h);
  if (w.who === "lessee" || w.who === "market") return <div className="dim">{w.why}</div>;
  const set = (who: "you" | "auto" | "agent") => useStore.getState().setSigner(h.bbl, who);
  const opt = (who: "you" | "auto" | "agent", label: string, title: string, disabled = false) => (
    <button type="button" className={"btn btn-sm" + (w.who === who ? " btn-on" : "")} aria-pressed={w.who === who}
      disabled={disabled} title={title} onClick={() => set(who)}>{label}</button>
  );
  return (
    <div className="who-signs">
      <span className="seg" role="group" aria-label="Who signs leases here">
        {opt("you", "Me", "Every letter here comes to your desk.")}
        {opt("auto", "Auto-lease", "The building answers its own letters at its rent setting and the firm's concession limit. Major leases still come to you.")}
        {opt("agent", "Agent", game.agent
          ? "The firm's leasing agent signs here, at 6%."
          : "No agent hired. Hire one on the Leasing page (Policy → Who signs → Leasing agent).", !game.agent)}
      </span>
      {!small && <div className="dim who-signs-why">{w.why}</div>}
    </div>
  );
}
