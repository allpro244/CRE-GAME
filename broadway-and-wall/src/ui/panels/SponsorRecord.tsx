import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { sponsorStanding } from "@/iface/gen/sponsor";
import { useNativeReads } from "@/state/nativeReads";
import { usd } from "@/ui/format";

const WHAT = {
  deficiency: "You covered a lender's loss", seized: "Lenders took it", forced: "Handed back to the lender", dpo: "Loan settled for less than you owed",
} as const;

// What the lending market remembers about you. Only shown once there is
// something to remember — a clean sponsor does not need to be told they are
// clean, and an empty panel is noise.
export function SponsorRecord() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const st = sponsorStanding(game);
  const events = (game.sponsor?.events ?? []).filter((e) => game.month - e.m < 120);
  if (!events.length) return null;
  return (
    <div className="deal">
      <div className="deal-head">Your record with lenders</div>
      <div className="roll">
        {events.slice().reverse().map((e, i) => (
          <div key={i} className="roll-row">
            <span className="roll-name">
              {WHAT[e.kind]} · {e.address}
            </span>
            <span className="roll-meta mono">
              {monthLabel(e.m)}{e.amount > 0 ? ` · ${usd(e.amount)} ${e.kind === "deficiency" ? "paid" : "lost by the lender"}` : ""} · forgotten by {monthLabel(e.m + 120)}
            </span>
          </div>
        ))}
      </div>
      <div className="deal-note">
        {st.institutional ? "" : "Banks and insurers will not lend to you. Lenders of short, costly loans still will. "}
        New loans cost about {st.spreadAdd.toFixed(2)} points more and are {(st.advanceCut * 100).toFixed(0)}% smaller. This fades to nothing by {monthLabel(Math.max(...events.map((e) => e.m)) + 120)}.
      </div>
    </div>
  );
}
