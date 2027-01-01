// A labelled range control. Groundwork ran on these: you set the dial and the
// consequence updates under your hand, instead of picking from three canned
// buttons. Every continuous decision in the game should be one of these.
import { openForTyping } from "@/ui/selectAll";
import { useId, useState } from "react";
import { formatUsdExact, parsePriceInput } from "@/ui/priceBounds";

export { widePriceBounds, counterPriceBounds } from "@/ui/priceBounds";

export default function Slider({
  label, value, min, max, step = 1, onChange, format, hint, marks, disabled, editable,
  typedMin, typedMax, gap = 8,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  hint?: string;
  marks?: { at: number; label: string }[];
  disabled?: boolean;
  /** Show a number field; use "price" for $ / comma / 2.75M typing, "psf" for dollars and cents, with `format` the words after the box. */
  editable?: boolean | "price" | "psf";
  /** Type-in floor/ceiling — wider than the track so a mouse stays useful. */
  typedMin?: number;
  typedMax?: number;
  /** How close two marks may stand, in percent of the track, before one is left out; less where the slider is drawn wide. */
  gap?: number;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const reading = format ? format(value) : String(value);
  const valueText = editable === "psf" ? `$${value.toFixed(2)}${reading}` : reading;
  const lo = typedMin ?? min;
  const hi = typedMax ?? max;
  const trackValue = Math.max(min, Math.min(max, value));
  const pct = max > min ? ((trackValue - min) / (max - min)) * 100 : 0;
  const commit = (raw: number, floor = min, ceil = max) => {
    if (!Number.isFinite(raw)) return;
    onChange(Math.round(Math.max(floor, Math.min(ceil, raw))));
  };
  const [draft, setDraft] = useState<string | null>(null);
  // a rent typed over the most this box takes becomes the most at once, and says so: what the box shows is what is priced and sent
  const [over, setOver] = useState(false);
  const psfTyped = (raw: string) => (/^\s*\$?\s*\d*\.?\d*\s*$/.test(raw) ? parseFloat(raw.replace("$", "")) : NaN);
  const cents = (raw: number) => Math.round(Math.max(lo, Math.min(hi, raw)) * 100) / 100;
  const priceShown = draft ?? formatUsdExact(value);
  // a typed price past either end is pulled back to it, so say so
  const typed = draft === null || editable === "psf" ? NaN : parsePriceInput(draft);
  const outside = over && value >= hi - 0.005 ? `Highest here: $${hi.toFixed(2)}` : typed < lo ? `Lowest here: ${formatUsdExact(lo)}` : typed > hi ? `Highest here: ${formatUsdExact(hi)}` : null;
  return (
    <div className={"slider" + (disabled ? " slider-off" : "")}>
      <div className="slider-head">
        <span className="slider-label" id={labelId}>{label}</span>
        {editable === "psf" ? (
          <span className="slider-value mono">$ <input type="text" className="slider-psf mono" inputMode="decimal" aria-labelledby={labelId} disabled={disabled}
              value={draft ?? value.toFixed(2)}
              onFocus={(e) => openForTyping(e.target, setDraft, value.toFixed(2))}
              onChange={(e) => {
                const raw = psfTyped(e.target.value);
                setOver(raw > hi);
                setDraft(raw > hi ? hi.toFixed(2) : e.target.value);
                if (raw >= lo) onChange(cents(raw));
              }}
              onBlur={() => { const raw = psfTyped(draft ?? ""); if (Number.isFinite(raw)) onChange(cents(raw)); setDraft(null); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />{reading}
          </span>
        ) : editable ? (
          <input
            type={editable === "price" ? "text" : "number"}
            className="slider-value mono"
            value={editable === "price" ? priceShown : value}
            inputMode={editable === "price" ? "decimal" : undefined}
            min={editable === "price" ? undefined : min}
            max={editable === "price" ? undefined : max}
            step={editable === "price" ? undefined : step}
            disabled={disabled}
            aria-labelledby={labelId}
            onFocus={(e) => {
              if (editable !== "price") return;
              openForTyping(e.target, setDraft, formatUsdExact(value));
            }}
            onChange={(e) => {
              if (editable === "price") {
                setDraft(e.target.value);
                const raw = parsePriceInput(e.target.value);
                if (Number.isFinite(raw)) commit(raw, lo, hi);
                return;
              }
              commit(parseFloat(e.target.value));
            }}
            onBlur={() => {
              if (editable === "price") {
                const raw = parsePriceInput(draft ?? "");
                if (Number.isFinite(raw)) commit(raw, lo, hi);
                setDraft(null);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
          />
        ) : (
          <span className="slider-value mono">{valueText}</span>
        )}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={trackValue}
        disabled={disabled}
        aria-labelledby={labelId}
        aria-valuetext={valueText}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ "--fill": `${pct}%` } as React.CSSProperties}
      />
      {marks && (
        <div className="slider-marks">
          {spaced(marks.filter((m) => m.at >= min && m.at <= max && m.label), min, max, gap).map((m) => {
            // Each mark sits under its own place on the track; the end marks
            // hug the edges so "max" does not hang half off the dial.
            const at = max > min ? ((m.at - min) / (max - min)) * 100 : 0;
            const edge = at <= 2 ? " at-min" : at >= 98 ? " at-max" : "";
            return (
              <button
                key={m.at}
                type="button"
                className={"slider-mark" + edge + (Math.abs(m.at - value) < step / 2 ? " on" : "")}
                style={{ left: edge === " at-min" ? 0 : edge === " at-max" ? "100%" : `${at}%` }}
                onClick={() => onChange(m.at)}
                disabled={disabled}
                aria-label={`Set ${label} to ${m.label}`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      )}
      {outside && <div className="slider-hint neg" role="alert">{outside}</div>}
      {hint && <div className="slider-hint">{hint}</div>}
    </div>
  );
}

/**
 * MARKS THAT WOULD PRINT ON TOP OF EACH OTHER. On a short dial (a two-floor
 * retail site: min 1, max 2) "low" and "mid" both resolved to 1 — the labels
 * overprinted as one smudge and shared a React key. Keep the first mark in
 * any 8%-of-the-track neighbourhood, except that an end mark wins its edge.
 */
function spaced(marks: { at: number; label: string }[], min: number, max: number, gap: number) {
  const span = max - min;
  if (span <= 0) return marks.slice(0, 1);
  const pos = (m: { at: number }) => ((m.at - min) / span) * 100;
  const out: { at: number; label: string }[] = [];
  for (const m of [...marks].sort((a, b) => a.at - b.at)) {
    const prev = out[out.length - 1];
    if (prev && pos(m) - pos(prev) < gap) {
      if (pos(m) >= 98) out[out.length - 1] = m;
      continue;
    }
    out.push(m);
  }
  return out;
}
