// Ground-up development and adaptive reuse desks.
// The Build desk itself is ui/kit/BuildDesk.tsx;
// this file routes a lot to it (or to the land desk, or to adaptive reuse) and
// gives the map card its one-line answer. Every scheme is read by
// ui/kit/scheme.ts deskScheme, so the card, the desk and the footer agree.
import { useNativeReads } from "@/state/nativeReads";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { resolveRec } from "@/iface/gen/value";
import { heldByRaises } from "@/iface/gen/investors";
import { adaptiveReuseEligibility, planAdaptiveReuse, reuseZoneBar, devFundingNeed, groundbreakPurse } from "@/iface/gen/dev";
import { usd, sf } from "@/ui/format";
import { useLabel, Row, LocSplitHint, Verdict } from "@/ui/panels/shared";
import { BuildDesk, schemeName } from "@/ui/kit/BuildDesk";
import { deskScheme, shortBy } from "@/ui/kit/scheme";

export function ReuseSection({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const rec = resolveRec(parcels, game, bbl);
  const saved = game.holdings[bbl]?.devDraft?.reuseTarget;
  const [target, setTarget] = useState<"multifamily" | "mixed">(saved ?? "multifamily");
  const dirty = useRef(!!saved);
  useEffect(() => {
    if (!dirty.current) return;
    useStore.getState().setDevDraft(bbl, { reuseTarget: target });
  }, [bbl, target]);
  const pick = (v: "multifamily" | "mixed") => { dirty.current = true; setTarget(v); };
  if (!rec) return null;
  const eligibility = adaptiveReuseEligibility(game, parcels, bbl);
  const mixed = target === "mixed"
    ? { multifamily: 0.70, office: 0.20, retail: 0.10 }
    : undefined;
  const reuseBar = eligibility.ok ? reuseZoneBar(game, parcels, bbl, target, mixed) : null;
  const plan = eligibility.ok && !reuseBar ? planAdaptiveReuse(game, parcels, bbl, target, mixed) : null;
  const equity = (plan?.equity ?? 0) + (plan?.pointsCost ?? 0);
  const need = plan ? devFundingNeed(plan) : null, later = plan ? plan.equity - plan.equityAtClose : 0;
  // the engine's own test: equity, points and the change-order margin
  // ...from the purse that owns the deed, less cash held for other open raises.
  const reusePurse = groundbreakPurse(game, parcels, bbl);
  const reuseHave = reusePurse.closed ? 0 : Math.max(0, reusePurse.total - (reusePurse.fund ? 0 : heldByRaises(game, bbl)));
  const short = need ? shortBy(game, need.whole, reuseHave, reusePurse.fund || !!reusePurse.closed) : 0;
  return (
    <div className="deal">
      <div className="deal-head">Convert it</div>
      <div className="hint">
        Keep the outside and rebuild the inside. The building earns nothing until the work is done.
      </div>
      <div className="btn-row">
        <button className={"btn" + (target === "multifamily" ? " btn-on" : "")}
          onClick={() => pick("multifamily")}>Apartments</button>
        <button className={"btn" + (target === "mixed" ? " btn-on" : "")}
          onClick={() => pick("mixed")}>Mixed use</button>
      </div>
      {!eligibility.ok ? (
        <div className="hint alarm">{eligibility.why}</div>
      ) : reuseBar ? (
        <div className="hint alarm">{reuseBar} The new use has to be one the zoning allows.</div>
      ) : plan ? (
        <>
          <div className="grid">
            <Row k="Today" v={`${sf(rec.bldgArea)} · ${rec.floors} floors · ${useLabel(rec)}`} />
            <Row k="After conversion" v={`${sf(plan.sf)} · ${target === "mixed" ? "70% apartments, 20% offices, 10% shops" : "Apartments"}`} strong />
            <Row k="Conversion cost" v={usd(plan.costTotal)} />
            <Row k="The building today, counted as a cost" v={usd(plan.landBasis)} />
            {plan.commitment > 0 && <Row k={`Loan, ${plan.lender}`} v={`${usd(plan.commitment)} at ${plan.ratePct.toFixed(2)}%`} />}
            <Row k="Your cash" v={usd(equity)} strong bad={short > 0} title={`You also need ${usd(need!.margin)} (6% of the cost) in hand for overruns`} />
            <Row k="Time to convert" v={`${plan.months} months`} />
          </div>
          {/* No verdict: what the homes let for is your market study, written in the property file's Build tab. */}
          <div className="hint">What it earns depends on your market study. Write it on the building's Build tab.</div>
          <div className="hint">{usd(need!.dayOne)} today{later >= 500 ? `, ${usd(later)} more as the work goes on` : ""}, and {usd(need!.margin)} kept back for overruns.</div>
          <LocSplitHint need={equity} game={game} parcels={parcels} />
          <button className="btn btn-buy"
            disabled={short > 0}
            onClick={() => useStore.getState().convertUse(bbl, target, mixed)}>
            {short > 0 ? `Short ${usd(short)}` : `Convert · ${usd(need!.dayOne)} today`}
          </button>
        </>
      ) : (
        <div className="hint">This building cannot be converted to {target === "multifamily" ? "apartments" : "mixed use"}.</div>
      )}
    </div>
  );
}

export function DevelopSection({ bbl }: { bbl: string }) {
  useNativeReads();
  return <DevelopSectionLive bbl={bbl} />;
}

function DevelopSectionLive({ bbl }: { bbl: string }) {
  return <BuildDesk bbl={bbl} commit />;
}

/**
 * THE SCHEME ON THE DESK, read exactly as the desk reads it (deskScheme). The
 * map card and the building file's footer both ask this, so neither can offer
 * a different building from the one the desk is set to.
 */
export function heldScheme(game: GameState, parcels: ParcelTable, bbl: string) {
  return deskScheme(game, parcels, bbl);
}

/** THE BUILD DESK, FROM THE MAP CARD: the scheme's cost and a door (its returns are the player's own study, owner 2026-12-08). */
export function DevelopGlance({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const d = deskScheme(game, parcels, bbl);
  const plan = d.plan;
  const open = () => useStore.getState().openProperty(bbl, "build");
  const closeCheque = d.need.dayOne;
  return (
    <div className="deal">
      <div className="deal-head">
        Develop this lot
        {game.holdings[bbl]?.devDraft && <span className="dim"> · plan saved</span>}
      </div>
      {plan ? (
        <Verdict
          label={`Total cost · ${schemeName(d)} · ${sf(plan.sf)}`}
          value={usd(plan.basisTotal + d.hedge)}
          tone="flat"
          note={`Your cash: ${usd(closeCheque)} the day you start${plan.equity - plan.equityAtClose >= 500 ? `, ${usd(plan.equity - plan.equityAtClose)} more as it builds` : ""}, and ${usd(d.need.margin)} kept back for overruns. ${plan.months} months to build. Open the Build desk to work out what it earns.`}
        />
      ) : (
        <div className="hint">{d.bar ?? `Nothing can be built on this lot today. It is ${sf(d.rec.lotArea)} of land.`}</div>
      )}
      <div className="btn-row">
        <button className="btn btn-sm" onClick={open}>Open Build desk</button>
      </div>
    </div>
  );
}
