// THE AUTO-LEASE CONCESSION CAPS, AS TWO STEPPERS (owner, 2026-12-08): free
// rent and fit-out, each in months of rent per year of term, 0-2 in tenths.
// Off means net effective alone decides (engine/leasing.ts AutoCaps).
import { AUTO_CAP_MAX, type AutoCaps } from "@/engine/leasing";

function Stepper({ value, start, unit, title, onChange }: {
  value: number | undefined; start: number; unit: string; title: string;
  onChange: (v: number | undefined) => void;
}) {
  const step = (d: number) => {
    const v = value === undefined ? start : Math.round(Math.min(AUTO_CAP_MAX, Math.max(0, value + d)) * 10) / 10;
    onChange(v);
  };
  return (
    <span className="seg" role="group" title={title}>
      <button type="button" className="btn btn-sm" aria-label="Less" disabled={value !== undefined && value <= 0} onClick={() => step(-0.1)}>−</button>
      <button type="button" className={"btn btn-sm mono" + (value !== undefined ? " btn-on" : "")}
        title={value === undefined ? "Off: net effective decides. Click to set a cap." : "Click to turn this cap off."}
        onClick={() => onChange(value === undefined ? start : undefined)}>
        {value === undefined ? "No cap" : `${value.toFixed(1)} ${unit}`}
      </button>
      <button type="button" className="btn btn-sm" aria-label="More" disabled={value !== undefined && value >= AUTO_CAP_MAX} onClick={() => step(0.1)}>+</button>
    </span>
  );
}

/** Free rent: months free per year of term. */
export function FreeCapStepper({ caps, set }: { caps: AutoCaps; set: (c: AutoCaps) => void }) {
  return <Stepper value={caps.free} start={1} unit="mo / yr"
    title="Most free rent auto-lease gives: months free per year of term (1.0 on a 5-year lease = 5 months). A letter asking more is countered once inside the cap."
    onChange={(free) => set({ ...caps, free })} />;
}

/** Fit-out: months of the letter's rent per year of term. */
export function TiCapStepper({ caps, set }: { caps: AutoCaps; set: (c: AutoCaps) => void }) {
  return <Stepper value={caps.ti} start={0.5} unit="mo rent / yr"
    title="Most fit-out auto-lease gives, in months of the tenant's rent per year of term ($50/sf rent, 10 years, 0.5 = $20.83/sf). A letter asking more is countered once inside the cap."
    onChange={(ti) => set({ ...caps, ti })} />;
}
