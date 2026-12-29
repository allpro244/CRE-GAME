import { useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { cityRankings } from "@/iface/gen/peers";
import type { RankRow } from "@/shared/types/engine/peers";
import { PEER_SOURCES } from "@/shared/peers";
import { useNativeReads } from "@/state/nativeReads";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { nativeReadsVersion } from "@/iface/runtime";

/**
 * THE LEAGUE TABLE. Your town against thirty-two real US cities of its era —
 * boomtowns, steady regional centres and the Rust Belt — on size, growth,
 * jobs, pay and rent. See engine/peers.ts for where every number comes from
 * and how the cities are carried past the end of the record.
 */
type Key = "pop" | "growth10" | "unemp" | "pay" | "rent2br" | "afford";
const COLS: { key: Key; label: string; better: "high" | "low" }[] = [
  { key: "pop", label: "Population", better: "high" },
  { key: "growth10", label: "Growth, 10 yr", better: "high" },
  { key: "unemp", label: "Unemployment", better: "low" },
  { key: "pay", label: "Average pay", better: "high" },
  { key: "rent2br", label: "2 bed rent, a month", better: "low" },
  { key: "afford", label: "2 bed rent, share of pay", better: "low" },
];

const val = (r: RankRow, k: Key): number | null =>
  k === "afford" ? (r.pay > 0 ? (r.rent2br * 12) / r.pay : null) : (r[k] as number | null);

function fmt(k: Key, v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "";
  if (k === "pop") return v.toLocaleString("en-US");
  if (k === "growth10") return `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;
  if (k === "unemp") return `${v.toFixed(1)}%`;
  if (k === "pay") return `$${Math.round(v).toLocaleString("en-US")}`;
  if (k === "rent2br") return `$${Math.round(v).toLocaleString("en-US")}`;
  return `${(v * 100).toFixed(0)}%`;
}

export function RankingsPage() {
  useNativeReads();
  const game = useStore((s) => s.game);
  const manifest = useStore((s) => s.manifest);
  const [sortBy, setSortBy] = useState<Key>("pop");
  const town = manifest?.city ?? "Your city";
  const table = useMemo(() => (game ? cityRankings(game, town) : null), [nativeReadsVersion(), game, town]);
  if (!game || !table) return null;
  // no city has ten years behind it until the game's tenth year
  const cols = COLS.filter((c) => c.key !== "growth10" || table.rows.some((r) => r.growth10 !== null));
  const col = COLS.find((c) => c.key === sortBy)!;
  const sorted = [...table.rows].sort((a, b) => {
    const va = val(a, sortBy), vb = val(b, sortBy);
    if (va === null) return 1;
    if (vb === null) return -1;
    return col.better === "high" ? vb - va : va - vb;
  });
  const rankOf = (k: Key) => {
    const c = COLS.find((x) => x.key === k)!;
    const xs = table.rows.filter((r) => val(r, k) !== null)
      .sort((a, b) => (c.better === "high" ? val(b, k)! - val(a, k)! : val(a, k)! - val(b, k)!));
    const i = xs.findIndex((r) => r.you);
    return i >= 0 ? `${i + 1} of ${xs.length}` : "";
  };
  const you = table.rows.find((r) => r.you);
  const past = table.year > table.recordEnds;
  return (
    <div>
      <KeyFigures items={(["pop", "unemp", "pay", "afford"] as const).map((k) => ({ label: `${COLS.find((c) => c.key === k)!.label}, rank`, value: rankOf(k), note: you && fmt(k, val(you, k)) }))} />
      <div className="tb-note" style={{ margin: "0 0 8px" }}>
        {table.year}. Pay and rent in real US dollars of 2000, not this game's prices. {town} includes the mainland.{past ? ` * Projected: records end in ${table.recordEnds}.` : ""}
      </div>
      <div className="tb-scroll"><table className="tb">
        <thead>
          <tr>
            <th className="n">Rank</th><th>City</th>
            {cols.map((c) => (
              <th key={c.key} className="n" aria-sort={sortBy === c.key ? (c.better === "high" ? "descending" : "ascending") : undefined}>
                <button type="button" className="tb-link" style={{ fontWeight: sortBy === c.key ? "var(--fw-strong)" : "var(--fw)", textAlign: "right" }}
                  onClick={() => setSortBy(c.key)}>{c.label}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={r.name + r.state} className={r.you ? "on" : undefined} style={r.you ? { background: "var(--accent-soft)" } : undefined}>
              <td className="n">{val(r, sortBy) === null ? "" : i + 1}</td>
              <td>{r.you ? `${r.name} (you)` : `${r.name}, ${r.state}`}{r.projected ? " *" : ""}</td>
              {cols.map((c) => <td key={c.key} className="n">{fmt(c.key, val(r, c.key))}</td>)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td /><td>{town} rank</td>{cols.map((c) => <td key={c.key} className="n">{rankOf(c.key)}</td>)}</tr>
        </tfoot>
      </table></div>
      <details style={{ marginTop: 12 }}>
        <summary className="dim">Sources</summary>
        <ul className="dim" style={{ fontSize: "var(--fs-small)" }}>
          {PEER_SOURCES.map((x) => <li key={x.series}>{x.series}: {x.url}</li>)}
          <li>Unemployment and pay are for the city's county. Rent is for its HUD Fair Market Rent area.</li>
        </ul>
      </details>
    </div>
  );
}
