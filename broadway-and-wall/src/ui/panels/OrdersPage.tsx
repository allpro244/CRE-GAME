// THE STANDING ORDERS (Portfolio, second tab): the chores the firm does by itself, how far each may go, and what each did.
// All are off until turned on here. The engine keeps the orders and their log (engine-rs/src/month/standingorders.rs).
import { useState } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { monthLabel } from "@/shared/types";
import type { StandingDid, StandingOrders } from "@/shared/types/engine/dev";
import { autoLeaseYear } from "@/iface/gen/leasing";
import { attentionItems } from "@/iface/gen/sim";
import { resolveRec } from "@/iface/gen/value";
import { usd } from "@/ui/format";
import { placeName } from "@/ui/placeName";
import { MAJOR_LEASES } from "@/ui/advisor";
import { openViewOn } from "@/ui/panels/shared";
import { SfLimitStepper } from "./AutoCapStepper";
import "./orders.css";

/** Menus, not figures the engine reads: it takes any. */
const RENEW_AT = [0.8, 0.85, 0.9, 0.95, 1, 1.05], PARTS_MAX = [25e3, 50e3, 100e3, 250e3, 500e3], KEEP = [100e3, 250e3, 500e3, 1e6, 2.5e6, 5e6];

/** Steps through a menu; past its end is `none`, where the order has an unlimited setting. */
function Steps<T extends number>({ value, menu, show, none, set, name }: { value: T | undefined; menu: readonly T[]; show: (v: T) => string; none?: string; set: (v: T | undefined) => void; name: string }) {
  const at = value === undefined ? menu.length : menu.findIndex((x) => x >= value), last = none ? menu.length : menu.length - 1;
  return (
    <span className="seg" role="group" aria-label={name}>
      <button type="button" className="btn btn-sm" aria-label="Lower" disabled={at <= 0} title={at <= 0 ? "Lowest" : undefined} onClick={() => set(menu[at - 1])}>−</button>
      <span className="btn btn-sm order-at">{value === undefined ? none : show(value)}</span>
      <button type="button" className="btn btn-sm" aria-label="Higher" disabled={at >= last} title={at >= last ? "Highest" : undefined} onClick={() => set(at + 1 >= menu.length ? undefined : menu[at + 1])}>+</button>
    </span>
  );
}

const WHAT: Record<StandingDid["k"], string> = { renew: "Renewal signed", walked: "Tenant walked from counter", parts: "Part replaced", sweep: "Line of credit paid down" };
const FIRST = 12;

