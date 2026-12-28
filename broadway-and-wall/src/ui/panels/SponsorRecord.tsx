import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { SponsorEvent } from "@/shared/types/engine/types";
import { sponsorStanding } from "@/iface/gen/sponsor";
import { useNativeReads } from "@/state/nativeReads";
import { usd } from "@/ui/format";
import { barredUntil, signedBps } from "@/ui/panels/BankProfile";

const WHAT = {
  deficiency: "Deficiency paid", seized: "Foreclosed", forced: "Deed in lieu", dpo: "Discounted payoff",
} as const;

/** What its lenders lost on it: by lender where the game has kept it, or the figure from before it did. */
const lost = (e: SponsorEvent): number => e.lost ? Object.values(e.lost).reduce((a, x) => a + x, 0) : e.kind !== "deficiency" ? e.amount : 0;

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
    <div className="cap-gap">
      <div className="deal-head">Credit record</div>
      <table className="tb">
        <thead><tr><th>Event</th><th>Property</th><th className="n">Date</th><th className="n">You paid</th><th className="n">Lender loss</th><th className="n">Clears</th></tr></thead>
        <tbody>
          {events.slice().reverse().map((e, i) => (
            <tr key={i}>
              <td>{WHAT[e.kind]}</td><td>{e.address}</td><td className="n">{monthLabel(e.m)}</td>
              <td className="n">{e.amount > 0 && e.kind === "deficiency" ? usd(e.amount) : ""}</td>
              <td className="n">{lost(e) > 0 ? usd(lost(e)) : ""}</td>
              <td className="n">{monthLabel(e.m + 120)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={"cap-note" + (st.institutional ? "" : " neg")}>
        {st.institutional ? "" : barredUntil(game, "Cordage Debt Partners") !== null ? "Permanent, bridge and mezzanine loans closed to you. " : "Permanent loans closed to you. Bridge, mezzanine and land loans remain open. "}
        New loans: rate {signedBps(st.spreadAdd)}, size −{(st.advanceCut * 100).toFixed(0)}%. Fades to zero by {monthLabel(Math.max(...events.map((e) => e.m)) + 120)}.
      </div>
    </div>
  );
}
