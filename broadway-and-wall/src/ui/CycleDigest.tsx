import { useEffect, useMemo, useState } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { cycleDigest } from "@/iface/gen/cycleDigest";
import { useNativeReads } from "@/state/nativeReads";
import { Facts } from "@/ui/Facts";
import { Gloss } from "@/ui/Glossary";

const LS_KEY = "bw-digest-collapsed";

const CLS_LABEL: Record<string, string> = {
  office: "Office", retail: "Retail", multifamily: "Apartments", industrial: "Industrial", mixed: "Mixed use",
};
/** A change with its sign: "+0.3 pts". */
const signed = (n: number, d: number, unit: string) => `${n > 0 ? "+" : n < 0 ? "\u2212" : ""}${Math.abs(n).toFixed(d)} ${unit}`;

/**
 * Collapsible monthly cycle readout — phase, rates, caps, balloons.
 * Veterans can leave it collapsed; it remembers across sessions.
 */
export default function CycleDigest() {
  useNativeReads();
  const game = useStore((s) => s.game);
  const prevEcon = useStore((s) => s.prevForDigest);
  // FOLDED UNTIL ASKED. The phase and the rate are on the top bar now, so the
  // folded line is enough at a glance; the table is one click away and
  // the fold is remembered either way.
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(LS_KEY) !== "0"; } catch { return true; }
  });

  const dig = useMemo(() => {
    if (!game || game.gameOver) return null;
    return cycleDigest(game, prevEcon);
  }, [nativeReadsVersion(), game, prevEcon]);

  useEffect(() => {
    try { localStorage.setItem(LS_KEY, collapsed ? "1" : "0"); } catch { /* */ }
  }, [collapsed]);

  if (!dig || !game) return null;
  // a skip compares with the month it started from, not with last month
  const span = prevEcon && prevEcon.month < game.month ? `${game.month - prevEcon.month} mo` : "1 mo";

  return (
    <div className={"cycle-digest" + (collapsed ? " cycle-digest-collapsed" : "")}>
      <button
        type="button"
        className="cycle-digest-head"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
      >
        <span className="map-hud-kicker">Market</span>
        {/* The rate and its year-on-year move are on the top bar's Market
            readout; a second rate here, with a month-on-month move beside the
            bar's twelve-month one, read as two answers to one question. The
            folded line keeps what only this card knows: where the phase is
            heading, and the month's move for whoever opens it. */}
        <span className="cycle-digest-summary">Jobs: {dig.phase}{dig.rumored ? `, possibly ${dig.rumored} next` : ""}</span>
        <span className="cycle-digest-chev">{collapsed ? "Show" : "Hide"}</span>
      </button>
      {!collapsed && (
        <div className="cycle-digest-body">
          <table className="tb">
            <thead>
              <tr><th>Market</th><th className="n"><Gloss term="cap rate">Cap rate</Gloss></th><th className="n">{span}</th><th className="n">Vacancy</th><th className="n">{span}</th></tr>
            </thead>
            <tbody>
              {dig.caps.map((c) => {
                const v = dig.vac.find((x) => x.cls === c.cls);
                return (
                  <tr key={c.cls}>
                    <td>{CLS_LABEL[c.cls] ?? c.cls}</td>
                    <td className="n">{c.pct.toFixed(2)}%</td>
                    <td className="n">{c.dBp ? signed(c.dBp, 0, "bps") : ""}</td>
                    <td className="n">{v ? `${v.pct.toFixed(1)}%` : ""}</td>
                    <td className="n">{v?.dPp ? signed(v.dPp, 1, "pts") : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Facts rows={[
            [<Gloss key="r" term="base rate">Base rate</Gloss>, `${dig.ratePct.toFixed(2)}%${dig.dRateBp ? `, ${signed(dig.dRateBp, 0, "bps")} in ${span}` : ""}`],
            ["Your loans due within 12 mo", dig.balloons12],
            dig.floatingShare > 0 && ["Your floating rate debt", `${(dig.floatingShare * 100).toFixed(0)}%`],
            ["Buildings under construction", dig.underConstruction],
            game && ["Vacant lots", Math.max(0, game.totalLots - game.builtAtStart - Object.keys(game.built).length).toLocaleString()],
          ]} />
        </div>
      )}
    </div>
  );
}
