import { useEffect, useMemo, useState } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { cycleDigest } from "@/iface/gen/cycleDigest";
import { availability } from "@/iface/gen/space";
import type { BuiltClass } from "@/shared/engineTypes";
import { useNativeReads } from "@/state/nativeReads";

const LS_KEY = "bw-digest-collapsed";

const CLS_LABEL: Record<string, string> = {
  office: "Office", retail: "Retail", multifamily: "Apartments", industrial: "Industrial", mixed: "Mixed-use",
};
/** A real minus, and a plus, on a change. */
const signed = (n: number, d: number) => (n > 0 ? "+" : n < 0 ? "\u2212" : "") + Math.abs(n).toFixed(d);
/** Basis points as percentage points, no sign: 12 is "0.12". */
const pts = (bp: number) => (Math.abs(bp) / 100).toFixed(2);

/**
 * Collapsible monthly cycle readout — phase, rates, caps, balloons.
 * Veterans can leave it collapsed; it remembers across sessions.
 */
export default function CycleDigest() {
  useNativeReads();
  const game = useStore((s) => s.game);
  const prevEcon = useStore((s) => s.prevForDigest);
  // FOLDED UNTIL ASKED. The phase and the rate are on the top bar now, so the
  // folded line is enough at a glance; the class table is one click away and
  // the fold is remembered either way.
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(LS_KEY) !== "0"; } catch { return true; }
  });

  const dig = useMemo(() => {
    if (!game || game.gameOver) return null;
    const d = cycleDigest(game, prevEcon);
    // the Markets page's Vacant column: space tenants are subletting counts, or the two pages give two vacancies
    const then = prevEcon ? game.econ.history?.find((h) => h.q === prevEcon.month)?.avail : undefined;
    return {
      ...d,
      vac: d.vac.map((v) => {
        const k = v.cls as BuiltClass, now = availability(game.econ, k), was = then?.[k];
        return { cls: v.cls, pct: now * 100, empty: v.pct, dPp: was === undefined ? null : Math.round((now - was) * 1000) / 10 };
      }),
    };
  }, [nativeReadsVersion(), game, prevEcon]);

  useEffect(() => {
    try { localStorage.setItem(LS_KEY, collapsed ? "1" : "0"); } catch { /* */ }
  }, [collapsed]);

  if (!dig) return null;

  const rateBit = dig.dRateBp === null ? ""
    : dig.dRateBp === 0 ? ", unchanged"
    : `, ${dig.dRateBp > 0 ? "up" : "down"} ${pts(dig.dRateBp)} pts`;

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
        <span className="cycle-digest-summary" title={`Base rate ${dig.ratePct.toFixed(2)}%${rateBit ? `${rateBit} since last month` : ""}.${dig.rumored ? ` The talk in town is that ${dig.rumored} comes next.` : ""}`}>
          {[dig.phase + (dig.rumored ? `, maybe ${dig.rumored} next` : ""), "cap rates and vacancy"].filter(Boolean).join(" · ")}
        </span>
        <span className="cycle-digest-chev">{collapsed ? "▸" : "▾"}</span>
      </button>
      {!collapsed && (
        <div className="cycle-digest-body">
          {/* A four-row table, not two run-on lines of "off 7.74% (-102bp) · ret
              7.04%…" — class names spelled out, one column per measure. */}
          <table className="cycle-digest-table">
            <thead>
              <tr><th /><th>Cap rate</th><th>Vacancy</th></tr>
            </thead>
            <tbody>
              {dig.caps.map((c) => {
                const v = dig.vac.find((x) => x.cls === c.cls);
                return (
                  <tr key={c.cls}>
                    <td>{CLS_LABEL[c.cls] ?? c.cls}</td>
                    <td className="mono">
                      {c.pct.toFixed(2)}%
                      {c.dBp ? <span className={"cycle-d" + (c.dBp > 0 ? " up" : " down")}> {signed(c.dBp / 100, 2)} pts</span> : null}
                    </td>
                    <td className="mono" title={v ? `Space to let as a share of all space.${v.pct - v.empty >= 0.05 ? ` ${v.empty.toFixed(1)}% stands empty; tenants are subletting the rest.` : ""}` : undefined}>
                      {v ? `${v.pct.toFixed(1)}%` : "—"}
                      {v && v.dPp != null && v.dPp !== 0 ? <span className={"cycle-d" + (v.dPp > 0 ? " up" : " down")}> {signed(v.dPp, 1)} pts</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="hint">
            {dig.balloons12} of your loans due within 12 months
            {dig.floatingShare > 0 ? ` · ${(dig.floatingShare * 100).toFixed(0)}% of your loans at a floating rate` : ""}
            {" · "}{dig.underConstruction} building{dig.underConstruction === 1 ? "" : "s"} going up in the city
            {game ? ` · ${Math.max(0, game.totalLots - game.builtAtStart - Object.keys(game.built).length)} vacant lots` : ""}
          </div>
        </div>
      )}
    </div>
  );
}
