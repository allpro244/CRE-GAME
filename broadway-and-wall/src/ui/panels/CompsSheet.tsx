import { useState } from "react";
import { useStore } from "@/state/store";
import { CLASS_LABEL } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { firmShort } from "@/iface/gen/firm";
import { resolveRec } from "@/iface/gen/value";
import { LineChart } from "@/ui/Chart";
import { compFlows, compStats } from "@/iface/gen/comps";
import { usd } from "@/ui/format";
import { useNativeReads } from "@/state/nativeReads";

/**
 * WHAT HAS ACTUALLY TRADED.
 *
 * Everything else on this page is the engine telling you what it thinks. This
 * is the only panel in the game built entirely out of things that happened:
 * closed sales, the price paid, the cap rate that price implies, and the names
 * on both sides. Forming a view out of prints rather than out of a stat block
 * is most of the job, and there was no way to do it.
 */
export function CompsSheet() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const select = useStore((s) => s.select);
  const setPage = useStore((s) => s.setPage);
  const [win, setWin] = useState(60);
  const comps = game.comps ?? [];
  /**
   * THE VINTAGE OF THE BUILDING THAT TRADED — or nothing.
   *
   * A comp is a price at a DATE, and the parcel table only knows what stands
   * on the lot now. So the year is printed only where the two cannot disagree:
   * the standing building must have been standing when the deed moved. A lot
   * redeveloped since resolves to a later year and a razed one to none, and
   * both print nothing rather than dressing a decade-old sale in today's
   * tower — the same appraisal-date error `mark` exists to avoid. Dirt has no
   * year at all. `resolveRec` is what every other surface reads, so a
   * delivered building shows its completion year here too.
   */
  const vintage = (c: { bbl: string; sf: number; m: number }) => {
    if (c.sf <= 0) return "";
    const y = resolveRec(parcels, game, c.bbl)?.yearBuilt ?? 0;
    return y > 0 && y <= START_YEAR + Math.floor(c.m / 12) ? `built ${y}` : "";
  };
  if (comps.length < 3) {
    return (
      <>
        <div className="page-section">Comparable sales</div>
        <div className="hint">Too few buildings have been sold so far. The list starts after three sales.</div>
      </>
    );
  }
  const recent = [...comps].reverse().filter((c) => c.m >= game.month - win).slice(0, 40);
  const flows = compFlows(game, win).slice(0, 8);
  return (
    <>
      <div className="page-section">
        Comparable sales · {recent.length === 40 ? "latest 40" : recent.length} in the last {win / 12} years
      </div>
      <div className="hint">
        Prices buyers paid, not appraisals. The cap rate is a year's income (NOI) divided by that price. When cap rates fall
        for a type of building, buyers are paying more for the same income, and yours are worth more too.
      </div>
      <div className="btn-row" style={{ marginBottom: 8 }}>
        {[36, 60, 120, 300].map((w) => (
          <button key={w} className={"btn-mini" + (win === w ? " on" : "")} onClick={() => setWin(w)}>
            {w / 12} years
          </button>
        ))}
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Type</th><th className="num">Sales</th><th className="num" title="The middle sale: half were higher, half lower">Middle cap rate</th>
            <th className="num" title="The middle sale: half were higher, half lower">Middle $/sf</th><th className="num" title="Total paid">Total</th>
            <th className="num" title="Share of sales by owners under pressure, or by a bank">Forced sales</th>
          </tr>
        </thead>
        <tbody>
          {(["office", "retail", "multifamily", "industrial", "land"] as const).map((k) => {
            const st = compStats(game, k, win);
            return (
              <tr key={k}>
                <td>{CLASS_LABEL[k]}</td>
                {st ? (
                  <>
                    <td className="num">{st.n}</td>
                    <td className="num">{k === "land" ? "—" : `${st.medCap.toFixed(2)}%`}</td>
                    <td className="num">${st.medPsf.toFixed(0)}{k === "land" ? " of lot" : ""}</td>
                    <td className="num">{usd(st.volume)}</td>
                    <td className={"num" + (st.distressShare > 0.3 ? " neg" : "")}>{(st.distressShare * 100).toFixed(0)}%</td>
                  </>
                ) : (
                  <td colSpan={5} className="dim">too few sales to say</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* THE TAPE'S YARDSTICK. The table above says where the median print
          cleared; this says where the market's own asking yields have been for
          twenty years, class by class — a print is only rich or cheap AGAINST
          this line, and until now holding the line in your head meant flipping
          back to the Economy page between rows. */}
      {(() => {
        const hist = (game.econ.history ?? []).slice(-240);
        if (hist.length < 2) return null;
        const KL = ["office", "retail", "multifamily", "industrial"] as const;
        const C: Record<(typeof KL)[number], string> = { office: "#3d6f9e", retail: "#a8562e", multifamily: "#4a7d5a", industrial: "#7a6a45" };
        return (
          <>
            <div className="page-section" style={{ marginTop: 14 }}>Market cap rates by type</div>
            <LineChart height={132}
              series={KL.map((k) => ({ label: CLASS_LABEL[k], color: C[k], pts: hist.map((h) => h.cap?.[k] ?? game.econ.capRate[k]) }))}
              yFmt={(v) => `${v.toFixed(1)}%`}
              xLabels={[monthLabel(hist[0].q), monthLabel(hist[hist.length - 1].q)]}
              xAt={(i) => monthLabel(hist[i]?.q ?? 0)}
            />
            <div className="hint">
              A sale with a cap rate well above its line bought problems or a bargain. Below the line, the buyer paid a high price.
            </div>
          </>
        );
      })()}

      {/* WHO IS DOING WHAT. A shop that has bought nine buildings in eighteen
          months is levering into the top, and you can watch them do it. */}
      {flows.length > 0 && (
        <>
          <div className="page-section" style={{ marginTop: 14 }}>Who has been active</div>
          <table className="tbl">
            <thead>
              <tr><th>Firm</th><th className="num">Bought</th><th className="num">Sold</th><th className="num" title="Bought less sold">Net</th><th>What it means</th></tr>
            </thead>
            <tbody>
              {flows.map((f) => (
                <tr key={f.name} className={f.name === firmShort(game) ? "row-me" : ""}>
                  <td>{f.name}</td>
                  <td className="num">{f.boughtN ? `${f.boughtN} · ${usd(f.bought)}` : "—"}</td>
                  <td className="num">{f.soldN ? `${f.soldN} · ${usd(f.sold)}` : "—"}</td>
                  <td className={"num" + (f.net < 0 ? " neg" : "")}>{f.net >= 0 ? "+" : "−"}{usd(Math.abs(f.net))}</td>
                  <td className="dim">
                    {f.boughtN >= 4 && f.net > 0 ? "Buying a lot. Expect it to bid against you."
                      : f.soldN >= 3 && f.net < 0 ? "Selling a lot. Ask why before you buy from it."
                      : f.net > 0 ? "Buying more than it sells" : f.net < 0 ? "Selling more than it buys" : "Even"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div className="page-section" style={{ marginTop: 14 }}>Recent sales</div>
      <div>
        <table className="tbl">
          <thead>
            <tr>
              <th>Property</th>
              <th className="num">Price</th>
              <th>Buyer and seller</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((c, i) => (
              <tr key={c.bbl + c.m + i} className={c.distress ? "dim" : ""}
                style={{ cursor: "pointer" }}
                onClick={() => { setPage("none"); select(c.bbl); }}>
                <td>
                  <div>{c.address}{c.distress ? " · forced sale" : ""}</div>
                  <div className="dim" style={{ fontSize: 11 }}>
                    {[monthLabel(c.m), CLASS_LABEL[c.cls as keyof typeof CLASS_LABEL] ?? c.cls, vintage(c)].filter(Boolean).join(" · ")}
                  </div>
                </td>
                <td className="num">
                  {usd(c.price)}
                  <div className="dim" style={{ fontSize: 11 }}>
                    {c.sf > 0 ? `$${c.psf.toFixed(0)}/sf` : `$${c.psf.toFixed(0)}/sf of lot`}
                    {c.capRate > 0 ? ` · ${c.capRate.toFixed(2)}% cap` : ""}
                  </div>
                </td>
                <td>
                  <div className={c.buyer === firmShort(game) ? "" : "dim"}>{c.buyer}</div>
                  <div className={c.seller === firmShort(game) ? "" : "dim"} style={{ fontSize: 11 }}>from {c.seller}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