export function OrdersPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!;
  const [all, setAll] = useState(false);
  const o: StandingOrders = game.standing ?? {};
  const set = (p: Partial<StandingOrders>) => useStore.getState().standing({ ...o, ...p });
  const log = [...(game.standingLog ?? [])].reverse();
  const year = (k: StandingDid["k"]) => log.filter((x) => x.k === k && x.m > game.month - 12);
  const said = (k: StandingDid["k"], one: string, many: string, unit: string) => {
    const rows = year(k), sum = rows.reduce((n, x) => n + x.v, 0);
    return rows.length ? (k === "sweep" ? `${usd(sum)} paid down` : `${rows.length} ${rows.length === 1 ? one : many}, ${usd(sum)}${unit}`) : "None";
  };
  const flip = (on: boolean, name: string, go: () => void) => (
    <button type="button" className={"btn btn-sm order-on" + (on ? " btn-on" : "")} aria-pressed={on} aria-label={name} onClick={go}>{on ? "On" : "Off"}</button>
  );
  const at = (b?: string) => (b ? placeName(resolveRec(parcels, game, b)?.address, b) : "");
  const auto = Object.values(game.holdings).filter((h) => h.autoLease).length, yr = autoLeaseYear(game);
  // the parts due that cost more than the order's limit (the order leaves them; Open items counts the same ones)
  const over = o.parts && parcels ? attentionItems(game, parcels).flatMap((a) => {
    const [head, b, ids] = a.key.split(":"), h = game.holdings[b];
    return head === "parts-due" && h && !h.fundOwned && !h.fundShare && !h.jv && !game.syndications?.[b] ? [{ n: ids.split("+").length, cost: a.cost ?? 0 }] : [];
  }) : [];
  const overN = over.reduce((n, x) => n + x.n, 0);
  const renew = o.renewAt !== undefined, parts = !!o.parts, keep = o.keep !== undefined;
  return (
    <div>
      <div className="page-section">
        <div className="page-section-head">Standing orders</div>
        <table className="tb orders">
          <thead><tr><th>Each month</th><th /><th>Limits</th><th>Last 12 months</th></tr></thead>
          <tbody>
            <tr>
              <td><b>Sign renewals</b><div className="why-sub">Others come to you. So do {MAJOR_LEASES.toLowerCase()}</div></td>
              <td>{flip(renew, "Sign renewals", () => set({ renewAt: renew ? undefined : 0.9, renewMaxSf: undefined, renewCounter: undefined }))}</td>
              <td>{renew && <span className="order-lims">
                <label>At or above, net effective <Steps name="Share of market rent" value={o.renewAt} menu={RENEW_AT} show={(v) => `${Math.round(v * 100)}% of market`} set={(v) => v && set({ renewAt: v })} /></label>
                <label>Size <SfLimitStepper value={o.renewMaxSf} set={(v) => set({ renewMaxSf: v })} /></label>
                <label>Below that, counter once at market. They can walk {flip(!!o.renewCounter, "Counter once at market", () => set({ renewCounter: !o.renewCounter }))}</label>
              </span>}</td>
              <td>{said("renew", "renewal", "renewals", "/yr rent")}{year("walked").length > 0 && <div className="why-sub">{year("walked").length} walked</div>}</td>
            </tr>
            <tr>
              <td><b>Replace parts when due</b><div className="why-sub">From cash and credit, one a building at a time. Not fund or partner buildings</div></td>
              <td>{flip(parts, "Replace parts when due", () => set({ parts: !parts, partsMax: parts ? undefined : 100e3 }))}</td>
              <td>{parts && <span className="order-lims"><label>Cost <Steps name="Most a part may cost" value={o.partsMax} menu={PARTS_MAX} show={(v) => `Up to ${usd(v)}`} none="Any cost" set={(v) => set({ partsMax: v })} /></label></span>}</td>
              <td>{said("parts", "part", "parts", "")}{overN > 0 && <div className="why-sub">{overN} due over the limit, {usd(over.reduce((n, x) => n + x.cost, 0))}</div>}</td>
            </tr>
            <tr>
              <td><b>Keep cash from the credit line</b><div className="why-sub">Cash over one month of debt service pays the line down. This keeps more</div></td>
              <td>{flip(keep, "Keep cash from the credit line", () => set({ keep: keep ? undefined : 250e3 }))}</td>
              <td>{keep && <span className="order-lims"><label>Keep <Steps name="Cash kept" value={o.keep} menu={KEEP} show={usd} set={(v) => v && set({ keep: v })} /></label></span>}</td>
              <td>{said("sweep", "", "", "")}</td>
            </tr>
            <tr>
              <td><b>Auto-lease</b><div className="why-sub">New leases, renewals and tenant requests, building by building</div></td>
              <td>{auto > 0 ? `${auto} on` : "Off"}</td>
              <td><button type="button" className="linkish" onClick={() => { openViewOn("leasing", "policy"); useStore.getState().setPage("leasing"); }}>Leasing policy</button></td>
              <td>{yr.signed + yr.passed + yr.walked + yr.referred + yr.granted + yr.refused > 0 ? <>{yr.signed} signed, {yr.passed} declined, {yr.referred} referred to you
                {yr.granted + yr.refused > 0 && <div className="why-sub">Tenant requests: {yr.granted} granted, {yr.refused} declined</div>}</> : "None"}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {log.length > 0 && (
        <div className="page-section">
          <div className="page-section-head">What they did</div>
          <table className="tb">
            <thead><tr><th>Month</th><th>Order</th><th>Property</th><th /><th className="n">Amount</th></tr></thead>
            <tbody>
              {(all ? log : log.slice(0, FIRST)).map((x, i) => (
                <tr key={`${x.m}:${x.k}:${x.bbl}:${i}`}>
                  <td>{monthLabel(x.m)}</td><td>{WHAT[x.k]}</td>
                  <td>{x.bbl && game.holdings[x.bbl] ? <button type="button" className="tb-link" onClick={() => useStore.getState().openProperty(x.bbl!, x.k === "parts" ? "works" : "leasing")}>{at(x.bbl)}</button> : at(x.bbl)}</td>
                  <td>{x.name}</td><td className="n">{usd(x.v)}{(x.k === "renew" || x.k === "walked") && "/yr"}</td>
                </tr>
              ))}
              {!all && log.length > FIRST && <tr><td colSpan={5}><button type="button" className="linkish" onClick={() => setAll(true)}>Show {log.length - FIRST} earlier</button></td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
